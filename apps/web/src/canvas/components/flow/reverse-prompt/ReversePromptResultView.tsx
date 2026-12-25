"use client";

import { useTranslations } from "next-intl";

/**
 * 布局与样式对齐 Prompt Vision 源码：
 * d:/下载/prompt-vision-ai---提示词反推专家/src/App.tsx
 * （不含 Header 的 IMAGE/VIDEO/Maximize）
 */

import { useState } from "react";
import {
  Check,
  Clapperboard,
  Copy,
  Film,
  Info,
  Tag,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@canvas/lib/utils";
import type { ReversePromptResult } from "@canvas/types/reversePrompt";

async function copyText(
  text: string,
  notices: { empty: string; copied: string; failed: string },
  onDone?: () => void,
) {
  const value = text?.trim();
  if (!value) {
    toast.error(notices.empty);
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    onDone?.();
    toast.success(notices.copied);
  } catch {
    toast.error(notices.failed);
  }
}

function SwitchablePromptCard({
  title,
  cnContent,
  enContent,
}: {
  title: React.ReactNode;
  cnContent: string;
  enContent: string;
}) {
  const t = useTranslations("flow");
  const [isEn, setIsEn] = useState(false);
  const [copied, setCopied] = useState(false);
  const currentContent = isEn ? enContent : cnContent;

  return (
    <div className="flex min-h-[180px] flex-1 flex-col space-y-3 rounded-xl border border-neutral-800/50 bg-[#0a0a0a] p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[13px] font-bold tracking-wide text-neutral-200">
          {title}
        </div>
        <div className="nodrag flex shrink-0 rounded-full border border-neutral-800 bg-[#111] p-0.5">
          <button
            type="button"
            onClick={() => setIsEn(false)}
            className={cn(
              "rounded-full px-3 py-1 text-[10px] font-bold transition-colors",
              !isEn
                ? "bg-neutral-800 text-white"
                : "text-neutral-500 hover:text-neutral-300",
            )}
          >
            {t("reverseView.zh")}
          </button>
          <button
            type="button"
            onClick={() => setIsEn(true)}
            className={cn(
              "rounded-full px-3 py-1 text-[10px] font-bold transition-colors",
              isEn
                ? "bg-neutral-800 text-white"
                : "text-neutral-500 hover:text-neutral-300",
            )}
          >
            EN
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold tracking-widest text-neutral-600 uppercase">
            {isEn ? "English Prompt" : "Chinese Prompt"}
          </span>
          <button
            type="button"
            className="nodrag text-neutral-500 transition-colors hover:text-white"
            onClick={() =>
              void copyText(
                currentContent,
                {
                  empty: t("bubble.empty"),
                  copied: t("bubble.copied"),
                  failed: t("bubble.copyFailed"),
                },
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                },
              )
            }
            aria-label={t("reverseView.copy")}
          >
            {copied ? (
              <Check className="size-4" />
            ) : (
              <Copy className="size-4" />
            )}
          </button>
        </div>
        <div className="nodrag nowheel prevent-zoom min-h-[120px] max-h-[300px] flex-1 overflow-y-auto overscroll-y-contain whitespace-pre-wrap rounded-lg border border-neutral-800/60 bg-[#111] p-4 font-sans text-[12px] leading-relaxed text-neutral-400">
          {currentContent || "—"}
        </div>
      </div>
    </div>
  );
}

