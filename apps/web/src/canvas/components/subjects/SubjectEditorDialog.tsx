"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import {
  IconClose,
  IconFolderOpen,
  IconInfo,
  IconMusic,
  IconPlus,
  IconUpload,
  IconVideo,
} from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@canvas/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Input } from "@canvas/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@canvas/components/ui/select";
import { Textarea } from "@canvas/components/ui/textarea";
import { GenerationHistoryBrowser } from "@canvas/components/history/GenerationHistoryBrowser";
import { useCreateSubject, useDeleteSubject, useUpdateSubject } from "@canvas/hooks/api/useSubjects";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { cn } from "@canvas/lib/utils";
import type { Asset } from "@canvas/types/asset";
import {
  SUBJECT_CATEGORIES,
  SUBJECT_IMAGE_MAX,
  SUBJECT_NAME_MAX,
  type SubjectAsset,
  type SubjectAudio,
  type SubjectCategory,
  type SubjectImage,
  type SubjectVideo,
} from "@canvas/types/subject";

const FIELD_CLASS =
  "h-10 rounded-lg border-0 bg-white/6 text-sm text-zinc-100 shadow-none placeholder:text-zinc-500 focus-visible:ring-0 focus-visible:shadow-[0_0_0_1px_rgba(255,255,255,0.22)]";

async function uploadLocalFile(file: File) {
  const { url, headers, publicUrl } = await getOssUploadUrl(file.name, file.type || "application/octet-stream");
  await uploadToOss(file, url, headers);
  return publicUrl;
}

function newImage(url: string, fileName: string): SubjectImage {
  return { id: crypto.randomUUID(), url, fileName };
}

export function SubjectEditorDialog(props: Parameters<typeof SubjectEditorDialogForm>[0]) {
  return props.open ? <SubjectEditorDialogForm key={props.subject?.id} {...props} /> : null;
}

