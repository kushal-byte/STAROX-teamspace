import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { reloadForNewBuild } from "./components/AppErrorBoundary";
import "./index.css";

// Routes are lazy chunks with hashed names. After a deploy, a tab opened on
// the previous build asks for chunks that no longer exist; reload once onto
// the new build instead of showing a broken page. The timestamp guard stops a
// reload loop if the chunk is genuinely missing.
// Shares its once-a-minute guard with AppErrorBoundary, which catches the
// same failure when it surfaces as a lazy page's import error instead.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForNewBuild()) event.preventDefault();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);