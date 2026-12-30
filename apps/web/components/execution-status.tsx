"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../lib/api";
import type { executionView } from "@skillforge/core/model-connections";
export default function ExecutionStatus({ jobId }: { jobId: string }) {
  const [error, setError] = useState("");
  const [data, setData] = useState<Awaited<
    ReturnType<typeof executionView>
  > | null>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      api<Awaited<ReturnType<typeof executionView>>>(`jobs/${jobId}/execution`)
        .then((value) => {
          if (active) setData(value);
        })
        .catch(() => {});
    void load();
    const timer = setInterval(load, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [jobId]);
  if (!data || data.job.source !== "pi") return null;
  return (
    <details data-testid="pi-execution">
      <summary>
        Pi 执行 · {data.job.status} ·{" "}
        {data.config ? String(data.config.model) : "等待模型配置"} ·{" "}
        {data.events.length} 条事件
      </summary>
      <p>
        {data.config && (
          <>
            固定配置 v{String(data.config.version)} ·{" "}
            {String(data.config.protocol)} · {String(data.config.base_url)}
          </>
        )}
      </p>
      {data.job.error_code && (
        <p className="notice error">
          执行错误：{data.job.error_code}。请检查模型连接、协议和网络后重试。
        </p>
      )}
      <Link href="/settings">检查模型连接</Link>
      {error && <p role="alert">{error}</p>}
      {["failed", "cancelled", "queued", "running"].includes(
        data.job.status,
      ) && (
        <button
          className="secondary"
          onClick={() => {
            setError("");
            void api(
              `jobs/${jobId}/${["failed", "cancelled"].includes(data.job.status) ? "retry" : "cancel"}`,
              "POST",
              {},
            ).catch((e) => setError(e.message));
          }}
        >
          {["failed", "cancelled"].includes(data.job.status)
            ? "重试 Pi 任务"
            : "取消 Pi 任务"}
        </button>
      )}
      <p>
        仅记录阶段、工具名和实际用量，不记录私人推理或密钥。成本以服务商账单为准。
      </p>
      {data.events.map((event) => (
        <p className="mono" key={event.id}>
          {event.type} · {JSON.stringify(event.details)}
        </p>
      ))}
    </details>
  );
}
