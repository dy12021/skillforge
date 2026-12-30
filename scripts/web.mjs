import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
// Load environment without putting --env-file in execArgv: Next's workers forward execArgv through NODE_OPTIONS.
if (existsSync(".env")) process.loadEnvFile(".env");
process.env.RAYON_NUM_THREADS ??= "1";
process.env.UV_THREADPOOL_SIZE ??= "1";
process.env.NEXT_TELEMETRY_DISABLED ??= "1";
const [mode, ...extra] = process.argv.slice(2);
if (!["dev", "build", "start"].includes(mode))
  throw new Error("Expected dev, build, or start");
const next = resolve("apps/web/node_modules/next/dist/bin/next");
process.argv = [
  process.execPath,
  next,
  mode,
  "apps/web",
  ...(mode === "build"
    ? ["--webpack"]
    : mode === "dev"
      ? ["--webpack", "--hostname", "127.0.0.1"]
      : ["--hostname", "127.0.0.1"]),
  ...extra,
];
if (mode !== "build" && process.env.SKILLFORGE_AUTOWORKER !== "false") {
  let worker,
    restartTimer,
    restarts = 0,
    stopping = false;
  function startWorker() {
    worker = spawn(
      process.execPath,
      ["--import", "tsx", resolve("scripts/worker.ts")],
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: ["ignore", "inherit", "inherit", "ipc"],
        windowsHide: true,
      },
    );
    worker.on("error", () =>
      process.stderr.write(
        "SkillForge worker 启动失败，请检查 Node/tsx 与数据库配置。\n",
      ),
    );
    worker.once("exit", () => {
      if (stopping) return;
      if (restarts++ < 3) {
        process.stderr.write("SkillForge worker 已退出，正在有限重启。\n");
        restartTimer = setTimeout(startWorker, 1000 * restarts);
      } else {
        process.stderr.write(
          "SkillForge worker 连续退出，请检查数据库并重启应用。任务仍保留在数据库中。\n",
        );
      }
    });
  }
  startWorker();
  process.once("exit", () => {
    stopping = true;
    clearTimeout(restartTimer);
    worker?.kill("SIGTERM");
  });
}
await import(pathToFileURL(next).href);
