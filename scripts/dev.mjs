// Runs the API and the web app together, and stops both when one stops.
import { spawn } from "node:child_process";

const children = ["backend", "frontend"].map((dir) => spawn("npm run dev", { cwd: dir, stdio: "inherit", shell: true }));
const stop = () => { for (const child of children) child.kill(); };
for (const child of children) child.on("exit", (code) => { stop(); process.exitCode ||= code ?? 0; });
process.on("SIGINT", stop);
