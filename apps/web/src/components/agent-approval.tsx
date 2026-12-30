"use client";

import { useState, type ReactNode } from "react";
import { IconChevron } from "./icons";
import {
  approvalJobs,
  type AgentApproval,
  type AgentApprovalJob,
} from "@/lib/agent-approval";
import {
  IMAGE_COUNTS,
  IMAGE_RATIOS,
  specForModel,
  type ImageQuality,
  type ImageRatio,
  type ImageResolution,
} from "@/lib/image-models";
import {
  clampVideoDuration,
  rulesFor,
  specForVideoModel,
  videoResolutions,
  type VideoDuration,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";

const QUALITY_LABEL: Record<ImageQuality, string> = {
  low: "标准",
  medium: "品质",
  high: "旗舰",
};

export type AgentApprovalConfirm = {
  jobs: AgentApprovalJob[];
  ratio: string;
  resolution: string;
  quality?: ImageQuality;
  duration?: VideoDuration;
};

type ApprovalPickerProps = {
  approval: AgentApproval;
  onConfirm: (input: AgentApprovalConfirm) => void;
  onCancel: () => void;
};

/** 换了一条审批就用 key 重建子组件，表单状态从新审批重新初始化。 */
export function AgentApprovalPicker(props: ApprovalPickerProps) {
  if (props.approval.toolName === "mcp") {
    return <McpApprovalPicker key={props.approval.approvalId} {...props} />;
  }
  return props.approval.toolName === "generate_video" ? (
    <VideoApprovalPicker key={props.approval.approvalId} {...props} />
  ) : (
    <ImageApprovalPicker key={props.approval.approvalId} {...props} />
  );
}

function McpApprovalPicker({ approval, onConfirm, onCancel }: ApprovalPickerProps) {
  const jobs = approvalJobs(approval);
  return (
    <div className="rounded-2xl border border-white/8 bg-[#141414] p-3">
      <div className="text-[13px] text-zinc-200">确认调用外部工具</div>
      <div className="mt-2 max-h-48 space-y-2 overflow-y-auto">
        {jobs.map((job, index) => (
          <pre
            key={job.approvalId}
            className="whitespace-pre-wrap rounded-xl bg-white/[0.04] px-3 py-2 text-[12px] leading-5 text-zinc-300"
          >
            {jobs.length > 1 ? `${index + 1}. ${job.prompt}` : job.prompt}
          </pre>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 rounded-lg bg-white/8 px-3 text-[13px] text-zinc-200 hover:bg-white/12"
        >
          取消
        </button>
        <button
          type="button"
          onClick={() =>
            onConfirm({
              jobs,
              ratio: approval.ratio,
              resolution: approval.resolution,
            })
          }
          className="h-8 rounded-lg bg-white px-3 text-[13px] text-zinc-950 hover:bg-zinc-200"
        >
          确认调用
        </button>
      </div>
    </div>
  );
}

function ImageApprovalPicker({ approval, onConfirm, onCancel }: ApprovalPickerProps) {
  const spec = specForModel(approval.model);
  const [jobs, setJobs] = useState<AgentApprovalJob[]>(() => approvalJobs(approval));
  const [ratio, setRatio] = useState<ImageRatio>(
    IMAGE_RATIOS.includes(approval.ratio as ImageRatio) ? (approval.ratio as ImageRatio) : "1:1",
  );
  const [resolution, setResolution] = useState<ImageResolution>(
    spec.resolutions.includes(approval.resolution as ImageResolution)
      ? (approval.resolution as ImageResolution)
      : spec.resolutions[0] || "1K",
  );
  const [quality, setQuality] = useState<ImageQuality>(
    spec.qualities.includes(approval.quality as ImageQuality)
      ? (approval.quality as ImageQuality)
      : spec.qualities[0] || "low",
  );

  const showResolution = spec.resolutions.length > 1;
  const showQuality = spec.qualities.length > 1;
  const many = jobs.length > 1;
  const ready = jobs.every((job) => job.prompt.trim());
  const summary = [
    approval.modelName || approval.model,
    ratio,
    showResolution ? resolution : null,
    many ? `${jobs.length}条画面` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const patchJob = (index: number, patch: Partial<AgentApprovalJob>) => {
    setJobs((list) => list.map((job, i) => (i === index ? { ...job, ...patch } : job)));
  };

  return (
    <div className="flex max-h-[min(520px,62vh)] flex-col rounded-[24px] border border-white/8 bg-[#1d1d20] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium tracking-wide text-zinc-300">确认生图</p>
          {summary ? <p className="mt-1 text-[13px] leading-6 text-zinc-400">{summary}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded-full bg-white/8 px-3 text-[13px] text-zinc-200 hover:bg-white/12"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() =>
              onConfirm({
                jobs: jobs.map((job) => ({ ...job, prompt: job.prompt.trim() })),
                ratio,
                resolution,
                quality,
              })
            }
            className="h-8 rounded-full bg-white px-3 text-[13px] font-medium text-zinc-950 disabled:bg-white/12 disabled:text-zinc-500"
          >
            确认生图
          </button>
        </div>
      </div>
      <div className="tf-scroll mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto">
        {jobs.map((job, index) => (
          <div key={job.approvalId} className={many ? "rounded-2xl bg-white/[0.04] p-3" : undefined}>
            {many ? (
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[12px] text-zinc-400">画面 {index + 1}</p>
                <div className="flex items-center gap-1">
                  <span className="mr-1 text-[11px] text-zinc-500">张数</span>
                  {IMAGE_COUNTS.map((item) => (
                    <Chip
                      key={item}
                      active={job.count === item}
                      label={String(item)}
                      onClick={() => patchJob(index, { count: item })}
                    />
                  ))}
                </div>
              </div>
            ) : null}
            <textarea
              value={job.prompt}
              onChange={(event) => patchJob(index, { prompt: event.target.value })}
              rows={many ? 3 : 4}
              className="tf-scroll w-full resize-none overflow-y-auto rounded-2xl bg-white/8 px-3 py-2.5 text-[13px] leading-6 text-zinc-100 outline-none placeholder:text-zinc-500"
              placeholder={many ? `画面 ${index + 1} 提示词` : "生图提示词"}
            />
          </div>
        ))}
      </div>
      <OptionRow label="比例">
        {IMAGE_RATIOS.map((item) => (
          <Chip key={item} active={ratio === item} label={item} onClick={() => setRatio(item)} />
        ))}
      </OptionRow>
      {showResolution ? (
        <OptionRow label="分辨率">
          {spec.resolutions.map((item) => (
            <Chip
              key={item}
              active={resolution === item}
              label={item}
              onClick={() => setResolution(item)}
            />
          ))}
        </OptionRow>
      ) : null}
      {showQuality ? (
        <OptionRow label="品质">
          {spec.qualities.map((item) => (
            <Chip
              key={item}
              active={quality === item}
              label={QUALITY_LABEL[item]}
              onClick={() => setQuality(item)}
            />
          ))}
        </OptionRow>
      ) : null}
      {many ? null : (
        <OptionRow label="张数">
          {IMAGE_COUNTS.map((item) => (
            <Chip
              key={item}
              active={jobs[0]?.count === item}
              label={String(item)}
              onClick={() => patchJob(0, { count: item })}
            />
          ))}
        </OptionRow>
      )}
    </div>
  );
}

function VideoApprovalPicker({ approval, onConfirm, onCancel }: ApprovalPickerProps) {
  const spec = specForVideoModel(approval.model,approval.videoChannel);
  const resolutions = videoResolutions(spec.id, Boolean(approval.referenceImages),approval.videoChannel);
  const [jobs, setJobs] = useState<AgentApprovalJob[]>(() => jobsWithDuration(approval));
  const [ratio, setRatio] = useState<VideoRatio>(
    spec.ratios.includes(approval.ratio as VideoRatio) ? (approval.ratio as VideoRatio) : spec.defaultRatio,
  );
  const [resolution, setResolution] = useState<VideoResolution>(
    resolutions.includes(approval.resolution as VideoResolution)
      ? (approval.resolution as VideoResolution)
      : resolutions[0] || spec.defaultResolution,
  );

  const many = jobs.length > 1;
  const ready = jobs.every((job) => job.prompt.trim());
  const durationSummary = durationSummaryLabel(jobs);
  const summary = [approval.modelName || spec.name, ratio, resolution, durationSummary]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex max-h-[min(520px,62vh)] flex-col rounded-[24px] border border-white/8 bg-[#1d1d20] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium tracking-wide text-zinc-300">确认生成视频</p>
          {summary ? <p className="mt-1 text-[13px] leading-6 text-zinc-400">{summary}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded-full bg-white/8 px-3 text-[13px] text-zinc-200 hover:bg-white/12"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() =>
              onConfirm({
                jobs: jobs.map((job) => ({
                  ...job,
                  prompt: job.prompt.trim(),
                  duration: clampVideoDuration(job.duration, rulesFor(spec,resolution).durations),
                })),
                ratio,
                resolution,
                duration: clampVideoDuration(jobs[0]?.duration, rulesFor(spec,resolution).durations),
              })
            }
            className="h-8 rounded-full bg-white px-3 text-[13px] font-medium text-zinc-950 disabled:bg-white/12 disabled:text-zinc-500"
          >
            确认生成
          </button>
        </div>
      </div>
      <div className="tf-scroll mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto">
        {jobs.map((job, index) => (
          <div key={job.approvalId} className={many ? "rounded-2xl bg-white/[0.04] p-3" : undefined}>
            {many ? <p className="mb-2 text-[12px] text-zinc-400">视频 {index + 1}</p> : null}
            <textarea
              value={job.prompt}
              onChange={(event) =>
                setJobs((list) =>
                  list.map((item, i) => (i === index ? { ...item, prompt: event.target.value } : item)),
                )
              }
              rows={many ? 3 : 4}
              className="tf-scroll w-full resize-none overflow-y-auto rounded-2xl bg-white/8 px-3 py-2.5 text-[13px] leading-6 text-zinc-100 outline-none placeholder:text-zinc-500"
              placeholder={many ? `视频 ${index + 1} 提示词` : "视频提示词"}
            />
            {many ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {rulesFor(spec,resolution).durations.map((item) => (
                  <Chip
                    key={item}
                    active={job.duration === item}
                    label={`${item}s`}
                    onClick={() =>
                      setJobs((list) =>
                        list.map((entry, i) => (i === index ? { ...entry, duration: item } : entry)),
                      )
                    }
                  />
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <OptionRow label="比例">
        {spec.ratios.map((item) => (
          <Chip key={item} active={ratio === item} label={item} onClick={() => setRatio(item)} />
        ))}
      </OptionRow>
      <OptionRow label="分辨率">
        {resolutions.map((item) => (
          <Chip
            key={item}
            active={resolution === item}
            label={item}
            onClick={() => { setResolution(item); setJobs(prev=>prev.map(job=>({...job,duration:clampVideoDuration(job.duration,rulesFor(spec,item).durations)}))); }}
          />
        ))}
      </OptionRow>
      {many ? null : (
        <OptionRow label="时长">
          {rulesFor(spec,resolution).durations.map((item) => (
            <Chip
              key={item}
              active={jobs[0]?.duration === item}
              label={`${item}s`}
              onClick={() =>
                setJobs((list) => list.map((entry, index) => (index === 0 ? { ...entry, duration: item } : entry)))
              }
            />
          ))}
        </OptionRow>
      )}
    </div>
  );
}

function jobsWithDuration(approval: AgentApproval) {
  const spec = specForVideoModel(approval.model,approval.videoChannel);
  return approvalJobs(approval).map((job) => ({
    ...job,
    duration: clampVideoDuration(job.duration ?? approval.duration, rulesFor(spec,approval.resolution).durations),
  }));
}

function durationSummaryLabel(jobs: AgentApprovalJob[]) {
  const seconds = jobs.map((job) => job.duration).filter((item): item is number => item != null);
  if (seconds.length > 1 && new Set(seconds).size > 1) return seconds.map((item) => `${item}s`).join(" / ");
  return seconds[0] ? `${seconds[0]}s` : "";
}

function OptionRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-3 flex items-start gap-2">
      <span className="mt-1 w-10 shrink-0 text-[12px] text-zinc-500">{label}</span>
      <div className="flex min-w-0 flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-7 rounded-full px-2.5 text-[12px] ${
        active ? "bg-white text-zinc-950" : "bg-white/8 text-zinc-200 hover:bg-white/12"
      }`}
    >
      {label}
    </button>
  );
}

export function AgentApprovalLog({ approval }: { approval: AgentApproval }) {
  const [open, setOpen] = useState(approval.status !== "approved");
  const jobs = approvalJobs(approval);
  const video = approval.toolName === "generate_video";
  const spec = [
    approval.modelName,
    approval.ratio,
    approval.resolution,
    video
      ? durationSummaryLabel(jobs.map((job) => ({ ...job, duration: job.duration ?? approval.duration })))
      : approval.quality
        ? QUALITY_LABEL[approval.quality as ImageQuality]
        : "",
    video ? (jobs.length > 1 ? `${jobs.length}条` : "") : jobs.length > 1 ? `${jobs.length}条画面` : `${approval.count}张`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mt-3 w-full rounded-2xl border border-white/8 bg-white/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-10 w-full items-center gap-2 px-3 text-left text-[13px] text-zinc-400 hover:text-zinc-200"
      >
        <IconChevron className={`size-4 transition-transform ${open ? "" : "-rotate-90"}`} />
        <span>
          {approval.toolName === "mcp"
            ? approval.status === "denied"
              ? "已取消工具调用"
              : "已确认工具调用"
            : approval.toolName === "generate_video"
              ? approval.status === "denied"
                ? "已取消生成视频"
                : "已确认生成视频"
              : approval.status === "denied"
                ? "已取消生图"
                : "已确认生图"}
        </span>
        {spec ? <span className="ml-auto truncate text-zinc-600">{spec}</span> : null}
      </button>
      {open ? (
        <div className="space-y-2 border-t border-white/6 px-3 pb-3 pt-2">
          {jobs.map((job, index) => (
            <p key={job.approvalId} className="whitespace-pre-wrap text-[13px] leading-6 text-zinc-300">
              {jobs.length > 1 ? `${index + 1}. ${job.prompt}` : job.prompt}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
