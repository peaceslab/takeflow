"use client";

import { useTranslations } from "next-intl";

import { useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  X,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@canvas/components/ui/popover";
import { AspectRatioIcon } from "@canvas/components/ui/aspect-ratio-icon";
import { Textarea } from "@canvas/components/ui/textarea";
import { cn } from "@canvas/lib/utils";
import type { CapabilityParameterFormView } from "@canvas/lib/api/agent/types";
import {
  isRatioLikeValue,
  splitAspectRatioOptions,
  staticParameterNameKey,
} from "@canvas/lib/agent/generation-parameter-field-ui";
import {
  buildCapabilityParameterConfirmPayload,
  canSkipCapabilityParameterField,
  CAPABILITY_PARAMETER_TEXT_MAX_CHARS,
  isCapabilityParameterFieldDone,
  isCapabilityParameterImageUploadField,
  isCapabilityParameterTextField,
  type CapabilityParameterAnswerDraft,
} from "@canvas/lib/agent/capability-parameter-field";
import { uploadLocalFileAsAsset } from "./AgentAttachmentMenu";

export type { CapabilityParameterAnswerDraft };

type FieldOption = CapabilityParameterFormView["fields"][number]["options"][number];
type CapabilityField = CapabilityParameterFormView["fields"][number];

const PARAMETER_CONTROL_SURFACE =
  "border border-border/80 bg-muted/55 hover:bg-muted/65";

function isAspectRatioCapabilityField(field: CapabilityField): boolean {
  if (field.category !== "provider") return false;
  if (/aspect|(^|[^a-z])ratio|\u6bd4\u4f8b|\u5bbd\u9ad8\u6bd4/i.test(field.fieldKey)) return true;
  if (/\u6bd4\u4f8b|\u5bbd\u9ad8\u6bd4/.test(field.label) || /\u6bd4\u4f8b|\u5bbd\u9ad8\u6bd4/.test(field.question)) return true;
  const ratioLikeCount = field.options.filter((opt) =>
    isRatioLikeValue(String(opt.value ?? opt.label)),
  ).length;
  return ratioLikeCount >= 2;
}

/** Duration / seconds — same compact popover grid as the old GenerationParameterCard. */
function isDurationCapabilityField(field: CapabilityField): boolean {
  if (field.category !== "provider") return false;
  if (isAspectRatioCapabilityField(field)) return false;
  if (/duration|\u65f6\u957f|seconds?/i.test(field.fieldKey)) return true;
  if (/\u65f6\u957f|\u79d2\u6570/.test(field.label) || /\u65f6\u957f|\u79d2\u6570/.test(field.question)) return true;
  const secondLike = field.options.filter((opt) => {
    const raw = String(opt.value ?? opt.label).trim();
    return /^\d+(\.\d+)?\s*\u79d2?$/.test(raw) || /^\d+(\.\d+)?s$/i.test(raw);
  }).length;
  return secondLike >= 2 && secondLike === field.options.filter((o) => o.kind !== "custom_input").length;
}

function optionRatioValue(opt: FieldOption): string {
  return String(opt.value ?? opt.label);
}

function optionScalarValue(opt: FieldOption): string {
  return String(opt.value ?? opt.label);
}

function canSkipCapabilityField(
  field: CapabilityField,
  allowSkipOptional: boolean,
): boolean {
  return canSkipCapabilityParameterField(field, allowSkipOptional);
}

function isCapabilityFieldDone(
  field: CapabilityField,
  answers: Record<string, CapabilityParameterAnswerDraft>,
  skippedFieldKeys: ReadonlySet<string>,
  allowSkipOptional: boolean,
): boolean {
  return isCapabilityParameterFieldDone(
    field,
    answers,
    skippedFieldKeys,
    allowSkipOptional,
  );
}

export function CapabilityParameterCard({
  interruptId,
  form,
  disabled,
  expired,
  projectId,
  onConfirm,
  onCancel,
}: {
  interruptId: string;
  form: CapabilityParameterFormView;
  disabled?: boolean;
  expired?: boolean;
  /** Bind uploads to the current canvas so Agent resolve ACL matches ownership. */
  projectId?: string | null;
  onConfirm: (payload: {
    answers: CapabilityParameterAnswerDraft[];
    skippedFieldKeys: string[];
    rememberProviderDefaults: boolean;
  }) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const fields = form.fields;
  const [page, setPage] = useState(0);
  const [answers, setAnswers] = useState<Record<string, CapabilityParameterAnswerDraft>>({});
  const [skippedKeys, setSkippedKeys] = useState<Set<string>>(() => new Set());
  /** UI entry hidden for now; keep wiring so re-enable is a small change. */
  const remember = false;
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});
  const [ratioOpen, setRatioOpen] = useState(false);
  const [durationOpen, setDurationOpen] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploads, setUploads] = useState<
    Record<string, Array<{ assetId: string; previewUrl: string; media: "image" | "video" }>>
  >({});
  const imageUploadInputRef = useRef<HTMLInputElement>(null);

  const current = fields[page];
  const total = fields.length;
  const showCancel = Boolean(onCancel);
  const allowSkipOptional = form.allowSkipOptional !== false;

  const currentAnswer = current ? answers[current.fieldKey] : undefined;
  const selectedOption = current?.options.find((o) => o.optionId === currentAnswer?.optionId);
  const isAspectRatioField = current ? isAspectRatioCapabilityField(current) : false;
  const isDurationField = current ? isDurationCapabilityField(current) : false;
  const isTextField = current ? isCapabilityParameterTextField(current) : false;
  const isImageUploadField = current
    ? isCapabilityParameterImageUploadField(current)
    : false;
  const isLastPage = page >= total - 1;
  const canSkipCurrent = current
    ? canSkipCapabilityField(current, allowSkipOptional)
    : false;
  /** Text + image_upload share the textarea shell; upload icon when field is upload-capable or copy asks for a file. */
  const showInlineUpload =
    Boolean(current) &&
    (isImageUploadField ||
      (isTextField &&
        /\u4e0a\u4f20|\u56fe\u7247|Logo|logo|\u53c2\u8003\u56fe/.test(
          `${current!.question ?? ""}${current!.placeholder ?? ""}`,
        )));
  const uploadedItems = current && showInlineUpload ? (uploads[current.fieldKey] ?? []) : [];
  const uploadedAssetId = uploadedItems.length > 0 ? uploadedItems[0]!.assetId : null;
  const textFieldValue =
    isTextField && current
      ? (customDrafts[current.fieldKey] ??
        (uploadedAssetId ? "" : (currentAnswer?.customText ?? "")))
      : "";

  /** Current page ready → enable Continue (advance or submit). */
  const canContinueCurrent = useMemo(() => {
    if (!current) return false;
    if (skippedKeys.has(current.fieldKey) && canSkipCapabilityField(current, allowSkipOptional)) {
      return true;
    }
    if (isCapabilityParameterTextField(current)) {
      return Boolean(String(currentAnswer?.customText ?? "").trim());
    }
    if (!currentAnswer) return false;
    if (!selectedOption) return false;
    if (selectedOption.kind === "custom_input") {
      return Boolean(String(currentAnswer.customText ?? "").trim());
    }
    return true;
  }, [allowSkipOptional, current, currentAnswer, selectedOption, skippedKeys]);

  const clearFieldSkip = (fieldKey: string) => {
    setSkippedKeys((prev) => {
      if (!prev.has(fieldKey)) return prev;
      const next = new Set(prev);
      next.delete(fieldKey);
      return next;
    });
  };

  const writeUploadAnswer = (
    fieldKey: string,
    items: Array<{ assetId: string }>,
  ) => {
    const customText = items.map((item) => item.assetId).join(",");
    setCustomDrafts((prev) => ({ ...prev, [fieldKey]: "" }));
    setAnswers((prev) => {
      if (!customText) {
        if (!(fieldKey in prev)) return prev;
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      }
      return {
        ...prev,
        [fieldKey]: { fieldKey, customText },
      };
    });
  };

  const handleMediaFiles = (files: File[]) => {
    if (!current || files.length === 0 || disabled || expired) return;
    const fieldKey = current.fieldKey;
    const room = Math.max(0, 8 - (uploads[fieldKey]?.length ?? 0));
    const accepted = files
      .filter((file) => file.type.startsWith("image/") || file.type.startsWith("video/"))
      .slice(0, room);
    if (accepted.length === 0) return;
    setUploadBusy(true);
    void (async () => {
      const added: Array<{ assetId: string; previewUrl: string; media: "image" | "video" }> = [];
      for (const file of accepted) {
        try {
          const uploaded = await uploadLocalFileAsAsset(file, projectId);
          added.push({
            assetId: uploaded.assetId,
            previewUrl: uploaded.previewUrl,
            media: file.type.startsWith("video/") ? "video" : "image",
          });
        } catch {
          // keep files that already uploaded
        }
      }
      if (added.length === 0) return;
      clearFieldSkip(fieldKey);
      const existing = uploads[fieldKey] ?? [];
      const seen = new Set(existing.map((item) => item.assetId));
      const nextItems = [...existing, ...added.filter((item) => !seen.has(item.assetId))].slice(
        0,
        8,
      );
      setUploads((prev) => ({ ...prev, [fieldKey]: nextItems }));
      writeUploadAnswer(fieldKey, nextItems);
    })().finally(() => setUploadBusy(false));
  };

  const removeUploadedMedia = (assetId: string) => {
    if (!current) return;
    const fieldKey = current.fieldKey;
    const nextItems = (uploads[fieldKey] ?? []).filter((item) => item.assetId !== assetId);
    setUploads((prev) => ({ ...prev, [fieldKey]: nextItems }));
    writeUploadAnswer(fieldKey, nextItems);
  };

  const canSubmitAll = useMemo(
    () =>
      fields.every((field) =>
        isCapabilityFieldDone(field, answers, skippedKeys, allowSkipOptional),
      ),
    [allowSkipOptional, answers, fields, skippedKeys],
  );

  if (!current) return null;
  const parameterNameKey = staticParameterNameKey(current.fieldKey);
  const parameterName = parameterNameKey ? tAgent(parameterNameKey) : current.label;

  const selectOption = (optionId: string) => {
    const option = current.options.find((o) => o.optionId === optionId);
    if (!option) return;
    setSkippedKeys((prev) => {
      if (!prev.has(current.fieldKey)) return prev;
      const next = new Set(prev);
      next.delete(current.fieldKey);
      return next;
    });
    if (option.kind === "custom_input") {
      const text = customDrafts[current.fieldKey] ?? "";
      setAnswers((prev) => ({
        ...prev,
        [current.fieldKey]: {
          fieldKey: current.fieldKey,
          optionId,
          ...(text.trim() ? { customText: text.trim() } : {}),
        },
      }));
      return;
    }
    setAnswers((prev) => ({
      ...prev,
      [current.fieldKey]: { fieldKey: current.fieldKey, optionId },
    }));
    // Non-last pages: selecting a preset advances automatically.
    if (!isLastPage && !disabled && !expired) {
      setPage((p) => Math.min(total - 1, p + 1));
    }
  };

  const submit = (nextSkipped: Set<string> = skippedKeys) => {
    const payload = buildCapabilityParameterConfirmPayload({
      fields,
      answers,
      skippedKeys: nextSkipped,
      allowSkipOptional,
    });
    if (!payload || disabled || expired) return;
    onConfirm({
      answers: payload.answers,
      skippedFieldKeys: payload.skippedFieldKeys,
      rememberProviderDefaults: remember,
    });
  };

  const skipCurrent = () => {
    if (!current || !canSkipCurrent || disabled || expired) return;
    const nextSkipped = new Set(skippedKeys);
    nextSkipped.add(current.fieldKey);
    setSkippedKeys(nextSkipped);
    setAnswers((prev) => {
      if (!(current.fieldKey in prev)) return prev;
      const next = { ...prev };
      delete next[current.fieldKey];
      return next;
    });
    if (!isLastPage) {
      setPage((p) => Math.min(total - 1, p + 1));
      return;
    }
    submit(nextSkipped);
  };

  const onContinue = () => {
    if (disabled || expired) return;
    if (!isLastPage) {
      if (!canContinueCurrent) return;
      setPage((p) => Math.min(total - 1, p + 1));
      return;
    }
    submit();
  };
  const selectedRatioStr = selectedOption ? optionRatioValue(selectedOption) : "";
  const ratioAllowed = current.options
    .filter((o) => o.kind !== "custom_input")
    .map((o) => ({
      value: optionRatioValue(o),
      label: o.label,
      optionId: o.optionId,
    }));
  const { common, more, other } = splitAspectRatioOptions(
    ratioAllowed.map(({ value, label }) => ({ value, label })),
  );

  const pickRatioByValue = (value: string | number) => {
    const match = current.options.find((o) => String(o.value ?? o.label) === String(value));
    if (!match) return;
    selectOption(match.optionId);
    setRatioOpen(false);
  };

  const pickDurationByValue = (value: string | number) => {
    const match = current.options.find((o) => String(o.value ?? o.label) === String(value));
    if (!match) return;
    selectOption(match.optionId);
    setDurationOpen(false);
  };

  const durationOptions = current.options
    .filter((o) => o.kind !== "custom_input")
    .map((o) => ({
      value: optionScalarValue(o),
      label: o.label,
      optionId: o.optionId,
    }));
  const selectedDurationStr = selectedOption ? optionScalarValue(selectedOption) : "";

  return (
    <div
      className="max-h-[min(42vh,22rem)] overflow-y-auto rounded-xl border border-white/10 bg-zinc-950/95 p-2.5 text-base shadow-sm dark:bg-black/55"
      data-interrupt-id={interruptId}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-sm font-medium leading-snug text-foreground">
          {current.question}
        </p>
        <div className="flex items-center gap-0.5 text-xs font-medium text-foreground">
          <button
            type="button"
            className="inline-flex size-6 items-center justify-center rounded-md text-foreground hover:bg-white/10 disabled:opacity-40"
            disabled={page <= 0 || disabled}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            aria-label={t("cap.prev")}
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <span className="tabular-nums">
            {page + 1}/{total}
          </span>
          <button
            type="button"
            className="inline-flex size-6 items-center justify-center rounded-md text-foreground hover:bg-white/10 disabled:opacity-40"
            disabled={page >= total - 1 || disabled}
            onClick={() => setPage((p) => Math.min(total - 1, p + 1))}
            aria-label={t("cap.next")}
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      </div>

      {isTextField ? (
        <div className="relative">
          {showInlineUpload && uploadedItems.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {uploadedItems.map((item) => (
                <div
                  key={item.assetId}
                  className="relative size-14 overflow-hidden rounded-md border border-border/50 bg-muted/40"
                >
                  {item.media === "video" ? (
                    <video
                      src={item.previewUrl}
                      className="size-full object-cover"
                      muted
                      playsInline
                    />
                  ) : (
                    <img src={item.previewUrl} alt={t("cap.refAlt")} className="size-full object-cover" />
                  )}
                  <button
                    type="button"
                    className="absolute right-0.5 top-0.5 inline-flex size-4 items-center justify-center rounded-full bg-black/70 text-white"
                    disabled={disabled || expired || uploadBusy}
                    onClick={() => removeUploadedMedia(item.assetId)}
                    aria-label={item.media === "video" ? t("cap.removeVideo") : t("cap.removeImage")}
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="relative">
            <Textarea
              className={cn("min-h-24", showInlineUpload && "pb-9")}
              placeholder={
                current.placeholder ||
                (isImageUploadField ? t("cap.uploadHint") : t("cap.enter"))
              }
              maxLength={CAPABILITY_PARAMETER_TEXT_MAX_CHARS}
              value={textFieldValue}
              disabled={disabled || expired || uploadBusy}
              onChange={(e) => {
                const text = e.target.value.slice(0, CAPABILITY_PARAMETER_TEXT_MAX_CHARS);
                clearFieldSkip(current.fieldKey);
                if (showInlineUpload) {
                  setUploads((prev) => ({ ...prev, [current.fieldKey]: [] }));
                }
                setCustomDrafts((prev) => ({ ...prev, [current.fieldKey]: text }));
                setAnswers((prev) => ({
                  ...prev,
                  [current.fieldKey]: {
                    fieldKey: current.fieldKey,
                    ...(text.trim() ? { customText: text.trim() } : {}),
                  },
                }));
              }}
            />
            {showInlineUpload ? (
              <div className="absolute bottom-2 left-2 flex items-center gap-1">
                <button
                  type="button"
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors",
                    "hover:bg-white/10 hover:text-foreground",
                    (disabled || expired || uploadBusy) && "pointer-events-none opacity-50",
                  )}
                  disabled={disabled || expired || uploadBusy}
                  onClick={() => imageUploadInputRef.current?.click()}
                  aria-label={uploadBusy ? t("cap.uploading") : t("cap.uploadRef")}
                >
                  {uploadBusy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ImagePlus className="size-4" />
                  )}
                </button>
                <input
                  ref={imageUploadInputRef}
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  className="hidden"
                  disabled={disabled || expired || uploadBusy}
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    handleMediaFiles(files);
                  }}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : isAspectRatioField ? (
        <Popover open={ratioOpen} onOpenChange={setRatioOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled || expired}
              className={cn(
                "flex h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                PARAMETER_CONTROL_SURFACE,
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                {selectedRatioStr && isRatioLikeValue(selectedRatioStr) ? (
                  <AspectRatioIcon value={selectedRatioStr} />
                ) : null}
                <span className="truncate text-foreground">
                  {selectedOption?.label ?? t("cap.pickRatio")}
                </span>
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-foreground/55" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 rounded-lg border-border/60 p-3 shadow-lg">
            <p className="text-xs font-medium text-foreground">{t("cap.choose", { label: parameterName })}</p>
            <div className="mt-2.5 flex flex-col gap-2.5">
              {common.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[10px] text-muted-foreground">{t("cap.common")}</p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {common.map((item) => (
                      <AspectRatioOptionButton
                        key={String(item.value)}
                        item={item}
                        active={selectedRatioStr === String(item.value)}
                        onPick={() => pickRatioByValue(item.value)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              {more.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[10px] text-muted-foreground">{t("cap.more")}</p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {more.map((item) => (
                      <AspectRatioOptionButton
                        key={String(item.value)}
                        item={item}
                        active={selectedRatioStr === String(item.value)}
                        compact
                        onPick={() => pickRatioByValue(item.value)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              {other.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {other.map((item) => (
                    <button
                      key={String(item.value)}
                      type="button"
                      className={cn(
                        "flex w-full items-center justify-center rounded-md px-2 py-1.5 text-xs transition-colors",
                        selectedRatioStr === String(item.value)
                          ? "bg-background/80 text-foreground ring-1 ring-foreground/15"
                          : "bg-muted/50 text-foreground/65 hover:bg-muted/65 hover:text-foreground",
                      )}
                      onClick={() => pickRatioByValue(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </PopoverContent>
        </Popover>
      ) : isDurationField ? (
        <Popover open={durationOpen} onOpenChange={setDurationOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled || expired}
              className={cn(
                "flex h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                PARAMETER_CONTROL_SURFACE,
              )}
            >
              <span className="truncate text-foreground">
                {selectedOption?.label ?? t("cap.pick", { label: parameterName })}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-foreground/55" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 rounded-lg border-border/60 p-3 shadow-lg">
            <p className="text-xs font-medium text-foreground">{t("cap.choose", { label: parameterName })}</p>
            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              {durationOptions.map((item) => {
                const active = selectedDurationStr === String(item.value);
                return (
                  <button
                    key={item.optionId}
                    type="button"
                    aria-pressed={active}
                    className={cn(
                      "relative flex items-center justify-center rounded-md px-2 py-2 text-[11px] font-medium transition-colors",
                      active
                        ? "bg-background/80 text-foreground ring-1 ring-foreground/15"
                        : "bg-muted/50 text-foreground/65 hover:bg-muted/65 hover:text-foreground",
                    )}
                    onClick={() => pickDurationByValue(item.value)}
                  >
                    {active ? (
                      <Check
                        className="absolute right-0.5 top-0.5 size-2.5 text-foreground"
                        aria-hidden
                      />
                    ) : null}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        <div className="flex flex-col gap-1">
          {current.options.map((opt, index) => {
            const selected = currentAnswer?.optionId === opt.optionId;
            const isCustom = opt.kind === "custom_input";
            if (isCustom) {
              return (
                <div
                  key={opt.optionId}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 transition-colors",
                    selected
                      ? "border border-white/15 bg-white/5"
                      : "border border-transparent hover:bg-white/5",
                    (disabled || expired) && "opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-medium tabular-nums",
                      selected
                        ? "bg-white text-black"
                        : "bg-white/10 text-white",
                    )}
                  >
                    {index + 1}
                  </span>
                  <input
                    type="text"
                    className="min-w-0 flex-1 bg-transparent text-sm font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
                    placeholder={opt.label || t("cap.typeHere")}
                    value={
                      selected
                        ? (customDrafts[current.fieldKey] ?? currentAnswer?.customText ?? "")
                        : (customDrafts[current.fieldKey] ?? "")
                    }
                    disabled={disabled || expired}
                    onFocus={() => {
                      if (!selected) selectOption(opt.optionId);
                    }}
                    onChange={(e) => {
                      const text = e.target.value;
                      setCustomDrafts((prev) => ({ ...prev, [current.fieldKey]: text }));
                      setAnswers((prev) => ({
                        ...prev,
                        [current.fieldKey]: {
                          fieldKey: current.fieldKey,
                          optionId: opt.optionId,
                          ...(text.trim() ? { customText: text.trim() } : {}),
                        },
                      }));
                    }}
                  />
                </div>
              );
            }
            return (
              <button
                key={opt.optionId}
                type="button"
                disabled={disabled || expired}
                onClick={() => selectOption(opt.optionId)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                  selected
                    ? "border border-white/15 bg-white/5"
                    : "border border-transparent hover:bg-white/5",
                  (disabled || expired) && "opacity-60",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-medium tabular-nums",
                    selected
                      ? "bg-white text-black"
                      : "bg-white/10 text-white",
                  )}
                >
                  {index + 1}
                </span>
                <span className="text-sm font-medium leading-snug text-foreground">
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {expired ? (
        <p className="mt-1.5 text-xs text-destructive">{t("cap.expired")}</p>
      ) : null}

      <div className="mt-2.5 flex items-center justify-end gap-2.5">
        {showCancel ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onCancel?.()}
            className="px-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            {expired ? t("close") : t("batch.cancel")}
          </button>
        ) : null}
        {canSkipCurrent ? (
          <button
            type="button"
            disabled={disabled || expired}
            onClick={skipCurrent}
            className="px-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            {t("cap.skip")}
          </button>
        ) : null}
        <button
          type="button"
          disabled={
            disabled || expired || (isLastPage ? !canSubmitAll : !canContinueCurrent)
          }
          onClick={onContinue}
          className={cn(
            "h-8 rounded-full bg-white px-4 text-[13px] font-medium text-black transition-opacity",
            "disabled:cursor-not-allowed disabled:opacity-40",
          )}
        >
          {isLastPage ? t("cap.submit") : t("cap.continue")}
        </button>
      </div>
    </div>
  );
}

function AspectRatioOptionButton({
  item,
  active,
  compact,
  onPick,
}: {
  item: { value: string | number; label: string };
  active: boolean;
  compact?: boolean;
  onPick: () => void;
}) {
  const valueStr = String(item.value);
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "relative flex flex-col items-center justify-center gap-1 rounded-md transition-colors",
        compact ? "px-1 py-1.5" : "px-1.5 py-2",
        active
          ? "bg-background/80 text-foreground ring-1 ring-foreground/15"
          : "bg-muted/50 text-foreground/65 hover:bg-muted/65 hover:text-foreground",
      )}
      onClick={onPick}
    >
      {active ? (
        <Check className="absolute right-0.5 top-0.5 size-2.5 text-foreground" aria-hidden />
      ) : null}
      {isRatioLikeValue(valueStr) ? <AspectRatioIcon value={valueStr} /> : null}
      <span className={cn("font-medium", compact ? "text-[10px]" : "text-[11px]")}>
        {item.label}
      </span>
    </button>
  );
}
