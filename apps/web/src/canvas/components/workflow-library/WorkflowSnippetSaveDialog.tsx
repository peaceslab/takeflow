"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ImageIcon, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Input } from "@canvas/components/ui/input";
import { Textarea } from "@canvas/components/ui/textarea";
import { Button } from "@canvas/components/ui/button";
import { getWorkflowSnippetById } from "@canvas/lib/api/workflow-snippets";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { isLikelyImagePreviewUrl } from "@canvas/lib/flow/grouping-export";
import { cn } from "@canvas/lib/utils";

export type WorkflowSnippetSaveMode = "create" | "update";

export type WorkflowSnippetSavePayload = {
  name: string;
  description: string | null;
  cover_url: string | null;
};

export type WorkflowSnippetExternalFormValues = {
  name: string;
  description: string | null;
  cover_url: string | null;
};

export type WorkflowSnippetSaveDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: WorkflowSnippetSaveMode;
  /** update 时必填 */
  snippetId?: string;
  /** create：默认标题（如分组名） */
  groupDefaultName?: string;
  /** create：封面初始值（如组内首张图） */
  defaultCoverUrl?: string | null;
  onSubmit: (payload: WorkflowSnippetSavePayload) => Promise<void>;
  /**
   * update：父级在版本冲突后回填服务端最新字段时递增 token，并传入 externalValues（不影响 create）
   */
  externalResetToken?: number;
  externalValues?: WorkflowSnippetExternalFormValues | null;
  snippetRequestScope?: CanvasRequestScope;
};

