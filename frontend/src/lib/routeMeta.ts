// The browser-tab title for each page.
import { OPS_TOOLS } from "./opsTools";

const APP = "STAROX Teamspace";

export function titleFor(pathname: string): string {
  const ops = /^\/pmx\/ops\/([\w-]+)/.exec(pathname);
  const name = ops ? OPS_TOOLS.find((t) => t.path === ops[1])?.name
    : pathname.startsWith("/pmx/ops") ? "Ops"
    : pathname.startsWith("/pmx/wire") ? "Wire"
    : pathname.startsWith("/pmx/settings") ? "Settings"
    : pathname.startsWith("/pmx/products") ? "Workspaces"
    : pathname.startsWith("/public/") ? "Roadmap"
    : pathname === "/profile" ? "Profile"
    : pathname === "/notifications" ? "Notifications"
    : undefined;
  return name ? `${name} · ${APP}` : APP;
}
