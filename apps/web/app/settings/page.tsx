"use client";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import ModelConnections from "../../components/model-connections";
export default function Settings() {
  const [erasures, setErasures] = useState<unknown[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    api<unknown[]>("privacy/erasures")
      .then(setErasures)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <div className="eyebrow">MODELS & PRIVACY</div>
      <h1>模型连接与隐私</h1>
      <p>
        SkillForge 独立执行训练、修订、规则提炼和盲测。配置默认模型后，由内置 Pi
        Agent 自动处理队列；人类评价和规则确认仍由你完成。
      </p>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      <ModelConnections />
      <section className="panel">
        <h2>本地单用户与隐私</h2>
        <p>
          应用仅支持本机单用户访问。训练内容会发送到你配置的模型服务；私人语料每次提取仍需明确授权。API
          Key 不包含在导出中；主密钥保存在 .local/model-secret.key，或由
          SKILLFORGE_MASTER_KEY
          环境变量提供。迁移设备时需单独妥善备份主密钥或重新输入模型凭据。
        </p>
        <a href="/api/export" download="skillforge-backup.json">
          下载本机工作空间 JSON 备份
        </a>
        <p>
          备份含私人材料，请妥善保管。删除语料可在详情页明确确认；独立 Skill
          和历史评测快照不能自动撤回。
        </p>
      </section>
      <section className="panel">
        <h2>隐私清除凭证</h2>
        <p>
          会话和模式页提供显式原始数据清除；凭证只保存数量、目标 ID 和 hash。
        </p>
        <details>
          <summary>查看清除记录（{erasures.length}）</summary>
          <pre className="mono">{JSON.stringify(erasures, null, 2)}</pre>
        </details>
      </section>
    </>
  );
}
