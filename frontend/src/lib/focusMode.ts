import { create } from "zustand";

// Focus mode hides the app chrome (global sidebar + top bar) so Wire
// and Ops boards get the whole window. Optionally also puts
// the browser into real full screen. Remembered per browser.
const KEY = "starox-focus-mode";

function load(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}
function save(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* storage blocked */ }
}

interface FocusModeState {
  focus: boolean;
  setFocus: (on: boolean) => void;
  toggleFocus: () => void;
  /** Focus mode plus the browser's own full screen. */
  toggleFullScreen: () => void;
}

export const useFocusMode = create<FocusModeState>((set, get) => ({
  focus: load(),
  setFocus: (on) => { save(on); set({ focus: on }); },
  toggleFocus: () => get().setFocus(!get().focus),
  toggleFullScreen: () => {
    const doc = document as Document & { webkitFullscreenElement?: Element };
    const isFull = !!(document.fullscreenElement || doc.webkitFullscreenElement);
    if (isFull) {
      void document.exitFullscreen?.().catch(() => {});
      get().setFocus(false);
    } else {
      get().setFocus(true);
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  },
}));

// Leaving browser full screen with Esc also leaves focus mode, when focus
// mode was entered through full screen.
if (typeof document !== "undefined") {
  let wasFull = false;
  document.addEventListener("fullscreenchange", () => {
    const isFull = !!document.fullscreenElement;
    if (wasFull && !isFull) useFocusMode.getState().setFocus(false);
    wasFull = isFull;
  });
}
