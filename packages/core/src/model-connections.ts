import { z } from "zod";
import { and, eq, sql, asc } from "drizzle-orm";
import { db, OWNER_ID, type Tx } from "./db";
import {
  modelConnections,
  modelExecutions,
  modelExecutionEvents,
} from "./schema";
import { encryptSecret, decryptSecret } from "./secret-vault";
import { AppError, requireValue } from "./errors";
export const connectionConfig = z.object({
  name: z.string().trim().min(1).max(100),
  protocol: z.enum([
    "openai-completions",
    "openai-responses",
    "anthropic-messages",
  ]),
  base_url: z
    .url()
    .max(1000)
    .refine((value) => {
      const url = new URL(value);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      );
    }, "使用不含凭据、查询参数或片段的 HTTP(S) Base URL"),
  model: z.string().trim().min(1).max(200),
  max_tokens: z.number().int().min(128).max(32768).default(4096),
  context_window: z.number().int().min(2048).max(2000000).default(128000),
});
export const connectionInput = connectionConfig
  .extend({
    api_key: z.string().max(4096).optional(),
    is_default: z.boolean().default(false),
    enabled: z.boolean().default(true),
    expected_version: z.number().int().positive().optional(),
  })
  .strict();
export type ConnectionConfig = z.infer<typeof connectionConfig>;
export type RuntimeConnection = ConnectionConfig & {
  id: string;
  version: number;
  api_key: string;
};
function publicRow(row: typeof modelConnections.$inferSelect) {
  const { key_cipher, ...safe } = row;
  return { ...safe, has_api_key: !!key_cipher };
}
export async function listConnections() {
  return (
    await db
      .select()
      .from(modelConnections)
      .where(eq(modelConnections.owner_id, OWNER_ID))
      .orderBy(asc(modelConnections.created_at))
  ).map(publicRow);
}
export async function saveConnection(
  tx: Tx,
  input: z.infer<typeof connectionInput>,
  id?: string,
) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${OWNER_ID + ":models"}))`,
  );
  const old = id
    ? requireValue(
        await tx.query.modelConnections.findFirst({
          where: and(
            eq(modelConnections.id, id),
            eq(modelConnections.owner_id, OWNER_ID),
          ),
        }),
      )
    : null;
  if (old && old.version !== input.expected_version)
    throw new AppError(409, "VERSION_CONFLICT", "模型连接已改变，请刷新");
  if (input.is_default && !input.enabled)
    throw new AppError(400, "MODEL_DISABLED", "默认连接必须启用");
  if (input.is_default)
    await tx
      .update(modelConnections)
      .set({ is_default: false, version: sql`${modelConnections.version} + 1` })
      .where(
        and(
          eq(modelConnections.owner_id, OWNER_ID),
          eq(modelConnections.is_default, true),
        ),
      );
  const values = {
    ...connectionConfig.parse(input),
    owner_id: OWNER_ID,
    key_cipher:
      input.api_key === undefined
        ? (old?.key_cipher ?? null)
        : input.api_key
          ? await encryptSecret(input.api_key)
          : null,
    is_default: input.is_default,
    enabled: input.enabled,
    version: (old?.version ?? 0) + 1,
  };
  const [row] = old
    ? await tx
        .update(modelConnections)
        .set(values)
        .where(eq(modelConnections.id, old.id))
        .returning()
    : await tx.insert(modelConnections).values(values).returning();
  return publicRow(row);
}
export async function runtimeConnection(
  id?: string,
): Promise<RuntimeConnection> {
  const row = await db.query.modelConnections.findFirst({
    where: and(
      eq(modelConnections.owner_id, OWNER_ID),
      id ? eq(modelConnections.id, id) : eq(modelConnections.is_default, true),
      eq(modelConnections.enabled, true),
    ),
  });
  if (!row)
    throw new AppError(
      400,
      "MODEL_NOT_CONFIGURED",
      "尚未设置或启用模型连接，请到设置页添加默认连接",
    );
  return {
    ...connectionConfig.parse(row),
    id: row.id,
    version: row.version,
    api_key: await decryptSecret(row.key_cipher),
  };
}
export async function executionConnection(
  jobId: string,
): Promise<RuntimeConnection> {
  let row = await db.query.modelExecutions.findFirst({
    where: and(
      eq(modelExecutions.owner_id, OWNER_ID),
      eq(modelExecutions.job_id, jobId),
    ),
  });
  if (!row) {
    const connection = await runtimeConnection();
    const cipher = connection.api_key
      ? await encryptSecret(connection.api_key)
      : null;
    const { api_key: _secret, ...config } = connection;
    void _secret;
    await db
      .insert(modelExecutions)
      .values({
        owner_id: OWNER_ID,
        job_id: jobId,
        connection_id: connection.id,
        config_json: config,
        key_cipher: cipher,
      })
      .onConflictDoNothing();
    row = requireValue(
      await db.query.modelExecutions.findFirst({
        where: eq(modelExecutions.job_id, jobId),
      }),
    );
  }
  return {
    ...connectionConfig.parse(row.config_json),
    id: row.connection_id,
    version: Number(row.config_json.version),
    api_key: await decryptSecret(row.key_cipher),
  };
}
export async function executionEvent(
  jobId: string,
  event_type: string,
  details_json: Record<string, unknown> = {},
) {
  await db
    .insert(modelExecutionEvents)
    .values({ owner_id: OWNER_ID, job_id: jobId, event_type, details_json });
}
export async function executionView(jobId: string) {
  const { getJob } = await import("./training");
  const job = await getJob(jobId);
  const row = await db.query.modelExecutions.findFirst({
    where: and(
      eq(modelExecutions.owner_id, OWNER_ID),
      eq(modelExecutions.job_id, jobId),
    ),
  });
  return {
    job: {
      status: job.status,
      error_code: job.error_code,
      source: job.payload.generation_source,
    },
    config: row?.config_json ?? null,
    events: await db
      .select({
        id: modelExecutionEvents.id,
        type: modelExecutionEvents.event_type,
        details: modelExecutionEvents.details_json,
        created_at: modelExecutionEvents.created_at,
      })
      .from(modelExecutionEvents)
      .where(
        and(
          eq(modelExecutionEvents.owner_id, OWNER_ID),
          eq(modelExecutionEvents.job_id, jobId),
        ),
      )
      .orderBy(asc(modelExecutionEvents.created_at)),
  };
}
