import * as React from "react";

const MOBILE_BREAKPOINT = 768;
const COMPACT_BREAKPOINT = 860;

// Shared by useIsMobile/useIsCompact below — a matchMedia listener only
// fires on an actual threshold crossing, unlike a raw `resize` listener
// (which several call sites used to paste privately, firing on every
// resize tick with no debounce).
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener("change", onChange);
    setMatches(mql.matches);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);

  return !!matches;
}

export function useIsMobile() {
  return useMediaQuery(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
}

// Local three-column-shell collapse point (Wire) — a different,
// legitimate threshold from the global mobile cutoff above: those shells
// need more room than a phone-sized breakpoint alone would capture.
export function useIsCompact(threshold: number = COMPACT_BREAKPOINT) {
  return useMediaQuery(`(max-width: ${threshold - 1}px)`);
}
