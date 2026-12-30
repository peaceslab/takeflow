"use client";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import {
  ArrowUpRight,
  Box,
  Check,
  Clipboard,
  CodeXml,
  Download,
  Layers,
  MousePointer2,
  Sparkles,
  Workflow,
} from "lucide-react";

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
        className={
          primary
            ? "inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-medium text-white transition hover:bg-blue-500"
            : "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"
        }
      >
        {status === "copied" ? <Check size={16} /> : <Clipboard size={16} />}
        {status === "copied" ? "已复制" : primary ? "复制 AI 接入指令" : "复制"}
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
            <button className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2">
              关闭
            </button>
          </form>
        </dialog>
      )}
    </>
  );
}
function Diagram() {
  return (
    <div
      aria-hidden
      className="pointer-events-none relative hidden h-52 w-80 shrink-0 lg:block"
    >
      <svg
        viewBox="0 0 320 208"
        fill="none"
        className="absolute inset-0 h-full w-full"
        stroke="#659afa"
        strokeWidth="1.6"
      >
        <path d="M64 46 C142 46 77 104 150 104 M64 163 C142 163 77 104 150 104 M191 104 H272" />
        <circle cx="108" cy="70" r="3" fill="#a8cbff" />
        <circle cx="229" cy="104" r="3" fill="#a8cbff" />
      </svg>
      {(
        [
          [Layers, "模型", 10, 19],
          [Box, "资产", 10, 136],
          [Workflow, "画布", 249, 77],
        ] as const
      ).map(([Icon, title, left, top]) => {
        const Glyph = Icon;
        return (
          <div
            key={String(title)}
            style={{ left: Number(left), top: Number(top) }}
            className="absolute flex size-14 flex-col items-center justify-center gap-1 rounded-xl border border-blue-300/25 bg-[#172541] text-[10px] text-blue-200"
          >
            <Glyph size={19} />
            {String(title)}
          </div>
        );
      })}
      <div className="absolute top-[66px] left-[125px] grid size-[76px] place-items-center rounded-2xl border border-blue-400/70 bg-[#122754] shadow-[0_0_42px_#2469ff55]">
        <span className="tf-mark size-12" />
      </div>
      <MousePointer2
        size={25}
        className="absolute top-[128px] left-[187px] fill-blue-500 text-blue-200"
      />
    </div>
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
      <section className="relative flex items-center justify-between gap-6 overflow-hidden rounded-2xl border border-blue-400/25 bg-[linear-gradient(110deg,#111827,#101c38)] p-6 md:px-9 md:py-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-35 [background-image:radial-gradient(#608ad3_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(to_right,transparent,black)]"
        />
        <div className="relative">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-blue-300">
            <Sparkles size={16} /> TAKEFLOW SDK{" "}
            <span className="rounded border border-blue-300/25 px-1.5 py-0.5 text-[10px]">
              ALPHA
            </span>
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight md:text-3xl">
            让 AI 帮你接入 TakeFlow
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">
            选择下方接入方式，把指令交给 Codex、Claude Code 或
            Cursor。让助手复用你的渠道、模型、资产库和品牌设计。
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {["复用现有平台", "本地快速体验"].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={platform === (i === 0)}
                onClick={() => setPlatform(i === 0)}
                className="cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-sm text-slate-300 aria-pressed:border-blue-400 aria-pressed:bg-blue-400/15 aria-pressed:text-blue-100"
              >
                {label}
              </button>
            ))}
            {index < 2 && (
              <select
                aria-label="包管理器"
                value={manager}
                onChange={(e) => setManager(e.target.value)}
                className="rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm"
              >
                {["pnpm", "npm", "yarn", "bun"].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            )}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <Copy
              key={[index, platform, manager].join("-")}
              value={prompt}
              primary
            />
            <button
              type="button"
              aria-expanded={showPrompt}
              className="cursor-pointer text-sm text-blue-200"
              onClick={() => setShowPrompt(!showPrompt)}
            >
              {showPrompt ? "收起指令" : "预览指令"}
            </button>
            <a
              className="inline-flex items-center gap-2 text-sm text-blue-200 hover:text-white"
              href="/sdk/llms-full.txt"
              download
            >
              <Download size={16} />
              下载离线资料
            </a>
          </div>
          {showPrompt && (
            <div className="mt-4 rounded-lg bg-black/30 p-4">
              <p className="whitespace-pre-wrap break-all text-sm leading-6 text-slate-200">
                {prompt()}
              </p>
              <a
                href={
                  "data:text/plain;charset=utf-8," +
                  encodeURIComponent(prompt())
                }
                download="takeflow-task.md"
                className="mt-3 inline-block text-sm text-blue-300"
              >
                下载当前任务文件
              </a>
            </div>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-400">
            当前指令适用于 {mode.label}
            。云端助手无法访问本机时，请附上离线资料及所需文件。
          </p>
        </div>
        <Diagram />
      </section>
      <section className="mt-10">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">选择接入方式</h2>
          <a
            href={guide}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-blue-300 hover:text-blue-200"
          >
            {mode.label} 指南 <ArrowUpRight size={15} />
          </a>
        </div>
        <div
          className="mt-4 flex flex-wrap gap-1 border-b border-white/10"
          role="group"
          aria-label="接入方式"
        >
          {modes.map((m, i) => (
            <button
              key={m.label}
              type="button"
              aria-pressed={index === i}
              onClick={() => set(i)}
              className="cursor-pointer border-b-2 border-transparent px-2 py-3 text-sm text-zinc-400 hover:text-white aria-pressed:border-blue-500 aria-pressed:text-blue-300 sm:px-4"
            >
              {m.label}
            </button>
          ))}
        </div>
        <div
          key={mode.label}
          className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        >
          <div className="min-w-0">
            <p className="text-sm leading-6 text-zinc-300">{mode.hint}</p>
            {index < 2 ? (
              <>
                <p className="mt-3 text-sm leading-6 text-zinc-400">
                  预览包尚未发布到 npm。
                  <a
                    className="text-blue-300 hover:underline"
                    href="/sdk/takeflow-react.tgz"
                    download
                  >
                    下载 SDK 安装包
                  </a>
                  ，放到项目根目录后执行
                </p>
                <div className="mt-3 flex items-center justify-between gap-1 rounded-lg border border-white/10 bg-white/4 px-2 py-2">
                  <code className="break-all pl-1 text-xs text-zinc-100 sm:text-sm">
                    {install}
                  </code>
                  <Copy value={() => install} />
                </div>
              </>
            ) : index === 2 ? (
              <a
                className="mt-4 inline-flex items-center gap-2 text-sm text-blue-300"
                href="/sdk/elements.js"
                download
              >
                <Download size={16} />
                下载 elements.js
              </a>
            ) : (
              <a
                className="mt-4 inline-flex items-center gap-2 text-sm text-blue-300"
                target="_blank"
                href="/embed"
                rel="noreferrer"
              >
                预览嵌入页 <ArrowUpRight size={16} />
              </a>
            )}
          </div>
          <div className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-[#111318]">
            <div className="flex items-center gap-2 border-b border-white/8 bg-white/3 px-4 py-2 text-xs text-zinc-400">
              <CodeXml size={16} />
              <span className="mr-auto">{mode.file}</span>
              <Copy value={() => code} />
            </div>
            <pre className="tf-scroll max-h-60 overflow-auto p-4 font-mono text-[13px] leading-6 text-blue-100">
              <code>{code}</code>
            </pre>
          </div>
        </div>
      </section>
      <section className="mt-8 border-t border-white/10 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className="cursor-pointer rounded-lg bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/15"
            aria-expanded={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? "关闭画布体验" : "试用嵌入式画布"}
          </button>
          <a
            className="text-sm text-blue-300"
            href="/sdk/demo.html"
            target="_blank"
            rel="noreferrer"
          >
            独立 Web Component 示例 ↗
          </a>
          <a href="/sdk/manifest.json" className="text-sm text-blue-300">
            版本与 SHA-256 校验清单 ↗
          </a>
        </div>
        {preview && (
          <iframe
            title="嵌入式画布体验"
            src="/embed"
            className="mt-4 h-[65vh] min-h-96 w-full rounded-xl border border-white/10"
          />
        )}
      </section>
    </>
  );
}
