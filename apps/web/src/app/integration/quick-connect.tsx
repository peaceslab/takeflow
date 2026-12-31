"use client";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import {
  ArrowUpRight,
  Monitor,
  Eye,
  ChevronDown,
  Terminal,
  Play,
  X,
  Check,
  Clipboard,
  CodeXml,
  Download,
  Layers,
  Sparkles,
} from "lucide-react";

import { FlowGraphic, FrameworkIcon } from "./flow-graphic";
const modes = [
  {
    label: "React",
    guide: "react",
    hint: "React 19 项目直接挂载组件。默认使用浏览器本地存储，生成能力按需接入。",
    file: "App.tsx",
    code: `import { TakeFlow } from "@takeflow/react";

export default function App() {
  return <TakeFlow />;
}`,
  },
  {
    label: "Next.js",
    guide: "nextjs",
    hint: "App Router 中使用客户端组件。项目详情和返回操作可以交给宿主路由。",
    file: "app/boards/page.tsx",
    code: `"use client";
import { TakeFlow } from "@takeflow/react";

export default function Boards() {
  return <main style={{ height: "100dvh" }}><TakeFlow /></main>;
}`,
  },
  {
    label: "Web Component",
    guide: "web-component",
    hint: "适合 Vue、Angular 或原生 HTML。下载独立脚本到宿主静态目录，文件名保留为 elements.js。",
    file: "index.html",
    code: `<script src="/elements.js"></script>
<div id="boards" style="height:640px"></div>
<script>
  function show(id) {
    const el = document.createElement(id ? "takeflow-editor" : "takeflow-library");
    if (id) el.setAttribute("project-id", id);
    el.addEventListener("open", e => show(e.detail));
    el.addEventListener("back", () => show());
    document.getElementById("boards").replaceChildren(el);
  }
  show();
</script>`,
  },
  {
    label: "iframe",
    guide: "iframe",
    hint: "适合独立页面嵌入。运行时需保持 TakeFlow 在线。跨域控制前请配置可信来源。",
    file: "index.html",
    code: '<iframe src="/embed" title="TakeFlow" width="100%" height="640"></iframe>',
  },
] as const;
function Copy({
  value,
  primary = false,
}: {
  value: () => string;
  primary?: boolean;
}) {
  const [status, set] = useState<"idle" | "copied" | "manual">("idle");
  const timer = useRef<number | undefined>(undefined);
  const [manual, show] = useState("");
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    const text = value();
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      set("copied");
      timer.current = window.setTimeout(() => set("idle"), 2200);
    } catch {
      show(text);
      set("manual");
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={copy}
        aria-live="polite"
        className={primary ? "dev-btn dev-primary" : "dev-copy"}
        data-done={status === "copied"}
      >
        {status === "copied" ? (
          <Check size={16} />
        ) : primary ? (
          <Sparkles size={17} />
        ) : (
          <Clipboard size={14} />
        )}
        {status === "copied" ? (primary ? "指令已复制" : "已复制") : primary ? "复制 AI 接入指令" : "复制"}
      </button>
      {status === "manual" && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onClose={() => set("idle")}
          className="m-auto w-[min(90vw,560px)] rounded-xl border border-white/15 bg-zinc-900 p-5 text-white backdrop:bg-black/70"
        >
          <p>浏览器未允许剪贴板访问，请手动复制</p>
          <textarea
            className="my-4 h-52 w-full bg-black/30 p-3 text-sm"
            value={manual}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <form method="dialog">
            <button className="dev-btn dev-primary">关闭</button>
          </form>
        </dialog>
      )}
    </>
  );
}
const subscribe = () => () => {};
export function QuickConnect() {
  const [index, set] = useState(0);
  const [platform, setPlatform] = useState(true);
  const [manager, setManager] = useState("pnpm");
  const [preview, setPreview] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const origin = useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => "",
  );
  const mode = modes[index],
    guide = "/sdk/docs/integration/" + mode.guide + ".md";
  const code =
    mode.guide === "iframe"
      ? mode.code.replace("/embed", origin + "/embed")
      : mode.code;
  const install =
    manager +
    (manager === "npm" ? " install" : " add") +
    " ./takeflow-react.tgz";
  const prompt = () => {
    const base = origin;
    return [
      platform
        ? "请将 TakeFlow 无限画布接入我的项目，复用现有渠道、模型、资产库和品牌设计，保持独立升级。"
        : "请在独立路由接入 TakeFlow，先用浏览器本地存储和模拟数据完成体验，保留后续接入业务服务的入口。",
      "版本与校验清单 " +
        base +
        "/sdk/manifest.json。下载后核对 SHA-256，版本不匹配时停止安装。",
      ...(platform
        ? [
            "宿主协议 " + base + "/sdk/docs/openapi/takeflow-host.yaml",
            mode.guide === "iframe"
              ? "按 iframe 指南校验双方来源、握手和授权，业务逻辑留在受信任的宿主服务。"
              : mode.guide === "web-component"
                ? "按 Web Component 指南设置属性、事件与适配器，检查重复挂载和销毁。"
                : "使用 strictHost 与已鉴权的 projects、models、generation、assets 适配器。按用户和工作区隔离，缺少接口时明确列出，不静默回退本地。",
          ]
        : []),
      "接入方式为 " +
        mode.label +
        "。先检查现有项目的框架版本、路由、登录态、工作区与权限，再直接实现并运行测试。",
      "AI 指南 " + base + "/sdk/docs/integration/AI-INTEGRATION.md",
      "接入示例 " + base + guide,
      "完整资料 " + base + "/sdk/llms-full.txt",
      mode.guide === "iframe"
        ? "嵌入 " + base + "/embed，跨域控制需显式配置可信来源并完成握手。"
        : mode.guide === "web-component"
          ? "使用独立脚本 " + base + "/sdk/elements.js 并保留第三方声明。"
          : "当前为未发布预览版。从 " +
            base +
            "/sdk/takeflow-react.tgz 下载到项目，再运行 " +
            install +
            "。要求 React 和 React DOM 19。",
      "若无法访问本机地址，请使用我提供的 llms-full.txt 和对应文件。仅使用公开接口，不复制内部源码。不要暴露密钥，不要调用真实付费模型。验证项目保存重开、返回导航和任务刷新恢复。交付改动文件、测试结果、未接通能力与升级回滚步骤。",
    ].join("\n");
  };
  return (
    <>
      <section className="dev-hero">
        <div className="dev-width">
          <div className="dev-intro">
            <div className="dev-tag">
              <i />
              TAKEFLOW SDK <span>ALPHA</span>
            </div>
            <h1>
              让 AI 帮你接入 <em>TakeFlow</em>
            </h1>
            <p aria-live="polite">
              把 <span className="dev-mode" key={index}>{mode.label}</span> 接入指令交给 Codex、Claude Code 或 Cursor，
              <br className="dev-break" />
              {platform ? "将 AI 无限画布嵌入你的项目，复用现有模型、资产与品牌设计。" : "在独立页面试用画布，用本地存储和模拟数据验证接入效果。"}
            </p>
            <div
              className="dev-options"
              role="group"
              aria-label="接入场景"
              data-local={!platform}
            >
              {["复用现有平台", "本地快速体验"].map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={platform === (i === 0)}
                  onClick={() => setPlatform(i === 0)}
                >
                  {i === 0 ? <Layers size={15} /> : <Monitor size={15} />}
                  {label}
                </button>
              ))}
            </div>
            <div className="dev-actions">
              <Copy
                key={[index, platform, manager].join("-")}
                primary
                value={prompt}
              />
              <button
                className="dev-btn"
                type="button"
                aria-expanded={showPrompt}
                aria-controls="task"
                onClick={() => setShowPrompt(!showPrompt)}
              >
                <Eye size={16} />
                {showPrompt ? "收起指令" : "预览指令"}
              </button>
              <a className="dev-link" href="/sdk/llms-full.txt" download>
                <Download size={15} />
                下载离线资料
              </a>
            </div>
          </div>
          <FlowGraphic
            labels={modes.map((m) => m.label)}
            index={index}
            select={set}
          />
        </div>
      </section>
      {showPrompt && (
        <section id="task" className="dev-width dev-task">
          <div>
            <strong>
              {mode.label} · {platform ? "复用现有平台" : "本地快速体验"}
            </strong>
            <a
              className="dev-link"
              href={
                "data:text/plain;charset=utf-8," + encodeURIComponent(prompt())
              }
              download="takeflow-task.md"
            >
              <Download size={15} />
              下载当前任务文件
            </a>
          </div>
          <p key={prompt()}>{prompt()}</p>
          <small>
            云端助手无法访问本机时，请附上离线资料和对应的安装文件。
          </small>
        </section>
      )}
      <section className="dev-width dev-connect" id="connect">
        <div className="dev-section-heading">
          <h2>快速接入</h2>
          <button
            type="button"
            className="dev-btn"
            aria-expanded={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <X size={16} /> : <Play size={14} />}
            {preview ? "关闭画布体验" : "试用嵌入式画布"}
          </button>
        </div>
        {preview && (
          <div className="dev-embed">
            <iframe title="嵌入式画布体验" src="/embed" />
          </div>
        )}
        <div className="dev-panel">
          <div className="dev-tabs">
            <div role="group" aria-label="接入方式">
              {modes.map((m, i) => (
                <button
                  type="button"
                  aria-pressed={i === index}
                  onClick={() => set(i)}
                  key={m.label}
                >
                  <FrameworkIcon index={i} />
                  {m.label}
                </button>
              ))}
            </div>
            <a
              href={guide}
              target="_blank"
              rel="noreferrer"
              className="dev-link"
            >
              {mode.label} 指南 <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="dev-setup" key={mode.label}>
            <div className="dev-steps">
              <div className="dev-step">
                <span>1</span>
                {index < 2 ? (
                  <a href="/sdk/takeflow-react.tgz" download>
                    下载 SDK 安装包
                    <Download size={15} />
                  </a>
                ) : index === 2 ? (
                  <a href="/sdk/elements.js" download>
                    下载 elements.js
                    <Download size={15} />
                  </a>
                ) : (
                  <a href="/embed" target="_blank" rel="noreferrer">
                    预览嵌入页
                    <ArrowUpRight size={15} />
                  </a>
                )}
                <p>
                  {index < 2
                    ? "Alpha 版暂未发布到 npm，请将安装包放到项目根目录。"
                    : mode.hint}
                </p>
              </div>
              <div className="dev-step">
                <span>2</span>
                <strong>
                  {index < 2
                    ? "安装依赖"
                    : index === 2
                      ? "挂载自定义元素"
                      : "嵌入画布"}
                </strong>
                {index < 2 ? (
                  <>
                    <div className="dev-select">
                      <select
                        aria-label="包管理器"
                        value={manager}
                        onChange={(e) => setManager(e.target.value)}
                      >
                        {["pnpm", "npm", "yarn", "bun"].map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                      <ChevronDown size={13} />
                    </div>
                    <div className="dev-shell">
                      <Terminal size={15} />
                      <code key={`code-${install}`}>{install}</code>
                      <Copy key={`copy-${install}`} value={() => install} />
                    </div>
                  </>
                ) : (
                  <p>
                    {index === 2
                      ? "将脚本放入静态资源目录，复制示例代码到页面。"
                      : "将示例中的地址替换为已部署的 TakeFlow 地址。"}
                  </p>
                )}
              </div>
              <a
                className="dev-link dev-demo"
                href="/sdk/demo.html"
                target="_blank"
                rel="noreferrer"
              >
                独立 Web Component 示例 <ArrowUpRight size={14} />
              </a>
            </div>
            <div className="dev-editor">
              <div>
                <CodeXml size={16} />
                {mode.file}
                <Copy value={() => code} />
              </div>
              <pre className="tf-scroll">
                <code>
                  {code.split("\n").map((line, i) => (
                    <span className="dev-line" key={i}>
                      {line
                        .split(
                          /("[^"]*"|\b(?:import|from|export|default|function|return|const|if|new|TakeFlow)\b)/g,
                        )
                        .map((s, j) =>
                          j % 2 ? (
                            <b key={j} data-str={s.startsWith('"')}>
                              {s}
                            </b>
                          ) : (
                            s
                          ),
                        )}
                      {"\n"}
                    </span>
                  ))}
                </code>
              </pre>
              {index < 2 && <p>{mode.hint}</p>}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
