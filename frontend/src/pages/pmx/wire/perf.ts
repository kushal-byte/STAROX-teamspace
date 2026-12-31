// Temporary dev-only timing instrumentation for the Wire performance pass —
// real performance.now() marks, not guesses. Dead code in production builds
// (import.meta.env.DEV is statically false there, so this becomes a no-op
// that bundlers can tree-shake).
const DEV = (import.meta as any).env?.DEV;

export function mark(label: string) {
  if (!DEV) return;
  performance.mark(`wire:${label}:start`);
}

export function measure(label: string, description?: string) {
  if (!DEV) return;
  try {
    performance.mark(`wire:${label}:end`);
    const m = performance.measure(`wire:${label}`, `wire:${label}:start`, `wire:${label}:end`);
    const ms = m.duration;
    const flag = ms > 500 ? " !!!" : ms > 250 ? " !!" : ms > 100 ? " !" : "";
    // eslint-disable-next-line no-console
    console.debug(`[wire perf] ${description || label}: ${ms.toFixed(0)}ms${flag}`);
  } catch {
    // mark missing (e.g. measure called without a matching mark) — ignore
  }
}
