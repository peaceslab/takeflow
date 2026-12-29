"use client";

import { BRAND_ICONS, type BrandId } from "./brand-logo";

/**
 * 渠道品牌图形。有公开单形标志的用 Simple Icons 路径（经 Iconify 校验），
 * 没有收录的（Token75、漫剧猫、fal 等）用双字徽标兜底。图形一律走 currentColor，
 * 由外层渠道格子控制点亮颜色。
 */
const BRAND_PATHS: Record<string, string> = {
  // Simple Icons: openrouter
  openrouter:
    "M16.778 1.844v1.919q-.569-.026-1.138-.032q-.708-.008-1.415.037c-1.93.126-4.023.728-6.149 2.237c-2.911 2.066-2.731 1.95-4.14 2.75c-.396.223-1.342.574-2.185.798c-.841.225-1.753.333-1.751.333v4.229s.768.108 1.61.333c.842.224 1.789.575 2.185.799c1.41.798 1.228.683 4.14 2.75c2.126 1.509 4.22 2.11 6.148 2.236c.88.058 1.716.041 2.555.005v1.918l7.222-4.168l-7.222-4.17v2.176c-.86.038-1.611.065-2.278.021c-1.364-.09-2.417-.357-3.979-1.465c-2.244-1.593-2.866-2.027-3.68-2.508c.889-.518 1.449-.906 3.822-2.59c1.56-1.109 2.614-1.377 3.978-1.466c.667-.044 1.418-.017 2.278.02v2.176L24 6.014Z",
  // Simple Icons: replicate
  replicate: "M24 10.262v2.712h-9.518V24h-3.034V10.262zm0-5.131v2.717H8.755V24H5.722V5.131zM24 0v2.717H3.034V24H0V0z",
  // Simple Icons: alibabacloud（阿里云百炼）
  dashscope:
    "M3.996 4.517h5.291L8.01 6.324L4.153 7.506a1.67 1.67 0 0 0-1.165 1.601v5.786a1.67 1.67 0 0 0 1.165 1.6l3.857 1.183l1.277 1.807H3.996A3.996 3.996 0 0 1 0 15.487V8.513a3.996 3.996 0 0 1 3.996-3.996m16.008 0h-5.291l1.277 1.807l3.857 1.182c.715.227 1.17.889 1.165 1.601v5.786a1.67 1.67 0 0 1-1.165 1.6l-3.857 1.183l-1.277 1.807h5.291A3.996 3.996 0 0 0 24 15.487V8.513a3.996 3.996 0 0 0-3.996-3.996m-4.007 8.345H8.002v-1.804h7.995Z",
  // Simple Icons: bytedance（火山方舟所属字节跳动）
  ark: "M19.877 1.469L24 2.532v18.942l-4.123 1.056zM6.53 10.897l4.115 1.064v8.978L6.53 22.003zM0 2.572l4.115 1.064v16.736L0 21.428zm17.455 5.62V19.3l-4.122-1.065V9.257z",
  // Simple Icons: kuaishou（可灵所属快手）
  kling:
    "M18.315 12.264c2.33 0 4.218 1.88 4.218 4.2V19.8c0 2.32-1.888 4.2-4.218 4.2h-6.202a4.22 4.22 0 0 1-4.023-2.938l-3.676 1.833a2.04 2.04 0 0 1-2.731-.903a2 2 0 0 1-.216-.907v-5.94a2.03 2.03 0 0 1 2.035-2.024a2.04 2.04 0 0 1 .919.218l3.673 1.85a4.22 4.22 0 0 1 4.02-2.925zm-.062 2.162h-6.078c-1.153 0-2.09.921-2.108 2.065v3.247c0 1.148.925 2.081 2.073 2.1h6.113c1.153 0 2.09-.922 2.109-2.065v-3.247a2.104 2.104 0 0 0-2.074-2.1zM4.18 15.72a.554.554 0 0 0-.555.542v3.734a.556.556 0 0 0 .798.496l.01-.004l3.463-1.756V17.51l-3.467-1.73a.56.56 0 0 0-.249-.06M9.28 0a5.67 5.67 0 0 1 4.98 2.965a4.92 4.92 0 0 1 3.36-1.317c2.714 0 4.913 2.177 4.913 4.863s-2.2 4.863-4.912 4.863a4.92 4.92 0 0 1-3.996-2.034a5.65 5.65 0 0 1-4.345 2.034c-3.131 0-5.67-2.546-5.67-5.687S6.149 0 9.28 0m8.34 3.926c-1.441 0-2.61 1.157-2.61 2.585s1.169 2.585 2.61 2.585c1.443 0 2.612-1.157 2.612-2.585s-1.169-2.585-2.611-2.585zM9.28 2.287a3.395 3.395 0 0 0-3.39 3.4c0 1.877 1.518 3.4 3.39 3.4a3.395 3.395 0 0 0 3.39-3.4c0-1.878-1.518-3.4-3.39-3.4",
};

/** 走 brand-logo 里已有的规范路径（Gemini 用 Google 星标、Ollama 用官方图形）。 */
const BRAND_REFS: Record<string, { brand: BrandId }> = {
  gemini: { brand: "google" },
  ollama: { brand: "ollama" },
};

function monogram(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const ascii = trimmed.replace(/[^A-Za-z0-9]/g, "");
  if (ascii.length >= 2) return ascii.slice(0, 2).toUpperCase();
  if (ascii.length === 1) return ascii.toUpperCase();
  return trimmed.slice(0, 2);
}

export function ChannelMark({
  channelId,
  name,
  className,
}: {
  channelId: string;
  name: string;
  className?: string;
}) {
  const ref = BRAND_REFS[channelId];
  const def = ref ? BRAND_ICONS[ref.brand] : null;
  const path = def?.path || BRAND_PATHS[channelId];
  if (path) {
    return (
      <svg
        viewBox={def?.viewBox ?? "0 0 24 24"}
        className={className}
        fill="currentColor"
        aria-hidden
      >
        <path d={path} />
      </svg>
    );
  }
  return <span className={`text-[11px] font-semibold leading-none tracking-tight ${className ?? ""}`}>{monogram(name)}</span>;
}
