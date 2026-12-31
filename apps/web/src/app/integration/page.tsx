import "./integration.css";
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
  [
    "模型规格引擎",
    "@takeflow/models · 独立安装包",
    "/sdk/takeflow-models.tgz",
    PackageOpen,
  ],
  [
    "模型能力接入",
    "条件联动、来源与校验",
    "/sdk/docs/integration/video-specs.md",
    BookOpen,
  ],
  [
    "私有素材与存储",
    "读取、上传与权限",
    "/sdk/docs/integration/storage.md",
    Boxes,
  ],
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
    <main className="tf-dev tf-scroll">
      <header className="dev-head">
        <div className="dev-width">
          <Link href="/" className="dev-brand">
            <span className="tf-mark" />
            TakeFlow
          </Link>
          <span className="dev-title">开发者接入</span>
          <nav aria-label="开发者导航">
            <a href="#connect">快速接入</a>
            <a href="#resources">开发资源</a>
          </nav>
          <Link className="dev-back" href="/">
            <ArrowLeft size={15} />
            返回工作站
          </Link>
        </div>
      </header>
      <QuickConnect />
      <section id="resources" className="dev-width dev-resources">
        <div className="dev-section-heading">
          <h2>开发资源</h2>
          <a href="/sdk/manifest.json" target="_blank" rel="noreferrer">
            版本与 SHA-256 校验清单 <ArrowUpRight size={15} />
          </a>
        </div>
        <div className="dev-grid">
          {links.map(([label, sub, href, Icon]) => (
            <a key={href} href={href} target="_blank" rel="noopener noreferrer">
              <Icon size={21} />
              <div>
                <strong>{label}</strong>
                <p>{sub}</p>
              </div>
              <ArrowUpRight size={16} />
            </a>
          ))}
        </div>
      </section>
      <footer className="dev-width">
        <span className="tf-mark" />
        TakeFlow SDK <a href="/sdk/LICENSE">MIT 许可证</a>
        <a href="/sdk/THIRD-PARTY.txt">第三方声明</a>
      </footer>
    </main>
  );
}