export function ReversePromptResultView({
  result,
  className,
}: {
  result: ReversePromptResult;
  className?: string;
}) {
  const t = useTranslations("flow");
  const [lensCopied, setLensCopied] = useState(false);
  const sourceImageUrl = result.sourceImageUrl;
  const palette = result.colors.slice(0, 12);

  const cnPrompt = [
    result.chinesePrompt || "",
    result.chineseNegativePrompt
      ? t("reverseView.negative", { text: result.chineseNegativePrompt })
      : "",
  ]
    .join("")
    .trim();

  const enPrompt = [
    result.englishPrompt || "",
    result.englishNegativePrompt
      ? `\n\nNegative Prompt:\n${result.englishNegativePrompt}`
      : "",
  ]
    .join("")
    .trim();

  return (
    <div
      className={cn(
        "nowheel prevent-zoom grid h-full min-h-0 grid-cols-1 gap-8 overflow-auto overscroll-y-contain bg-[#0a0a0a] p-1 lg:grid-cols-2",
        className,
      )}
    >
      {/* Left Column — 对齐 App.tsx */}
      <div className="flex h-full flex-col space-y-4">
        {/* Preview: 16/9 + object-contain */}
        <div className="relative aspect-[16/9] w-full shrink-0 overflow-hidden rounded-xl border border-neutral-800/60 bg-[#0a0a0a] shadow-2xl">
          {sourceImageUrl ? (
            <img
              src={sourceImageUrl}
              alt={t("reverseView.sourceAlt")}
              className="size-full object-contain"
              draggable={false}
            />
          ) : (
            <div className="flex size-full items-center justify-center text-xs text-neutral-600">
              {t("reverseView.noSource")}
            </div>
          )}
        </div>

        <div className="space-y-4 pt-1">
          {/* Colors: 连续色条，无间隙 */}
          {palette.length > 0 ? (
            <div className="flex h-8 w-full overflow-hidden rounded bg-[#111] shadow-sm">
              {palette.map((color, i) => (
                <div
                  key={`${color}-${i}`}
                  className="nodrag group relative h-full flex-1 cursor-pointer"
                  style={{ backgroundColor: color }}
                  title={color}
                  onClick={() =>
                    void copyText(color, {
                      empty: t("bubble.empty"),
                      copied: t("bubble.copied"),
                      failed: t("bubble.copyFailed"),
                    })
                  }
                >
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100">
                    <span className="font-mono text-[8px] font-bold text-white">
                      {color}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Tags：与专业参数同为「标题行 + 内容行」，左缘对齐 */}
          {result.tags.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-bold tracking-widest text-neutral-500">
                <Tag className="size-4 shrink-0" /> TAGS:
              </div>
              <div className="flex flex-wrap gap-2">
                {result.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-neutral-800 bg-[#1a1a1a] px-4 py-1 text-[11px] text-neutral-400"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {/* Parameters */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-2 text-[11px] font-bold tracking-widest text-neutral-300">
              <Clapperboard className="size-4 shrink-0 text-neutral-400" />{" "}
              {t("reverseView.parameters")}
            </div>
            <div className="space-y-2.5 pl-1 text-[12px]">
              {(
                [
                  [t("reverseView.camera"), result.cameraSpecs],
                  [t("reverseView.composition"), result.compositionAngle],
                  [t("reverseView.shot"), result.shotSize],
                  [t("reverseView.motion"), result.motion],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex gap-2">
                  <span className="shrink-0 text-neutral-500">{label} :</span>
                  <span className="break-words text-neutral-300">
                    {value || "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Movie Style */}
          {result.movieStyle ? (
            <div className="pt-2">
              <div className="mb-3 flex w-fit items-center gap-2 rounded-md border border-neutral-800 bg-[#111] px-3 py-1.5 text-[11px] font-bold tracking-widest text-neutral-500">
                <Film className="size-4 shrink-0" /> {t("reverseView.filmStyle")}
              </div>
              <p className="pl-1 text-[13px] leading-relaxed font-medium text-neutral-300 italic break-words">
                &quot; {result.movieStyle} &quot;
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {/* Right Column — 对齐 App.tsx */}
      <div className="flex h-full flex-col space-y-6">
        <div className="relative shrink-0 space-y-3 rounded-xl border border-neutral-800/50 bg-[#0a0a0a] p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-bold tracking-wide text-neutral-200">
              <Info className="size-4 text-neutral-400" /> {t("reverseView.lens")}{" "}
              <span className="font-normal text-neutral-500">
                Lens Description
              </span>
            </div>
            <button
              type="button"
              className="nodrag text-neutral-500 transition-colors hover:text-white"
              onClick={() =>
                void copyText(
                  result.lensDescription,
                  {
                    empty: t("bubble.empty"),
                    copied: t("bubble.copied"),
                    failed: t("bubble.copyFailed"),
                  },
                  () => {
                    setLensCopied(true);
                    setTimeout(() => setLensCopied(false), 2000);
                  },
                )
              }
              aria-label={t("reverseView.copyLens")}
            >
              {lensCopied ? (
                <Check className="size-4" />
              ) : (
                <Copy className="size-4" />
              )}
            </button>
          </div>
          <div className="nodrag nowheel prevent-zoom max-h-40 min-h-20 overflow-y-auto overscroll-y-contain text-[12px] leading-relaxed text-neutral-400 whitespace-pre-wrap break-words">
            {result.lensDescription || "—"}
          </div>
        </div>

        <SwitchablePromptCard
          title={
            <>
              {t("reverseView.prompt")}{" "}
              <span className="font-normal text-neutral-500">PROMPT</span>
            </>
          }
          cnContent={cnPrompt}
          enContent={enPrompt}
        />

        <SwitchablePromptCard
          title={
            <>
              {t("reverseView.tonePrompt")}{" "}
              <span className="font-normal text-neutral-500">TONE PROMPT</span>
            </>
          }
          cnContent={result.chineseTonePrompt || ""}
          enContent={result.englishTonePrompt || ""}
        />
      </div>
    </div>
  );
}