export function WorkflowSnippetSaveDialog({
  open,
  onOpenChange,
  mode,
  snippetId,
  groupDefaultName = "",
  defaultCoverUrl = null,
  onSubmit,
  externalResetToken = 0,
  externalValues = null,
  snippetRequestScope,
}: WorkflowSnippetSaveDialogProps) {
  const t = useTranslations("workflow");
  const coverInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const detailScopeKey = snippetRequestScope?.omitTeamContext
    ? "omit"
    : snippetRequestScope?.teamIdHeaderOverride ?? "none";

  const {
    data: detail,
    isLoading: detailLoading,
    isError: detailError,
  } = useQuery({
    queryKey: ["workflow-snippet-detail", snippetId, detailScopeKey],
    queryFn: () => getWorkflowSnippetById(snippetId!, snippetRequestScope),
    enabled: open && mode === "update" && Boolean(snippetId),
  });

  // 编辑过程中后台重新拉取详情时保留草稿，只有打开另一条或明确重置才回填。
  const seed = mode === "create"
    ? { name: groupDefaultName.trim(), description: "", cover_url: defaultCoverUrl }
    : externalResetToken > 0 && externalValues ? externalValues : detail;
  const formKey = open ? JSON.stringify([mode, snippetId, detailScopeKey, Boolean(seed), externalResetToken]) : null;
  const [draftKey, setDraftKey] = useState(formKey);
  const [name, setName] = useState(seed?.name ?? "");
  const [description, setDescription] = useState(seed?.description ?? "");
  const [coverUrl, setCoverUrl] = useState(seed?.cover_url?.trim() ?? "");
  if (formKey !== draftKey) {
    setDraftKey(formKey);
    setName(seed?.name ?? "");
    setDescription(seed?.description ?? "");
    setCoverUrl(seed?.cover_url?.trim() ?? "");
  }

  const showDetailSpinner = mode === "update" && detailLoading;
  const detailFailed = mode === "update" && detailError && !detailLoading;
  const canInteract =
    mode === "create" ||
    (mode === "update" && Boolean(detail) && !detailLoading && !detailError);

  const handleCoverFile = async (file: File | null) => {
    if (!file || !file.type.startsWith("image/")) {
      if (file) toast.error(t("imageOnly"));
      return;
    }
    setUploadingCover(true);
    try {
      const { url, headers, publicUrl } = await getOssUploadUrl(
        file.name,
        file.type || "image/png",
      );
      await uploadToOss(file, url, headers);
      setCoverUrl(publicUrl);
      toast.success(t("coverUploaded"));
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("uploadFailed");
      toast.error(msg);
    } finally {
      setUploadingCover(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error(t("nameRequired"));
      return;
    }
    if (!canInteract || submitting) return;
    setSubmitting(true);
    try {
      const cover = coverUrl.trim();
      await onSubmit({
        name: trimmed,
        description: description.trim() ? description.trim() : null,
        cover_url: cover.length ? cover : null,
      });
      onOpenChange(false);
    } catch {
      // 错误提示由调用方 toast
    } finally {
      setSubmitting(false);
    }
  };

  const previewSrc = coverUrl.trim();
  /** 非图片 URL 不渲染封面 img，避免破图（coverUrl 状态仍保留，提交逻辑不变） */
  const showCoverImagePreview =
    previewSrc.length > 0 && isLikelyImagePreviewUrl(previewSrc);
  const busy = submitting || uploadingCover;

  const openFilePicker = () => {
    if (busy || !canInteract) return;
    fileInputRef.current?.click();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl border-border/60 bg-background/95 p-0 backdrop-blur-sm overflow-hidden">
        <div className="bg-linear-to-br from-background via-background to-muted/30">
          <DialogHeader className="px-6 pt-6 pb-2">
            <DialogTitle>
              {mode === "create" ? t("create") : t("update")}
            </DialogTitle>
            <DialogDescription>
              {t("lead")}
            </DialogDescription>
          </DialogHeader>

          {detailFailed ? (
            <div className="px-6 pb-4">
              <p className="text-sm text-destructive">
                {t("loadTemplateFailed")}
              </p>
            </div>
          ) : showDetailSpinner ? (
            <div className="flex min-h-40 items-center justify-center gap-2 px-6 pb-4 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-sm">{t("loadingTemplate")}</span>
            </div>
          ) : (
            <div className="px-6 pb-4">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-[240px_1fr]">
                {/* 左：封面（与 AssetMetaDialog 同款固定高度容器） */}
                <div className="space-y-2 sm:min-w-0">
                  <div className="text-sm font-medium">{t("cover")}</div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    id={coverInputId}
                    onChange={(e) =>
                      void handleCoverFile(e.target.files?.[0] ?? null)
                    }
                  />
                  <button
                    type="button"
                    onClick={openFilePicker}
                    disabled={busy || !canInteract}
                    className={cn(
                      "group relative h-80 w-full overflow-hidden rounded-xl border border-border/60 bg-muted/30 text-left outline-none transition-colors",
                      "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                      busy || !canInteract
                        ? "cursor-not-allowed opacity-60"
                        : "cursor-pointer hover:bg-muted/50",
                    )}
                    aria-busy={uploadingCover}
                  >
                    {showCoverImagePreview ? (
                      <img
                        src={previewSrc}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-3 text-center text-muted-foreground">
                        <ImageIcon className="h-10 w-10 opacity-70" />
                        <span className="text-sm">{t("uploadCover")}</span>
                      </div>
                    )}
                    {uploadingCover ? (
                      <div className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-sm">
                        <Loader2 className="h-8 w-8 animate-spin text-foreground" />
                      </div>
                    ) : null}
                  </button>
                </div>

                {/* 右：标题 + 描述 */}
                <div className="space-y-5 pt-0.5 min-w-0">
                  <div className="space-y-2">
                    <label
                      htmlFor="wf-snippet-name"
                      className="text-sm font-medium"
                    >
                      {t("name")}
                    </label>
                    <Input
                      id="wf-snippet-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t("namePlaceholder")}
                      disabled={busy || !canInteract}
                    />
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="wf-snippet-desc"
                      className="text-sm font-medium"
                    >
                      {t("description")}
                    </label>
                    <Textarea
                      id="wf-snippet-desc"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={4}
                      placeholder={t("descriptionPlaceholder")}
                      disabled={busy || !canInteract}
                      className="min-h-24 resize-y"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="flex-row justify-end gap-2 border-t border-border/60 px-6 py-4 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={
                busy ||
                showDetailSpinner ||
                detailFailed ||
                !canInteract ||
                !name.trim()
              }
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("saving")}
                </>
              ) : (
                t("save")
              )}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
