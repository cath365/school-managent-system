/* Starts a tool with a Node.js version that Next.js supports.
   Normally that is the Node you have installed. If it is an unfinished test version (such as 27.0.0-alpha)
   or older than 22, the stable copy in node_modules/node-win-x64 is used instead. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
const tools = { next: "next/dist/bin/next", tsx: "tsx/dist/cli.mjs" };
const [tool, ...args] = process.argv.slice(2); const root = path.resolve(import.meta.dirname ?? ".", "..");
const usable = !process.version.includes("-") && Number(process.versions.node.split(".")[0]) >= 22;
const spare = path.join(root, "node_modules", "node-win-x64", "bin", "node.exe");
if (!usable && !existsSync(spare)) { console.error(`Node.js ${process.version} can't run this app. Install the LTS version from https://nodejs.org and try again.`); process.exit(1); }
const child = spawn(usable ? process.execPath : spare, [path.join(root, "node_modules", tools[tool]), ...args], { stdio: "inherit", cwd: root });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
child.on("exit", (code) => process.exit(code ?? 1));
