"use client";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { listConnections } from "@skillforge/core/model-connections";
type Row = Awaited<ReturnType<typeof listConnections>>[number];
const empty = {
  name: "",
  protocol: "openai-completions",
  base_url: "https://api.openai.com/v1",
  model: "",
  max_tokens: 4096,
  context_window: 128000,
  is_default: true,
  enabled: true,
};
export default function ModelConnections() {
  const [rows, setRows] = useState<Row[]>([]),
    [form, setForm] = useState(empty),
    [editing, setEditing] = useState<Row | null>(null),
    [key, setKey] = useState(""),
    [clearKey, setClearKey] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    [consent, setConsent] = useState(false);
  const load = () => api<Row[]>("model-connections").then(setRows);
  useEffect(() => {
    api<Row[]>("model-connections")
      .then(setRows)
      .catch((e) => setError(e.message));
  }, []);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("保存中…");
    try {
      await api(
        editing ? `model-connections/${editing.id}` : "model-connections",
        editing ? "PATCH" : "POST",
        {
          ...form,
          ...(editing ? { expected_version: editing.version } : {}),
          ...(clearKey ? { api_key: "" } : key ? { api_key: key } : {}),
        },
      );
      setKey("");
      setClearKey(false);
      setEditing(null);
      setForm(empty);
      await load();
      setStatus(
        "连接已保存；未自动调用模型。默认连接用于新任务，运行中的任务保持固定配置。",
      );
    } catch (e) {
      setError((e as Error).message);
      setStatus("保存失败，配置已保留");
    } finally {
      setBusy(false);
    }
  }
  async function test(row: Row) {
    setBusy(true);
    setError("");
    setStatus("正在通过 Pi 调用配置的模型…");
    try {
      const result = await api<{
        connected: boolean;
        metadata: { token_usage: number | null };
      }>(`model-connections/${row.id}/test`, "POST", {
        data_transfer_confirmed: consent,
      });
      setStatus(
        `Pi 连接测试成功 · 实际用量 ${result.metadata.token_usage ?? "供应商未报告"} tokens`,
      );
    } catch (e) {
      setError((e as Error).message);
      setStatus("连接测试失败；未使用模拟结果替代");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>模型连接 · 内置 Pi Agent</h2>
      <p>
        配置 OpenAI Chat Completions／Responses 或 Anthropic Messages 兼容
        API。Base URL 可指向你授权的中转服务。API Key
        加密保存在本机服务端，不返回页面或备份。使用本地无密钥服务时可留空。
      </p>
      {error && (
        <div role="alert" aria-label="模型连接错误" className="notice error">
          {error}
        </div>
      )}
      <p role="status" aria-label="模型连接状态">
        {status}
      </p>
      <form onSubmit={save} className="narrow">
        <h3>{editing ? "编辑连接" : "添加连接"}</h3>
        <label htmlFor="model-label">连接名称</label>
        <input
          id="model-label"
          required
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <label htmlFor="model-protocol">API 协议</label>
        <select
          id="model-protocol"
          value={form.protocol}
          onChange={(e) =>
            setForm({
              ...form,
              protocol: e.target.value,
              base_url:
                e.target.value === "anthropic-messages"
                  ? "https://api.anthropic.com"
                  : "https://api.openai.com/v1",
            })
          }
        >
          <option value="openai-completions">
            OpenAI Chat Completions 兼容
          </option>
          <option value="openai-responses">OpenAI Responses 兼容</option>
          <option value="anthropic-messages">Anthropic Messages 兼容</option>
        </select>
        <label htmlFor="model-base">Base URL</label>
        <input
          id="model-base"
          type="url"
          required
          value={form.base_url}
          onChange={(e) => setForm({ ...form, base_url: e.target.value })}
        />
        <label htmlFor="model-name">模型 ID</label>
        <input
          id="model-name"
          required
          value={form.model}
          onChange={(e) => setForm({ ...form, model: e.target.value })}
          placeholder="填写服务商实际提供的模型标识"
        />
        <label htmlFor="model-key">API Key（编辑留空保留原密钥）</label>
        <input
          id="model-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        {editing && (
          <label className="row">
            <input
              type="checkbox"
              checked={clearKey}
              onChange={(e) => setClearKey(e.target.checked)}
            />
            清除已保存的密钥
          </label>
        )}
        <label htmlFor="model-output">单轮最大输出 tokens</label>
        <input
          id="model-output"
          type="number"
          min={128}
          max={32768}
          value={form.max_tokens}
          onChange={(e) =>
            setForm({ ...form, max_tokens: Number(e.target.value) })
          }
        />
        <label htmlFor="model-context">模型上下文窗口 tokens</label>
        <input
          id="model-context"
          type="number"
          min={2048}
          max={2000000}
          value={form.context_window}
          onChange={(e) =>
            setForm({ ...form, context_window: Number(e.target.value) })
          }
        />
        <label className="row">
          <input
            type="checkbox"
            checked={form.is_default}
            onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
          />
          设为默认模型连接
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) =>
              setForm({
                ...form,
                enabled: e.target.checked,
                is_default: e.target.checked ? form.is_default : false,
              })
            }
          />
          启用此连接
        </label>
        <div className="actions">
          <button disabled={busy}>保存模型连接</button>
          {editing && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setEditing(null);
                setForm(empty);
                setKey("");
                setClearKey(false);
              }}
            >
              取消编辑
            </button>
          )}
        </div>
      </form>
      <label className="row">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        我允许向所选连接发送一条测试消息，可能产生服务商费用
      </label>
      {rows.length === 0 && <p>尚无模型连接。添加默认连接后，即可独立训练。</p>}
      {rows.map((row) => (
        <article className="card" key={row.id} data-testid="model-connection">
          <h3>
            {row.name} {row.is_default && "· 默认"} {!row.enabled && "· 已停用"}
          </h3>
          <p>
            {row.protocol} · {row.model}
          </p>
          <p>{row.base_url}</p>
          <p>
            凭据：{row.has_api_key ? "已保存（不回显）" : "未设置"} · 配置 v
            {row.version}
          </p>
          <div className="actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setEditing(row);
                setForm({
                  name: row.name,
                  protocol: row.protocol,
                  base_url: row.base_url,
                  model: row.model,
                  max_tokens: row.max_tokens,
                  context_window: row.context_window,
                  is_default: row.is_default,
                  enabled: row.enabled,
                });
                setKey("");
                setClearKey(false);
              }}
            >
              编辑此连接
            </button>
            <button
              disabled={busy || !consent || !row.enabled}
              onClick={() => test(row)}
            >
              测试此连接
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
