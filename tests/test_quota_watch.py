import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('quota', Path(__file__).parents[1] / 'scripts/quota-watch.py')
quota = importlib.util.module_from_spec(spec)
spec.loader.exec_module(quota)


def snapshot(remaining=84, credits=3):
    return {'rateLimits': {'primary': {'usedPercent': 100 - remaining, 'windowDurationMins': 10080}},
            'rateLimitResetCredits': {'availableCount': credits}}


class FakeAccount:
    def __init__(self, remaining, outcome='reset'):
        self.remaining, self.outcome, self.calls = remaining, outcome, []

    def request(self, method, params=None):
        self.calls.append((method, params))
        if method == 'account/rateLimits/read':
            return snapshot(self.remaining)
        self.remaining = 100
        return {'outcome': self.outcome}


class QuotaTests(unittest.TestCase):
    def test_strict_threshold_and_explicit_authorization(self):
        for remaining, budget, count in [(84, 2, 0), (10, 2, 0), (9, 0, 0), (9, 2, 2)]:
            with self.subTest(remaining=remaining, budget=budget, count=count):
                client = FakeAccount(remaining)
                quota.check(client, {'resetsUsed': count}, lambda _: None, budget)
                self.assertFalse(any('/consume' in method for method, _ in client.calls))

    def test_single_reset_persisted_before_request_and_refreshed(self):
        client, saved = FakeAccount(9), []
        state = quota.check(client, {'resetsUsed': 0}, lambda s: saved.append(dict(s)), 2)
        self.assertIsNotNone(saved[0]['pendingAttempt'])
        self.assertEqual(state['resetsUsed'], 1)
        self.assertEqual(state['latest']['windows'][0]['remainingPercent'], 100)
        self.assertEqual([m for m, _ in client.calls].count('account/rateLimits/read'), 2)

    def test_uncertain_redemption_reuses_key(self):
        client = FakeAccount(100, 'alreadyRedeemed')
        state = quota.check(client, {'resetsUsed': 0, 'pendingAttempt': 'same-attempt'}, lambda _: None, 2)
        redeem = [p for m, p in client.calls if '/consume' in m]
        self.assertEqual(redeem, [{'idempotencyKey': 'same-attempt'}])
        self.assertEqual(state['resetsUsed'], 1)

    def test_missing_windows_or_credit_details_cannot_trigger_reset(self):
        self.assertEqual(quota.quota_summary({})['windows'], [])
        self.assertIsNone(quota.quota_summary({})['availableResetCredits'])


if __name__ == '__main__':
    unittest.main()
