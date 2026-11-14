#!/usr/bin/env python3
"""Read Codex quota; the explicitly authorized watcher may redeem at most two resets."""
import argparse
import fcntl
import json
import math
import os
from pathlib import Path
import selectors
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / '.local' / 'quota-state.json'


class CodexAccount:
    def __enter__(self):
        self.process = subprocess.Popen(
            ['codex', '--no-daemon', 'app-server', '--stdio'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.selector = selectors.DefaultSelector()
        self.selector.register(self.process.stdout, selectors.EVENT_READ)
        self.buffer = b''
        self.next_id = 0
        try:
            self.request('initialize', {
                'clientInfo': {'name': 'poz_quota_watch', 'version': '1.0'},
                'capabilities': {'experimentalApi': True}})
            self.send({'method': 'initialized'})
        except Exception:
            self.__exit__()
            raise
        return self

    def send(self, message):
        self.process.stdin.write((json.dumps(message) + '\n').encode())
        self.process.stdin.flush()

    def request(self, method, params=None):
        self.next_id += 1
        request_id = self.next_id
        message = {'id': request_id, 'method': method}
        if params is not None:
            message['params'] = params
        self.send(message)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            while b'\n' in self.buffer:
                line, self.buffer = self.buffer.split(b'\n', 1)
                try:
                    response = json.loads(line)
                except (ValueError, UnicodeDecodeError):
                    continue
                if response.get('id') != request_id:
                    continue
                if 'error' in response:
                    raise RuntimeError(f'Codex {method} failed: {response["error"].get("code")}')
                return response['result']
            if not self.selector.select(max(0, deadline - time.monotonic())):
                break
            chunk = os.read(self.process.stdout.fileno(), 65536)
            if not chunk:
                raise RuntimeError('Codex account connection closed')
            self.buffer += chunk
        raise TimeoutError(f'Codex {method} timed out')

    def __exit__(self, *_):
        self.selector.close()
        self.process.stdin.close()
        try:
            self.process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()


def quota_summary(data):
    buckets = data.get('rateLimitsByLimitId') or {'codex': data.get('rateLimits')}
    windows = []
    for key, bucket in buckets.items():
        if not bucket:
            continue
        for kind in ('primary', 'secondary'):
            window = bucket.get(kind)
            if not window:
                continue
            used = window.get('usedPercent')
            if not isinstance(used, (int, float)) or not math.isfinite(used):
                continue
            windows.append({'bucket': key, 'window': kind,
                            'remainingPercent': max(0, 100 - used),
                            'windowMinutes': window.get('windowDurationMins'),
                            'resetsAt': window.get('resetsAt')})
    return {'checkedAt': int(time.time()), 'windows': windows,
            'availableResetCredits': (data.get('rateLimitResetCredits') or {}).get('availableCount')}


def save_state(state):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    temporary = STATE.with_suffix('.tmp')
    temporary.write_text(json.dumps(state, indent=2) + '\n')
    temporary.replace(STATE)


def check(account, state, persist, allow_resets=0):
    summary = quota_summary(account.request('account/rateLimits/read'))
    state['latest'] = summary
    remaining = min((w['remainingPercent'] for w in summary['windows']), default=100)
    available = summary['availableResetCredits']
    budget = min(2, allow_resets)
    used = state.get('resetsUsed', 0)
    pending = state.get('pendingAttempt')
    eligible = remaining < 10 and isinstance(available, int) and available > 0
    if budget and used < budget and (pending or eligible):
        # Persist before sending: an uncertain response retries the same redemption, never a second credit.
        key = pending or str(uuid.uuid4())
        state['pendingAttempt'] = key
        persist(state)
        result = account.request('account/rateLimitResetCredit/consume', {'idempotencyKey': key})
        outcome = result.get('outcome')
        if outcome not in ('reset', 'alreadyRedeemed', 'nothingToReset', 'noCredit'):
            raise RuntimeError('Unrecognized reset outcome; keeping pending idempotency key')
        if outcome in ('reset', 'alreadyRedeemed'):
            state['resetsUsed'] = used + 1
            state.setdefault('redemptions', []).append({'idempotencyKey': key, 'at': int(time.time()), 'outcome': outcome})
        state['pendingAttempt'] = None
        state['lastOutcome'] = outcome
        persist(state)
        summary = quota_summary(account.request('account/rateLimits/read'))
        state['latest'] = summary
        remaining = min((w['remainingPercent'] for w in summary['windows']), default=100)
    state['status'] = ('unknown' if not summary['windows'] else
                       'budget_exhausted' if remaining < 10 and state.get('resetsUsed', 0) >= budget and budget else
                       'low_quota' if remaining < 10 else 'healthy')
    persist(state)
    return state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--once', action='store_true', help='Read only; never redeem a reset')
    parser.add_argument('--watch', action='store_true')
    parser.add_argument('--allow-resets', type=int, choices=(0, 1, 2), default=0)
    args = parser.parse_args()
    if args.once or not args.watch:
        with CodexAccount() as account:
            print(json.dumps(quota_summary(account.request('account/rateLimits/read')), indent=2))
        return
    STATE.parent.mkdir(parents=True, exist_ok=True)
    with (STATE.parent / 'quota-watch.lock').open('w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit('A quota watcher already owns this project.')
        state = json.loads(STATE.read_text()) if STATE.exists() else {'resetsUsed': 0, 'redemptions': []}
        state.update({'pid': os.getpid(), 'authorizedMaximum': args.allow_resets})
        while True:
            delay = 3600
            try:
                with CodexAccount() as account:
                    state = check(account, state, save_state, args.allow_resets)
                print(json.dumps(state), flush=True)
                if state['status'] == 'budget_exhausted':
                    break
            except Exception as error:
                state['status'] = 'check_failed'
                state['lastError'] = type(error).__name__ + ': ' + str(error)
                save_state(state)
                print(json.dumps({'at': int(time.time()), 'error': state['lastError']}), flush=True)
                delay = 300
            time.sleep(delay)


if __name__ == '__main__':
    main()
