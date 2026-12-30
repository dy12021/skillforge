import { setTimeout } from "node:timers/promises";
import { runOneJob } from "../packages/core/src/jobs";
import { pool } from "../packages/core/src/db";
let running = true;
const controller = new AbortController();
function stop() {
  running = false;
  controller.abort();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// IPC disconnect also handles a force-closed Windows Web parent.
process.on("disconnect", stop);
console.log("SkillForge 内置 Pi worker ready");
try {
  do {
    const didWork = await runOneJob(controller.signal);
    if (!didWork) await setTimeout(800);
  } while (running && !process.argv.includes("--once"));
} finally {
  await pool.end();
}
