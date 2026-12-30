import { test, expect } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { piTestServer } from "../helpers/pi-server";
test("standalone Web → real Pi HTTP/tools → feedback → proposed rule → confirmed Skill → five blind pairs", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  let output: unknown = { text: "fixture connection ok" };
  const server = await piTestServer(() => output);
  async function api(path: string, body?: unknown) {
    const response =
      body === undefined
        ? await request.get(`/api/${path}`)
        : await request.post(`/api/${path}`, {
            data: body,
            headers: { "Idempotency-Key": crypto.randomUUID() },
          });
    const value = await response.json();
    expect(response.ok(), JSON.stringify(value.error)).toBe(true);
    return value.data;
  }
  async function worker(jobId: string) {
    // The persistent test queue may include jobs from other regression cases.
    for (let i = 0; i < 80; i++) {
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "scripts/worker.ts", "--once"],
        {
          windowsHide: true,
          env: {
            ...process.env,
            DATABASE_URL:
              process.env.TEST_DATABASE_URL ??
              "postgresql://skillforge:skillforge_test@127.0.0.1:55433/skillforge_test",
            MODEL_PROVIDER: "mock",
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let log = "";
      child.stdout.on("data", (chunk) => (log += chunk));
      child.stderr.on("data", (chunk) => (log += chunk));
      const code = await new Promise((resolve) => child.once("close", resolve));
      expect(code, log).toBe(0);
      const job = await api(`jobs/${jobId}`);
      if (job.status === "succeeded") return;
      if (job.status === "failed") throw new Error(job.error_code);
    }
    throw new Error("Pi job did not finish");
  }
  try {
    await page.goto("/settings");
    await page
      .getByLabel("连接名称", { exact: true })
      .fill("独立 Pi E2E fixture " + crypto.randomUUID().slice(0, 8));
    await page.getByLabel("Base URL", { exact: true }).fill(server.url + "/v1");
    await page.getByLabel("模型 ID", { exact: true }).fill("fixture-model");
    await page
      .getByLabel("API Key（编辑留空保留原密钥）")
      .fill("unit-only-secret");
    await page
      .getByRole("button", { name: "保存模型连接", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "模型连接状态" }),
    ).toContainText("连接已保存");
    await expect(page.getByLabel("API Key（编辑留空保留原密钥）")).toHaveValue(
      "",
    );
    await mkdir("docs/evidence", { recursive: true });
    await page.screenshot({
      path: "docs/evidence/standalone-pi-settings.png",
      fullPage: true,
    });
    const project = await api("projects", {
      name: "独立 Pi 流程 fixture " + crypto.randomUUID().slice(0, 8),
      domain: "writing",
    });
    output = {
      candidates: [
        "自动化 Pi 候选甲：店主收好凳子。",
        "自动化 Pi 候选乙：他拉下卷帘。",
        "自动化 Pi 候选丙：门外的灯还亮着。",
      ],
    };
    await page.goto(`/projects/${project.id}`);
    await page.getByLabel("生成来源").selectOption("pi");
    await page.getByLabel("题目来源").selectOption("manual");
    await page
      .getByLabel("训练题目", { exact: true })
      .fill("描写关店动作，保留事实。");
    await page.getByRole("button", { name: "创建训练会话" }).click();
    await expect(page).toHaveURL(/\/sessions\/[^/]+\/compare$/);
    const sessionId = page.url().split("/").at(-2)!,
      state = await api(`sessions/${sessionId}`);
    await worker(state.jobs.at(-1).id);
    await expect(page.getByTestId("candidate")).toHaveCount(3);
    await expect(page.getByTestId("pi-execution")).toContainText("Pi 执行");
    await page.getByLabel("反馈方式").selectOption("none");
    await page
      .getByLabel("候选 B 评语", { exact: true })
      .fill("自动化测试：具体动作更好。");
    await page
      .getByLabel("候选 C 人工改写", { exact: true })
      .fill("自动化改写：店主把凳子倒扣在桌上。");
    await page.getByRole("button", { name: "保存本轮反馈" }).click();
    await expect(page.getByRole("status")).toContainText("已保存到数据库");
    const proposed = await api("preferences/propose", {
      project_id: project.id,
      generation_source: "pi",
    });
    output = {
      proposals: [
        {
          config: {
            title: "Pi fixture：动作表达",
            instruction: "优先写可观察动作，保留事实",
            family: "pi-e2e",
            match_spec: { kind: "guidance" },
            scope: {
              level: "project",
              project_id: project.id,
              domain: "writing",
            },
          },
          evidence_ids: proposed.job.payload.evidence.map(
            (e: { id: string }) => e.id,
          ),
          counter_evidence_ids: [],
          rationale: "两条自动化反馈，非个人偏好",
          confidence_summary: "测试 fixture",
        },
      ],
    };
    await worker(proposed.job.id);
    await page.goto(`/preferences?project_id=${project.id}`);
    const rule = page
      .getByTestId("preference-rule")
      .filter({ hasText: "Pi fixture：动作表达" });
    await expect(rule).toContainText("proposed");
    await rule.getByRole("button", { name: "确认规则", exact: true }).click();
    await expect(rule).toContainText("confirmed");
    const build = (
      await api("skills/builds", {
        project_id: project.id,
        type: "personalized-writing",
      })
    ).build;
    expect(build.rules_snapshot.length).toBeGreaterThan(0);
    await page.goto(`/skills/${build.id}`);
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "下载此不可变版本 ZIP" }).click();
    const directory = resolve(".local/standalone-pi-e2e", crypto.randomUUID());
    await mkdir(directory, { recursive: true });
    const zip = resolve(directory, "personalized-writing.zip");
    await (await download).saveAs(zip);
    for (const args of [
      ["skill", "validate", zip],
      [
        "skill",
        "install",
        zip,
        "--target",
        resolve(directory, ".agents/skills"),
      ],
    ]) {
      const cli = spawnSync(
        process.execPath,
        [".agents/skills/skillforge/scripts/skillforge.mjs", ...args],
        { encoding: "utf8", windowsHide: true },
      );
      expect(cli.status, cli.stdout + cli.stderr).toBe(0);
    }
    const evaluation = await api("evaluations", {
      build_id: build.id,
      generation_source: "pi",
      test_run: true,
    });
    output = { text: "自动化保留题响应 fixture" };
    await worker(evaluation.job_id);
    await page.goto(evaluation.url);
    await expect(page.getByTestId("evaluation-left")).toBeVisible();
    expect(
      (await api(`evaluations/${evaluation.run.id}/results`)).mapping,
    ).toBeNull();
    for (let i = 0; i < 5; i++) {
      await page.getByRole("radio", { name: "两者平手", exact: true }).check();
      await page.getByRole("button", { name: "保存本题投票" }).click();
      await expect
        .poll(
          async () =>
            (await api(`evaluations/${evaluation.run.id}`)).voted_count,
        )
        .toBe(i + 1);
    }
    const result = await api(`evaluations/${evaluation.run.id}/results`);
    expect(result.test_sample_count).toBe(5);
    expect(result.metrics).toBeNull();
    expect(result.human_sample_count).toBe(0);
    expect(server.requests.length).toBeGreaterThanOrEqual(12);
    await mkdir("docs/evidence", { recursive: true });
    await page.screenshot({
      path: "docs/evidence/standalone-pi.png",
      fullPage: true,
    });
  } finally {
    await server.close();
  }
});
