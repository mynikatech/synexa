// Deliberately bind to loopback: the render API runs local subprocesses.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") throw new Error("Expected dev or start.");
const venv = fileURLToPath(new URL(process.platform==="win32"?"../../video/.venv/Scripts/python.exe":"../../video/.venv/bin/python",import.meta.url));
const python = process.env.SYNEXA_PYTHON || (existsSync(venv) ? venv : undefined);
const child = spawn(process.execPath, [
  require.resolve("next/dist/bin/next"), mode, "--hostname", "127.0.0.1", "--port", "3000",
], {
  stdio: "inherit",
  env: { ...process.env, SYNEXA_LOCAL_RENDER: "1", ...(python?{SYNEXA_PYTHON:python}:{}) },
});
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { if (!child.killed) child.kill(signal); });
}
