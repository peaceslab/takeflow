import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Braces,
  Boxes,
  FileText,
  Network,
  PackageOpen,
} from "lucide-react";
import { QuickConnect } from "./quick-connect";
export const metadata = { title: "开发者接入 · TakeFlow" };
const links = [
  ["模型规格引擎","@takeflow/models · 独立安装包","/sdk/takeflow-models.tgz", PackageOpen],
  ["模型能力接入","条件联动、来源与校验","/sdk/docs/integration/video-specs.md",BookOpen],
  ["私有素材与存储", "读取、上传与权限", "/sdk/docs/integration/storage.md", Boxes],
  [
    "AI 集成指南",
    "AI-INTEGRATION.md",
    "/sdk/docs/integration/AI-INTEGRATION.md",
    BookOpen,
  ],
  [
    "宿主适配器",
    "渠道、资产与项目",
    "/sdk/docs/integration/host-adapters.md",
    Network,
  ],
  ["服务端协议", "OpenAPI 3.1", "/sdk/docs/openapi/takeflow-host.yaml", Braces],
  [
    "节点扩展",
    "TakeFlow Extensions",
    "/sdk/docs/integration/plugins.md",
    Boxes,
  ],
  ["AI 文档索引", "llms.txt", "/llms.txt", FileText],
  [
    "示例与已知限制",
    "Alpha 验收范围",
    "/sdk/docs/architecture-upgrade.md",
    PackageOpen,
  ],
] as const;
export default function IntegrationPage() {
  return (
    <main className="tf-scroll h-full overflow-y-auto bg-[#0b0c0f] text-zinc-100">
      <header className="border-b border-white/8 bg-[#101114]">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-5 md:px-10">
          <Link href="/" className="flex items-center gap-2">
            <span className="tf-mark size-7" />
            <strong className="text-lg italic">TakeFlow</strong>
          </Link>
          <span className="border-l border-zinc-700 pl-3 text-sm text-zinc-400">
            开发者接入
          </span>
          <Link
            className="ml-auto flex items-center gap-2 text-sm text-zinc-300 hover:text-white"
            href="/"
          >
            <ArrowLeft size={16} />
            返回工作站
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-5 py-10 md:px-10 md:py-12">
        <QuickConnect />
        <h2 className="mt-10 mb-4 text-xl font-semibold">开发资源</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {links.map(([label, sub, href, Icon]) => (
            <a
              key={href}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-4 rounded-xl border border-white/10 bg-white/3 p-4 transition hover:border-blue-400/50 hover:bg-blue-400/5"
            >
              <Icon size={21} className="text-blue-400" />
              <div>
                <strong className="text-sm font-medium">{label}</strong>
                <p className="mt-1 text-xs text-zinc-400">{sub}</p>
              </div>
              <ArrowUpRight
                size={16}
                className="ml-auto text-zinc-500 group-hover:text-blue-300"
              />
            </a>
          ))}
        </div>
        <footer className="mt-8 flex flex-wrap gap-4 text-xs text-zinc-400">
          <span>TakeFlow SDK · Alpha 候选版</span>
          <a className="hover:text-white" href="/sdk/LICENSE">
            MIT 许可证
          </a>
          <a className="hover:text-white" href="/sdk/THIRD-PARTY.txt">
            第三方声明
          </a>
        </footer>
      </div>
    </main>
  );
}
