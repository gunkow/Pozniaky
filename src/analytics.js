const CONSENT_KEY = 'poz-d1-consent';
const REPORT_INTERVAL = 30_000;

export function createAnalytics(available, isPlaying) {
  let enabled = false, reportedStart = false, sessionId;
  let startedAt = null, timer;

  function send(name, parameters) {
    sessionId ??= crypto.randomUUID();
    // shortcut: delivery is best effort, add a retry queue if lost events matter.
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, name, ...parameters }),
      keepalive: true,
    }).catch(() => {});
  }

  function track(name, parameters) {
    if (startedAt !== null && !document.hidden) send(name, parameters);
  }

  function reportTime() {
    if (startedAt === null || !enabled) return;
    const now = performance.now();
    const activeSeconds = Math.round(now - startedAt) / 1000;
    startedAt = now;
    if (activeSeconds > 0) send('play_time', { active_seconds: activeSeconds });
  }

  function stopClock() {
    reportTime();
    startedAt = null;
    clearInterval(timer);
  }

  function syncClock() {
    if (!enabled || !isPlaying() || document.hidden) {
      stopClock();
    } else if (startedAt === null) {
      startedAt = performance.now();
      timer = setInterval(reportTime, REPORT_INTERVAL);
    }
  }

  function setEnabled(allowed) {
    if (!available || enabled === allowed) return;
    enabled = allowed;
    try { localStorage.setItem(CONSENT_KEY, allowed ? 'yes' : 'no'); } catch { /* Storage can be blocked. */ }
    syncClock();
  }

  if (available) {
    let priorConsent;
    try { priorConsent = localStorage.getItem(CONSENT_KEY); } catch { /* Storage can be blocked. */ }
    if (priorConsent === 'yes') setEnabled(true);
    document.addEventListener('visibilitychange', syncClock);
    window.addEventListener('pagehide', stopClock);
    window.addEventListener('pageshow', syncClock);
  }

  return {
    available,
    get enabled() { return enabled; },
    setEnabled,
    syncClock,
    start(character) {
      syncClock();
      if (!reportedStart && startedAt !== null) {
        track('game_started', { character });
        reportedStart = true;
      }
    },
    track,
  };
}
