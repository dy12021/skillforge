import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@skillforge/core/config";
import { GenerationProvider } from "../components/generation-context";
import "./globals.css";
// Read the server's runtime default instead of freezing it into prerendered forms.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "SkillForge · 表达训练工作台",
  description: "内置 Pi Agent 的独立表达训练系统",
};
const links = [
  ["/", "工作台"],
  ["/projects", "训练项目"],
  ["/topics", "主题任务"],
  ["/corpus", "人类语料"],
  ["/patterns", "语言模式"],
  ["/preferences", "偏好规则"],
  ["/skills", "成品 Skills"],
  ["/evaluations", "盲测评估"],
  ["/settings", "设置与隐私"],
];
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <GenerationProvider value={env.GENERATION_DEFAULT}>
          <div className="app-shell">
            <aside className="sidebar">
              <Link className="brand" href="/">
                S
                <span>
                  SkillForge<small>人类反馈 · Agent Skills</small>
                </span>
              </Link>
              <nav aria-label="主导航">
                {links.map(([url, label], i) => (
                  <Link key={url} href={url}>
                    <span className="nav-index">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {label}
                  </Link>
                ))}
              </nav>
              <div className="sidebar-foot">
                本地工作空间
                <br />
                <span>内置 Pi 执行，偏好由你确认。</span>
              </div>
            </aside>
            <div className="main-shell">
              <header className="topbar">
                <span>SKILLFORGE / TRAINING WORKBENCH</span>
                <span className="badge">Pi Agent · 独立系统</span>
              </header>
              <main id="main-content">{children}</main>
            </div>
          </div>
        </GenerationProvider>
      </body>
    </html>
  );
}