function SubjectEditorDialogForm({
  open,
  onOpenChange,
  subject,
  initialImages,
  initialAudio,
  initialVideo,
  initialCategory,
  initialName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject?: SubjectAsset | null;
  initialImages?: SubjectImage[];
  initialAudio?: SubjectAudio | null;
  initialVideo?: SubjectVideo | null;
  initialCategory?: SubjectCategory;
  initialName?: string;
}) {
  const t = useTranslations("flow.subjects");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const createMutation = useCreateSubject();
  const updateMutation = useUpdateSubject();
  const deleteMutation = useDeleteSubject();

  const [name, setName] = useState(subject?.name ?? initialName ?? "");
  const [category, setCategory] = useState<SubjectCategory | "">(subject?.category ?? initialCategory ?? "");
  const [images, setImages] = useState<SubjectImage[]>(subject?.images ?? initialImages ?? []);
  const [audio, setAudio] = useState<SubjectAudio | null>(subject?.audio ?? initialAudio ?? null);
  const [video, setVideo] = useState<SubjectVideo | null>(subject?.video ?? initialVideo ?? null);
  const [description, setDescription] = useState(subject?.description ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerKind, setPickerKind] = useState<"image" | "video" | "audio">("image");
  const [uploading, setUploading] = useState(false);

  const saving = createMutation.isPending || updateMutation.isPending;
  const isVideoSubject = category === "video";
  const isAudioSubject = category === "audio";
  const canSave = Boolean(
    name.trim() &&
      category &&
      (isVideoSubject ? video : isAudioSubject ? audio : images.length > 0) &&
      !saving &&
      !uploading,
  );
  const main = images[0] ?? null;
  const extras = images.slice(1);

  const addImages = (next: SubjectImage[]) => {
    setImages((current) => {
      const room = SUBJECT_IMAGE_MAX - current.length;
      if (room <= 0) {
        toast.error(t("imageLimit"));
        return current;
      }
      if (next.length > room) toast.error(t("imageLimit"));
      return [...current, ...next.slice(0, room)];
    });
  };

  const handleLocalImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const uploaded: SubjectImage[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) {
          toast.error(t("imageOnly"));
          continue;
        }
        const url = await uploadLocalFile(file);
        uploaded.push(newImage(url, file.name));
      }
      if (uploaded.length) addImages(uploaded);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("saveFailed"));
    } finally {
      setUploading(false);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }
  };

  const handleLocalAudio = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("audio/")) {
      toast.error(t("audioOnly"));
      return;
    }
    setUploading(true);
    try {
      const url = await uploadLocalFile(file);
      setAudio({ url, fileName: file.name });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("saveFailed"));
    } finally {
      setUploading(false);
      if (audioInputRef.current) audioInputRef.current.value = "";
    }
  };

  const handleLocalVideo = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      toast.error(t("videoOnly"));
      return;
    }
    setUploading(true);
    try {
      const url = await uploadLocalFile(file);
      setVideo({ url, fileName: file.name });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("saveFailed"));
    } finally {
      setUploading(false);
      if (videoInputRef.current) videoInputRef.current.value = "";
    }
  };

  const handlePickAsset = (asset: Asset) => {
    if (pickerKind === "video") {
      if (asset.file_type !== "video") {
        toast.error(t("videoOnly"));
        return;
      }
      setVideo({ url: asset.oss_url, fileName: asset.file_name || asset.title || "video" });
      setPickerOpen(false);
      return;
    }
    if (pickerKind === "audio") {
      if (asset.file_type !== "audio") {
        toast.error(t("audioOnly"));
        return;
      }
      setAudio({ url: asset.oss_url, fileName: asset.file_name || asset.title || "audio" });
      setPickerOpen(false);
      return;
    }
    if (asset.file_type !== "image") {
      toast.error(t("imageOnly"));
      return;
    }
    addImages([newImage(asset.oss_url, asset.file_name || asset.title || "image")]);
    setPickerOpen(false);
  };

  const setMain = (id: string) => {
    setImages((current) => {
      const target = current.find((item) => item.id === id);
      if (!target) return current;
      return [target, ...current.filter((item) => item.id !== id)];
    });
  };

  const removeImage = (id: string) => {
    setImages((current) => current.filter((item) => item.id !== id));
  };

  const handleSave = async () => {
    if (!canSave || !category) return;
    const input = {
      name: name.trim(),
      category,
      images: isAudioSubject ? [] : images,
      audio,
      video: isAudioSubject ? null : video,
      description: description.trim(),
    };
    try {
      if (subject) await updateMutation.mutateAsync({ id: subject.id, input });
      else await createMutation.mutateAsync(input);
      toast.success(t("saved"));
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("saveFailed"));
    }
  };

  const handleDelete = async () => {
    if (!subject) return;
    if (!window.confirm(t("deleteConfirm"))) return;
    try {
      await deleteMutation.mutateAsync(subject.id);
      toast.success(t("deleted"));
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("deleteFailed"));
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          hideCloseButton
          className="max-h-[90vh] w-full max-w-[520px] gap-0 overflow-y-auto rounded-2xl border-white/8 bg-[#1c1c1c] p-0 text-zinc-100 sm:max-w-[520px]"
        >
          <div className="flex items-center justify-between px-5 pt-5">
            <DialogTitle className="flex items-center gap-1.5 text-base font-medium">
              {subject ? t("edit") : t("dialogTitle")}
              <IconInfo className="size-3.5 text-zinc-500" />
            </DialogTitle>
            <DialogDescription className="sr-only">{t("dialogHint")}</DialogDescription>
            <button
              type="button"
              className="grid size-7 place-items-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
              aria-label={t("close")}
              onClick={() => onOpenChange(false)}
            >
              <IconClose className="size-4" />
            </button>
          </div>

          <div className="space-y-5 px-5 py-5">
            <div className="grid grid-cols-[1fr_148px] gap-3">
              <label className="space-y-2">
                <span className="text-sm text-zinc-200">
                  {t("name")}
                  <span className="text-red-400"> *</span>
                </span>
                <div className="relative">
                  <Input
                    value={name}
                    maxLength={SUBJECT_NAME_MAX}
                    placeholder={t("namePlaceholder")}
                    className={cn(FIELD_CLASS, "pr-12")}
                    onChange={(event) => setName(event.target.value)}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
                    {name.length}/{SUBJECT_NAME_MAX}
                  </span>
                </div>
              </label>
              <label className="space-y-2">
                <span className="text-sm text-zinc-200">{t("type")}</span>
                <Select value={category} onValueChange={(value) => setCategory(value as SubjectCategory)}>
                  <SelectTrigger className={cn(FIELD_CLASS, "w-full")}>
                    <SelectValue placeholder={t("typePlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {SUBJECT_CATEGORIES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(`category.${value}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>

            {isAudioSubject ? (
              <div className="space-y-2">
                <div className="text-sm text-zinc-200">
                  {t("audioSubject")}
                  <span className="text-red-400"> *</span>
                </div>
                {audio ? (
                  <div className="overflow-hidden rounded-xl bg-white/4">
                    <div className="flex items-center gap-3 px-3 py-3">
                      <IconMusic className="size-5 shrink-0 text-zinc-400" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs text-zinc-300">{audio.fileName}</p>
                        <audio src={audio.url} controls className="mt-2 h-8 w-full" />
                      </div>
                    </div>
                    <div className="flex items-center justify-end px-3 py-2">
                      <button
                        type="button"
                        className="text-xs text-zinc-500 hover:text-zinc-200"
                        onClick={() => setAudio(null)}
                      >
                        {t("removeAudio")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="flex h-[220px] flex-col items-center justify-center rounded-xl bg-white/4 px-4"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      void handleLocalAudio(event.dataTransfer.files);
                    }}
                  >
                    <IconMusic className="size-8 text-zinc-500" />
                    <div className="mt-4 flex items-center gap-2">
                      <button
                        type="button"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs text-zinc-100 hover:bg-white/12"
                        disabled={uploading}
                        onClick={() => audioInputRef.current?.click()}
                      >
                        <IconUpload className="size-3.5" />
                        {t("fromLocal")}
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs text-zinc-100 hover:bg-white/12"
                        disabled={uploading}
                        onClick={() => {
                          setPickerKind("audio");
                          setPickerOpen(true);
                        }}
                      >
                        <IconFolderOpen className="size-3.5" />
                        {t("fromAssets")}
                      </button>
                    </div>
                    <p className="mt-3 text-[11px] text-zinc-500">{t("audioHint")}</p>
                  </div>
                )}
              </div>
            ) : isVideoSubject ? (
              <div className="space-y-2">
                <div className="text-sm text-zinc-200">
                  {t("video")}
                  <span className="text-red-400"> *</span>
                </div>
                {video ? (
                  <div className="overflow-hidden rounded-xl bg-white/4">
                    <video src={video.url} controls className="h-[220px] w-full bg-black object-contain" />
                    <div className="flex items-center justify-between px-3 py-2">
                      <p className="truncate text-xs text-zinc-300">{video.fileName}</p>
                      <button
                        type="button"
                        className="text-xs text-zinc-500 hover:text-zinc-200"
                        onClick={() => setVideo(null)}
                      >
                        {t("removeVideo")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="flex h-[220px] flex-col items-center justify-center rounded-xl bg-white/4 px-4"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      void handleLocalVideo(event.dataTransfer.files);
                    }}
                  >
                    <IconVideo className="size-8 text-zinc-500" />
                    <div className="mt-4 flex items-center gap-2">
                      <button
                        type="button"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs text-zinc-100 hover:bg-white/12"
                        disabled={uploading}
                        onClick={() => videoInputRef.current?.click()}
                      >
                        <IconUpload className="size-3.5" />
                        {t("fromLocal")}
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs text-zinc-100 hover:bg-white/12"
                        disabled={uploading}
                        onClick={() => {
                          setPickerKind("video");
                          setPickerOpen(true);
                        }}
                      >
                        <IconFolderOpen className="size-3.5" />
                        {t("fromAssets")}
                      </button>
                    </div>
                    <p className="mt-3 text-[11px] text-zinc-500">{t("videoHint")}</p>
                  </div>
                )}
              </div>
            ) : (
            <div className="space-y-2">
              <div className="text-sm text-zinc-200">
                {t("images")}
                <span className="text-red-400"> *</span>
              </div>
              {main ? (
                <div
                  className="flex gap-2"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    void handleLocalImages(event.dataTransfer.files);
                  }}
                >
                  <SubjectImageTile
                    image={main}
                    main
                    className="h-[220px] min-w-0 flex-1"
                    onRemove={() => removeImage(main.id)}
                  />
                  <div className="flex w-[88px] shrink-0 flex-col gap-2">
                    {extras.map((image) => (
                      <SubjectImageTile
                        key={image.id}
                        image={image}
                        className="h-[68px] w-full"
                        onRemove={() => removeImage(image.id)}
                        onSetMain={() => setMain(image.id)}
                      />
                    ))}
                    {images.length < SUBJECT_IMAGE_MAX ? (
                      <button
                        type="button"
                        className="grid h-[68px] w-full place-items-center rounded-lg bg-white/6 text-zinc-300 hover:bg-white/10"
                        aria-label={t("addImage")}
                        disabled={uploading}
                        onClick={() => imageInputRef.current?.click()}
                      >
                        <IconPlus className="size-5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div
                  className="flex h-[220px] flex-col items-center justify-center rounded-xl bg-white/4 px-4"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    void handleLocalImages(event.dataTransfer.files);
                  }}
                >
                  <SubjectEmptyArt />
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs text-zinc-100 hover:bg-white/12"
                      disabled={uploading}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      <IconUpload className="size-3.5" />
                      {t("fromLocal")}
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-3 text-xs text-zinc-100 hover:bg-white/12"
                      disabled={uploading}
                      onClick={() => {
                        setPickerKind("image");
                        setPickerOpen(true);
                      }}
                    >
                      <IconFolderOpen className="size-3.5" />
                      {t("fromAssets")}
                    </button>
                  </div>
                  <p className="mt-3 text-[11px] text-zinc-500">{t("imagesHint")}</p>
                </div>
              )}
              {main && images.length < SUBJECT_IMAGE_MAX ? (
                <button
                  type="button"
                  className="text-xs text-zinc-500 hover:text-zinc-300"
                  onClick={() => {
                    setPickerKind("image");
                    setPickerOpen(true);
                  }}
                >
                  {t("fromAssets")}
                </button>
              ) : null}
            </div>
            )}

            {isAudioSubject ? null : (
            <div>
              {audio ? (
                <div className="flex items-center gap-3 rounded-xl bg-white/4 px-3 py-2">
                  <IconMusic className="size-4 shrink-0 text-zinc-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-zinc-200">{audio.fileName}</p>
                    <audio src={audio.url} controls className="mt-1 h-8 w-full" />
                  </div>
                  <button
                    type="button"
                    className="text-xs text-zinc-500 hover:text-zinc-200"
                    onClick={() => setAudio(null)}
                  >
                    {t("removeAudio")}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="flex flex-col items-center gap-1.5 text-zinc-300"
                  disabled={uploading}
                  onClick={() => audioInputRef.current?.click()}
                >
                  <span className="grid size-14 place-items-center rounded-xl bg-white/6 hover:bg-white/10">
                    <IconPlus className="size-5" />
                  </span>
                  <span className="text-xs text-zinc-400">{t("audio")}</span>
                </button>
              )}
            </div>
            )}

            <label className="block space-y-2">
              <span className="text-sm text-zinc-200">{t("description")}</span>
              <Textarea
                value={description}
                placeholder={t("descriptionPlaceholder")}
                className="min-h-[88px] resize-none rounded-lg border-0 bg-white/6 text-sm text-zinc-100 shadow-none placeholder:text-zinc-500 focus-visible:ring-0 focus-visible:shadow-[0_0_0_1px_rgba(255,255,255,0.22)]"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          </div>

          <div className="flex items-center justify-between px-5 pb-5">
            {subject ? (
              <Button
                type="button"
                variant="ghost"
                className="text-zinc-400 hover:text-red-300"
                disabled={deleteMutation.isPending}
                onClick={() => void handleDelete()}
              >
                {t("delete")}
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              className="h-9 min-w-[72px] rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:bg-white/15 disabled:text-zinc-500"
              disabled={!canSave}
              onClick={() => void handleSave()}
            >
              {saving ? t("saving") : t("save")}
            </Button>
          </div>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(event) => void handleLocalImages(event.target.files)}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(event) => void handleLocalAudio(event.target.files)}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(event) => void handleLocalVideo(event.target.files)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent
          hideCloseButton
          overlayClassName="z-[60]"
          className="z-[60] flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden border-none bg-transparent p-0 shadow-none sm:max-w-3xl"
        >
          <DialogTitle className="sr-only">{t("pickTitle")}</DialogTitle>
          <DialogDescription className="sr-only">{t("fromAssets")}</DialogDescription>
          {pickerOpen ? (
            <GenerationHistoryBrowser
              variant="pick"
              lockedFileType={pickerKind}
              onClose={() => setPickerOpen(false)}
              scrollAreaHeightPx={360}
              onPick={handlePickAsset}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function SubjectImageTile({
  image,
  main,
  className,
  onRemove,
  onSetMain,
}: {
  image: SubjectImage;
  main?: boolean;
  className?: string;
  onRemove: () => void;
  onSetMain?: () => void;
}) {
  const t = useTranslations("flow.subjects");
  return (
    <div className={cn("group/tile relative overflow-hidden rounded-lg bg-[#2a2a2a]", className)}>
      <img src={image.url} alt="" className="h-full w-full object-contain" />
      {main ? (
        <span className="absolute bottom-2 right-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
          {t("main")}
        </span>
      ) : null}
      <button
        type="button"
        className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover/tile:opacity-100"
        aria-label={t("removeImage")}
        onClick={onRemove}
      >
        <IconClose className="size-3" />
      </button>
      {onSetMain ? (
        <button
          type="button"
          className="absolute inset-x-2 bottom-2 rounded-md bg-black/65 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover/tile:opacity-100"
          onClick={onSetMain}
        >
          {t("setMain")}
        </button>
      ) : null}
    </div>
  );
}

function SubjectEmptyArt() {
  return (
    <div className="relative h-16 w-28" aria-hidden>
      <div className="absolute left-1 top-2 h-12 w-12 -rotate-12 rounded-lg bg-white/10" />
      <div className="absolute left-8 top-1 h-14 w-12 rounded-lg bg-white/16" />
      <div className="absolute right-1 top-3 h-12 w-12 rotate-12 rounded-lg bg-white/10" />
    </div>
  );
}
