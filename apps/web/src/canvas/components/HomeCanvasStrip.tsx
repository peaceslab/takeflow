"use client";

import { useState } from "react";
import { IconCanvas, IconPlus } from "@/components/icons";
import { Link } from "@canvas/i18n/navigation";
import { useFlowProjects } from "@canvas/hooks/api/useFlow";
import { getOssImageResizeUrl } from "@canvas/lib/api/oss";
import type { FlowProject } from "@canvas/lib/api/flow";
import { extractFileExtension } from "@canvas/lib/utils";

const LATEST_COUNT = 3;
const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "avi", "mkv", "flv", "m4v"]);

const CARD_CLASS =
  "group relative h-[140px] w-[250px] overflow-hidden rounded-xl bg-[#2b2b2b] transition-colors hover:bg-[#333333]";

function formatCanvasCardDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}月${day}日修改`;
}

function CanvasPlaceholder() {
  return (
    <div className="flex h-full w-full items-center justify-center text-white/80">
      <IconCanvas className="size-4" />
    </div>
  );
}

function HomeCanvasCover({ project }: { project: FlowProject }) {
  const coverUrl = project.cover_url;
  const [failed, setFailed] = useState(false);

  if (!coverUrl || failed) return <CanvasPlaceholder />;

  const ext = extractFileExtension(coverUrl);
  if (VIDEO_EXTS.has(ext)) {
    return (
      <video
        src={coverUrl}
        muted
        playsInline
        preload="metadata"
        className="h-full w-full object-cover"
        onError={() => setFailed(true)}
      />
    );
  }

  const src = IMAGE_EXTS.has(ext) || !ext ? getOssImageResizeUrl(coverUrl, 640) : coverUrl;
  return (
    <img
      src={src}
      alt=""
      className="h-full w-full object-cover"
      onError={(event) => {
        if (src !== coverUrl && event.currentTarget.src !== coverUrl) {
          event.currentTarget.src = coverUrl;
          return;
        }
        setFailed(true);
      }}
    />
  );
}

function HomeCanvasCard({ project }: { project: FlowProject }) {
  const name = project.name.trim() || "未命名画布";
  return (
    <Link
      href={`/flow/${project.id}`}
      className={CARD_CLASS}
      aria-label={`打开画布 ${name}`}
    >
      <div className="absolute inset-0">
        <HomeCanvasCover project={project} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 via-black/30 to-transparent px-3 pb-2.5 pt-10">
        <p className="truncate text-[13px] font-medium text-white">{name}</p>
        <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out group-hover:grid-rows-[1fr]">
          <div className="min-h-0 overflow-hidden">
            <p className="truncate pt-0.5 text-[11px] leading-4 text-white/55 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-100">
              {formatCanvasCardDate(project.updated_at)}
            </p>
          </div>
        </div>
      </div>
    </Link>
  );
}

/** 创作首页画布页：新建入口，加上按修改时间最近的三个画布。 */
export function HomeCanvasStrip() {
  const { data, isPending, error } = useFlowProjects({ page: 1, limit: LATEST_COUNT });
  const projects = data?.data ?? [];
  const total = data?.total ?? projects.length;

  return (
    <div className="mt-10 w-full">
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href="/flow/new"
          className={`${CARD_CLASS} flex items-center justify-center`}
          aria-label="新建画布"
        >
          <IconPlus className="size-4 text-white/80" /><span className="ml-2 text-sm">新建画布</span>
        </Link>
        {isPending && projects.length === 0
          ? Array.from({ length: LATEST_COUNT }).map((_, index) => (
              <div key={index} className={`${CARD_CLASS} animate-pulse bg-white/5`} />
            ))
          : projects.map((project) => <HomeCanvasCard key={project.id} project={project} />)}
      </div>
      {total > LATEST_COUNT ? (
        <div className="mt-4 text-center">
          <Link href="/flow" className="text-sm text-white/70 hover:text-white">
            查看全部画布
          </Link>
        </div>
      ) : null}
      {error && !isPending ? (
        <p className="mt-4 text-center text-sm text-red-300">
          {error instanceof Error ? error.message : "画布列表加载失败"}
        </p>
      ) : null}
    </div>
  );
}
