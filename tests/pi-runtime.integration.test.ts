import { test, expect, beforeAll, afterAll } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { z } from "zod";
import { db, pool, OWNER_ID, WORKSPACE_ID } from "../packages/core/src/db";
import { modelConnections, workspaces } from "../packages/core/src/schema";
import { executionConnection } from "../packages/core/src/model-connections";
import { PiProvider } from "../packages/core/src/pi-runtime";
import { GET, POST, PATCH } from "../apps/web/app/api/[...path]/route";
import { piTestServer } from "./helpers/pi-server";
import { runOneJob } from "../packages/core/src/jobs";
import { eq } from "drizzle-orm";
beforeAll(async () => {
  await migrate(db, { migrationsFolder: "./migrations" });
  await db
    .insert(workspaces)
    .values({ id: WORKSPACE_ID, owner_id: OWNER_ID, name: "test" })
    .onConflictDoNothing();
});
afterAll(() => pool.end());
async function call(
  path: string,
  body?: unknown,
  method = "POST",
  key = crypto.randomUUID(),
) {
  const response = await (
    body === undefined ? GET : method === "PATCH" ? PATCH : POST
  )(
    new Request(`http://localhost/api/${path}`, {
      method: body === undefined ? "GET" : method,
      headers: { "Idempotency-Key": key },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return { status: response.status, ...(await response.json()) };
}
for (const protocol of [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
] as const)
  test(`Pi invokes real ${protocol} HTTP adapter and executes submit_result with actual usage`, async () => {
    const server = await piTestServer(() => ({
      text: "HTTP 契约 fixture，非真实模型",
    }));
    try {
      const result = await new PiProvider({
        connection: {
          id: crypto.randomUUID(),
          version: 1,
          name: "test",
          protocol,
          base_url: server.url + (protocol.startsWith("openai") ? "/v1" : ""),
          model: "fixture-model",
          api_key: "unit-only-secret",
          max_tokens: 1024,
          context_window: 32000,
        },
      }).generateStructured(
        z.object({ text: z.string() }),
        "Return test text with submit_result",
      );
      expect(result.output.text).toContain("非真实模型");
      expect(result.metadata.runtime).toBe("pi-agent-core");
      expect(result.metadata.token_usage).toBe(18);
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0].path).toContain(
        protocol === "openai-completions"
          ? "/chat/completions"
          : protocol === "openai-responses"
            ? "/responses"
            : "/messages",
      );
      expect(server.requests[0].auth).toContain("unit-only-secret");
    } finally {
      await server.close();
    }
  });
test("connection secrets stay encrypted and redacted; queued Pi training persists tool events and fixed configuration", async () => {
  const server = await piTestServer((body) => {
    const tools = body.tools as {
      function: {
        name: string;
        parameters: { properties: Record<string, unknown> };
      };
    }[];
    return tools.find((t) => t.function.name === "submit_result")!.function
      .parameters.properties.candidates
      ? { candidates: ["自动化候选甲", "自动化候选乙"] }
      : {
          title: "Pi fixture",
          prompt: "本次自动化训练 " + crypto.randomUUID(),
          genre: "narrative",
          target_dimension: "具体",
          difficulty: "normal",
          constraints: [],
          generation_id: "fixture",
        };
  });
  try {
    const input = {
      name: "Pi isolated fixture",
      protocol: "openai-completions",
      base_url: server.url + "/v1",
      model: "fixture-model",
      api_key: "unit-only-secret",
      is_default: true,
    };
    const created = await call("model-connections", input);
    expect(created.status).toBe(200);
    expect(JSON.stringify(created)).not.toContain("unit-only-secret");
    const stored = await db.query.modelConnections.findFirst({
      where: eq(modelConnections.id, created.data.id),
    });
    expect(stored?.key_cipher).not.toContain("unit-only-secret");
    expect(stored?.key_cipher).toContain(".");
    expect(
      (await call("model-connections")).data.find(
        (c: { id: string }) => c.id === created.data.id,
      ).has_api_key,
    ).toBe(true);
    const project = (
      await call("projects", { name: "Pi training fixture", domain: "writing" })
    ).data;
    const task = (
      await call("sessions", {
        project_id: project.id,
        mode: "writing",
        candidate_count: 2,
        generation_source: "pi",
      })
    ).data;
    expect(task.job.status).toBe("queued");
    for (let i = 0; i < 20; i++) {
      await runOneJob();
      if ((await call(`jobs/${task.job_id}`)).data.status === "succeeded")
        break;
    }
    expect((await call(`jobs/${task.job_id}`)).data.status).toBe("succeeded");
    const snapshot = (await call(`sessions/${task.session.id}`)).data;
    expect(snapshot.candidates).toHaveLength(2);
    expect(snapshot.candidates[0].model_details_json.runtime).toBe(
      "pi-agent-core",
    );
    const execution = (await call(`jobs/${task.job_id}/execution`)).data;
    expect(
      execution.events.some(
        (e: { type: string }) => e.type === "tool_execution_end",
      ),
    ).toBe(true);
    expect(JSON.stringify(execution)).not.toContain("unit-only-secret");
    expect(execution.config.model).toBe("fixture-model");
    const edited = await call(
      `model-connections/${created.data.id}`,
      { ...input, model: "fixture-model-v2", expected_version: 1 },
      "PATCH",
    );
    expect(edited.data.version).toBe(2);
    expect((await executionConnection(task.job_id)).model).toBe(
      "fixture-model",
    );
    expect(
      (
        await call(
          `model-connections/${created.data.id}`,
          { ...input, name: "changed", expected_version: 99 },
          "PATCH",
        )
      ).status,
    ).toBe(409);
    expect(
      JSON.stringify(
        await (await GET(new Request("http://localhost/api/export"))).json(),
      ),
    ).not.toContain("unit-only-secret");
  } finally {
    await server.close();
  }
});
test("Pi runs independent topics, review-only revisions, contextual checks and authorized corpus extraction", async () => {
  let output: unknown;
  const server = await piTestServer(() => output);
  async function successful(path: string, body?: unknown) {
    const response = await call(path, body);
    expect(response.status, JSON.stringify(response.error)).toBe(200);
    return response.data;
  }
  async function finish(id: string) {
    for (let i = 0; i < 20; i++) {
      await runOneJob();
      const job = await successful(`jobs/${id}`);
      if (job.status === "succeeded") return job;
      if (job.status === "failed") throw new Error(job.error_code);
    }
    throw new Error("Pi fixture job did not finish");
  }
  try {
    const connection = await successful("model-connections", {
      name: "7-kind fixture",
      protocol: "openai-completions",
      base_url: server.url + "/v1",
      model: "fixture-model",
      is_default: true,
    });
    output = { text: "connection ok" };
    const key = crypto.randomUUID(),
      testBody = { data_transfer_confirmed: true };
    expect(
      (
        await call(
          `model-connections/${connection.id}/test`,
          testBody,
          "POST",
          key,
        )
      ).data.connected,
    ).toBe(true);
    expect(
      (
        await call(
          `model-connections/${connection.id}/test`,
          testBody,
          "POST",
          key,
        )
      ).data.connected,
    ).toBe(true);
    expect(server.requests).toHaveLength(1);
    const project = await successful("projects", {
      name: "All Pi jobs fixture",
      domain: "writing",
    });
    const topic = await successful("topics/generate", {
      project_id: project.id,
      generation_source: "pi",
    });
    output = {
      title: "主题 fixture",
      prompt: "描写一次关店动作 " + crypto.randomUUID(),
      genre: "narrative",
      target_dimension: "具体",
      difficulty: "normal",
      constraints: [],
      generation_id: "fixture",
    };
    await finish(topic.job_id);
    expect(await successful(`topics?project_id=${project.id}`)).toHaveLength(1);
    const session = await successful("sessions", {
      project_id: project.id,
      mode: "writing",
      source: "manual",
      prompt: "动作",
      candidate_count: 2,
      generation_source: "pi",
    });
    output = { candidates: ["他关上灯。", "他放下门帘。"] };
    await finish(session.job_id);
    const state = await successful(`sessions/${session.session.id}`);
    const revision = await successful("revisions", {
      document_version_id: state.document_versions[0].id,
      operation: "revise_document",
      instruction: "保持原意",
      generation_source: "pi",
    });
    output = { replacement: "他把灯关上。", rationale: "自动化 fixture" };
    await finish(revision.job_id);
    const revisions = await successful(
      `revisions?session_id=${session.session.id}`,
    );
    expect(revisions[0].status).toBe("pending");
    const contextual = await successful("patterns/context", {
      generation_source: "pi",
      text: "不是迟到，而是没来。",
      context: { domain: "writing", project_id: project.id },
    });
    output = {
      judgements: contextual.deterministic.findings.map(
        (_: unknown, i: number) => ({
          finding_index: i,
          verdict: "uncertain",
          exception: null,
          reason: "测试上下文不足",
        }),
      ),
    };
    await finish(contextual.job_id);
    const corpus = await successful("corpora", {
      project_id: project.id,
      filename: "fixture.txt",
      content: "店主把凳子倒扣在桌上。",
      source_name: "自动化 fixture",
      license_confirmed: true,
      purpose: "positive",
    });
    const detail = await successful(`corpora/${corpus.asset.id}`);
    const extract = await successful(`corpora/${corpus.asset.id}/extract`, {
      generation_source: "pi",
      data_transfer_confirmed: true,
      segment_ids: [detail.segments[0].id],
    });
    output = {
      discoveries: [
        {
          config: {
            title: "动作 fixture",
            instruction: "保持具体动作",
            family: "pi-actions",
            match_spec: { kind: "guidance" },
            scope: {
              level: "project",
              domain: "writing",
              project_id: project.id,
            },
          },
          evidence: [{ segment_id: detail.segments[0].id, quote: "倒扣" }],
          rationale: "只引用授权片段",
        },
      ],
    };
    await finish(extract.job_id);
    const after = await successful(`corpora/${corpus.asset.id}`);
    expect(after.discoveries).toHaveLength(1);
    expect(after.discoveries[0].status).toBe("proposed");
  } finally {
    await server.close();
  }
});
test("invalid Pi output fails after a finite four turns and never falls back to fixture candidates", async () => {
  const server = await piTestServer(() => ({ invalid: true }));
  try {
    await expect(
      new PiProvider({
        connection: {
          id: crypto.randomUUID(),
          version: 1,
          name: "invalid",
          protocol: "openai-completions",
          base_url: server.url + "/v1",
          model: "fixture-model",
          api_key: "",
          max_tokens: 1024,
          context_window: 32000,
        },
      }).generateText("schema fixture"),
    ).rejects.toMatchObject({ code: "MODEL_OUTPUT_INVALID" });
    expect(server.requests).toHaveLength(4);
  } finally {
    await server.close();
  }
});
test("unconfigured Pi jobs fail explicitly and persist no simulated candidates", async () => {
  await db
    .update(modelConnections)
    .set({ is_default: false })
    .where(eq(modelConnections.owner_id, OWNER_ID));
  const project = (
    await call("projects", { name: "No-model fixture", domain: "writing" })
  ).data;
  const created = (
    await call("sessions", {
      project_id: project.id,
      mode: "writing",
      source: "manual",
      prompt: "No model configured",
      candidate_count: 2,
      generation_source: "pi",
    })
  ).data;
  let job;
  for (let i = 0; i < 40; i++) {
    await runOneJob();
    job = (await call(`jobs/${created.job_id}`)).data;
    if (job.status === "failed") break;
  }
  expect(job.error_code).toBe("MODEL_NOT_CONFIGURED");
  expect(job.status).toBe("failed");
  expect(
    (await call(`sessions/${created.session.id}`)).data.candidates,
  ).toHaveLength(0);
});
test("Pi cancellation aborts an in-flight HTTP call rather than fabricating output", async () => {
  const server = await piTestServer(() => undefined),
    controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 250);
  try {
    await expect(
      new PiProvider({
        signal: controller.signal,
        connection: {
          id: crypto.randomUUID(),
          version: 1,
          name: "cancel",
          protocol: "openai-completions",
          base_url: server.url + "/v1",
          model: "fixture-model",
          api_key: "",
          max_tokens: 1024,
          context_window: 32000,
        },
      }).generateText("cancel fixture"),
    ).rejects.toMatchObject({ code: "JOB_CANCELLED" });
  } finally {
    clearTimeout(timer);
    await server.close();
  }
});
