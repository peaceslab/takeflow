"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Clapperboard, Layers, Plus, Settings2, AudioLines } from "lucide-react";
import { useWorkspace } from "@/lib/workspace-context";

const examples = [
  {
    title: "咖啡广告", icon: Clapperboard, hint: "三镜分镜 · 图生视频",
    scenes: [
      ["清晨豆香", "逆光穿过木窗，几颗咖啡豆滚上浅色桌面，微距，暖棕色。", "低机位跟随一颗豆子，停在画面右侧。"],
      ["手冲特写", "同一张木桌，细水柱落入滤杯，咖啡粉缓缓膨胀，热气可见。", "从水柱向下摇到滤杯，保持焦点。"],
      ["杯边日光", "白瓷杯靠窗，桌面有一束细长日光，上方留出文案空间。", "镜头慢慢拉远，蒸汽微动，最后定格。"],
    ],
  },
  {
    title: "品牌视觉", icon: Layers, hint: "标志参考 · 双方案",
    scenes: [
      ["深色发布页", "保留参考标志轮廓，置于深灰色磨砂玻璃上，边缘冷光。", "从左到右扫过一束柔光，标志保持静止。"],
      ["浅色文具", "保留标志比例，在象牙白名片上压印，俯视，自然阴影。", "镜头沿纸面轻微横移，表现压纹。"],
    ],
  },
  {
    title: "旅行旁白", icon: AudioLines, hint: "脚本 · 两段配音",
    scenes: [
      ["车站", "早上六点，人群还没醒。第一班列车已经载着我，驶出了雾里的小镇。", ""],
      ["海岸", "窗外的山渐渐退去。拐过最后一道弯，我看见了海。", ""],
    ],
  },
];

async function openExample(index: number) {
  const { browserFlowStore } = await import("@canvas/lib/idb/browser-flow-store");
  const sample = examples[index];
  const nodes: Record<string, unknown>[] = [];
  const edges: Record<string, unknown>[] = [];
  sample.scenes.forEach(([name, text, motion], i) => {
    const y = i * 365;
    const add = (type: string, x: number, data: Record<string, string>) => {
      const id = crypto.randomUUID();
      nodes.push({ id, type, position: { x, y }, data });
      return id;
    };
    const link = (source: string, target: string) => edges.push({ id: crypto.randomUUID(), source, target });
    const script = add("textNode", 0, { name: "0" + (i + 1) + "  " + name, result: text });
    if (!motion) {
      link(script, add("audioNode", 420, { name: "旁白 · " + name }));
    } else if (index === 1) {
      const ref = add("imageNode", 425, { name: "标志参考", result: "/api/brand/reference" });
      const target = add("imageNode", 1040, { name: "应用方案 · " + name });
      link(script, target);
      link(ref, target);
    } else {
      const image = add("imageNode", 425, { name: "关键帧 · " + name });
      link(script, image);
      link(image, add("videoNode", 1040, { name: "运镜 · " + name, prompt: motion }));
    }
  });
  const width = index === 2 ? 910 : 1520;
  const height = sample.scenes.length * 365 - 95;
  const zoom = Math.max(0.15, Math.min(1, (innerWidth - 80) / width, (innerHeight - 220) / height));
  const viewport = { x: (innerWidth - width * zoom) / 2, y: (innerHeight - height * zoom) / 2 + 20, zoom };
  const project = await browserFlowStore.createProject({ name: sample.title, example: { nodes, edges, viewport } });
  return "/canvas/" + project.id;
}

export function QuickStart() {
  const { setView } = useWorkspace();
  const router = useRouter();
  const [pending, setPending] = useState(-1);
  const [error, setError] = useState("");
  return (
    <section className="mx-auto mt-8 w-full max-w-4xl pb-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
        <h2 className="font-medium text-zinc-200">从示例开始 <span className="ml-1 text-xs text-zinc-500">无需密钥</span></h2>
        <div className="flex items-center gap-4 text-xs text-zinc-300">
          <Link className="flex items-center gap-1 hover:text-white" href="/canvas/new"><Plus size={15}/>新建空白画布</Link>
          <button className="flex items-center gap-1 hover:text-white" onClick={() => setView("settings")}><Settings2 size={15}/>连接模型</button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {examples.map(({ title, hint, icon: Icon }, i) => (
          <button key={title} disabled={pending >= 0} onClick={async () => {
            setPending(i);
            try { router.push(await openExample(i)); }
            catch { setError("未能创建示例，请检查浏览器存储空间和权限"); setPending(-1); }
          }} className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-zinc-900/80 p-4 text-left transition hover:border-blue-200/40 hover:bg-zinc-800">
            <Icon className="text-blue-200" size={21} />
            <span className="flex-1 text-sm">{pending === i ? "创建中…" : title}<span className="mt-1 block text-xs text-zinc-400">{hint}</span></span>
            <ArrowUpRight className="text-zinc-500 group-hover:text-blue-200" size={16} />
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
