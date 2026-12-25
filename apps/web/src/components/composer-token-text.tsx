"use client";

import { SkillsIcon } from "./workspace-icons";
import type { ComponentType } from "react";
import { tokenizeComposerText } from "@/lib/composer-text";
import { IconFile, IconImage, IconVideo, IconWave } from "./icons";

const MENTION_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  图片: IconImage,
  视频: IconVideo,
  音频: IconWave,
  文档: IconFile,
};

export function ComposerTokenText({
  text,
  skills,
}: {
  text: string;
  skills: Array<{ name: string; title?: string }>;
}) {
  const tokens = tokenizeComposerText(text);
  return (
    <p className="whitespace-pre-wrap">
      {tokens.map((token, index) => {
        if (token.type === "text") return <span key={index}>{token.text}</span>;
        if (token.type === "skill") {
          const known = skills.find((item) => item.name === token.name);
          if (skills.length > 0 && !known) return <span key={index}>{`/${token.name}`}</span>;
          return (
            <span key={index} className="tf-chip tf-chip-skill tf-chip-static">
              <span className="tf-chip-icon">
                <SkillsIcon className="size-3.5" />
              </span>
              <span className="tf-chip-label">{known?.title || token.name}</span>
            </span>
          );
        }
        const kind = token.label.replace(/\d+$/, "");
        const Icon = MENTION_ICONS[kind] || IconFile;
        return (
          <span key={index} className="tf-chip tf-chip-mention tf-chip-static">
            <span className="tf-chip-icon">
              <Icon className="size-3.5" />
            </span>
            <span className="tf-chip-label">{token.label}</span>
          </span>
        );
      })}
    </p>
  );
}
