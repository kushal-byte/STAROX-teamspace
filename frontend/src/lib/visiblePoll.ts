/**
 * Runs `fn` now and every `ms` while the tab is visible. Hidden tabs skip
 * their turns (browsers throttle timers there, so the login token often
 * expires before a background request goes out); coming back to the tab
 * runs `fn` straight away. Returns a cleanup function.
 */
export function startVisiblePoll(fn: () => void, ms: number): () => void {
  const tick = () => {
    if (typeof document !== "undefined" && document.hidden) return;
    fn();
  };
  tick();
  const interval = window.setInterval(tick, ms);
  const onVisible = () => { if (!document.hidden) fn(); };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
