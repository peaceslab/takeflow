"use client";

import { useMemo, useEffect, useState, useRef, useCallback } from "react";
import {
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  alignPredecessorPanelMedia,
  canPersistPredecessorNodeOrder,
} from "@canvas/lib/predecessor.utils";
import type { NodeOperationPanelProps } from "./NodeOperationPanel";

function buildStableMediaIds(
  urls: string[],
  prefix: "image" | "video" | "audio",
): string[] {
  const occurrenceMap = new Map<string, number>();
  return urls.map((url) => {
    const count = occurrenceMap.get(url) ?? 0;
    occurrenceMap.set(url, count + 1);
    return `${prefix}-${url}-${count}`;
  });
}

export function usePredecessorOrder({
  predecessorMedia,
  onPredecessorMediaOrderChange,
  isReadOnly,
}: Pick<
  NodeOperationPanelProps,
  "predecessorMedia" | "onPredecessorMediaOrderChange"
> & { isReadOnly: boolean }) {
  // 🖼️ 本地可排序的前置媒体状态（仅影响当前面板中的展示和生成时的顺序）
  const [localMedia, setLocalMedia] =
    useState<NodeOperationPanelProps["predecessorMedia"]>(predecessorMedia);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPersistMediaRef = useRef<{
    images: string[];
    videos: string[];
    audios: string[];
    imageNodeIds: string[];
    videoNodeIds: string[];
    audioNodeIds: string[];
  } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line
    setLocalMedia((prev) => {
      if (!predecessorMedia) {
        return undefined;
      }
      if (!prev) return predecessorMedia;
      return alignPredecessorPanelMedia(prev, predecessorMedia);
    });
  }, [predecessorMedia]);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const imageIds = useMemo(
    () => buildStableMediaIds(localMedia?.images || [], "image"),
    [localMedia?.images],
  );

  const videoIds = useMemo(
    () => buildStableMediaIds(localMedia?.videos || [], "video"),
    [localMedia?.videos],
  );

  const imageIdIndexMap = useMemo(() => {
    return new Map(imageIds.map((id, index) => [id, index]));
  }, [imageIds]);

  const videoIdIndexMap = useMemo(() => {
    return new Map(videoIds.map((id, index) => [id, index]));
  }, [videoIds]);

  const audioIds = useMemo(
    () => buildStableMediaIds(localMedia?.audios || [], "audio"),
    [localMedia?.audios],
  );

  const audioIdIndexMap = useMemo(() => {
    return new Map(audioIds.map((id, index) => [id, index]));
  }, [audioIds]);

  const schedulePersistPredecessorOrder = useCallback(
    (nextMedia: {
      images: string[];
      videos: string[];
      audios: string[];
      imageNodeIds: string[];
      videoNodeIds: string[];
      audioNodeIds: string[];
    }) => {
      if (isReadOnly || !onPredecessorMediaOrderChange) return;
      pendingPersistMediaRef.current = nextMedia;

      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
      }

      // 拖拽结束后稍微延迟提交，避免在“松手”那一帧触发父级重渲染导致顿挫
      persistTimerRef.current = setTimeout(() => {
        const payload = pendingPersistMediaRef.current;
        if (payload && canPersistPredecessorNodeOrder(payload)) {
          onPredecessorMediaOrderChange(payload);
        }
        pendingPersistMediaRef.current = null;
        persistTimerRef.current = null;
      }, 120);
    },
    [isReadOnly, onPredecessorMediaOrderChange],
  );

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
      }
      const payload = pendingPersistMediaRef.current;
      if (payload && canPersistPredecessorNodeOrder(payload)) {
        onPredecessorMediaOrderChange?.(payload);
      }
      pendingPersistMediaRef.current = null;
      persistTimerRef.current = null;
    };
  }, [isReadOnly, onPredecessorMediaOrderChange]);

  const handleMediaDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (isReadOnly || !over || active.id === over.id || !localMedia) return;

      const activeId = String(active.id);
      const overId = String(over.id);

      if (activeId.startsWith("image-") && overId.startsWith("image-")) {
        const oldIndex = imageIdIndexMap.get(activeId) ?? -1;
        const newIndex = imageIdIndexMap.get(overId) ?? -1;
        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
        const nextImages = arrayMove(localMedia.images, oldIndex, newIndex);
        const currentImageNodeIds = localMedia.imageNodeIds ?? [];
        const nextImageNodeIds =
          currentImageNodeIds.length === localMedia.images.length
            ? arrayMove(currentImageNodeIds, oldIndex, newIndex)
            : currentImageNodeIds;
        const nextMedia = {
          ...localMedia,
          images: nextImages,
          imageNodeIds: nextImageNodeIds,
          audios: localMedia.audios ?? [],
          audioNodeIds: localMedia.audioNodeIds ?? [],
          videoNodeIds: localMedia.videoNodeIds ?? [],
        };
        setLocalMedia(nextMedia);
        schedulePersistPredecessorOrder({
          images: nextImages,
          videos: nextMedia.videos,
          audios: nextMedia.audios ?? [],
          imageNodeIds: nextImageNodeIds,
          videoNodeIds: nextMedia.videoNodeIds ?? [],
          audioNodeIds: nextMedia.audioNodeIds ?? [],
        });
        return;
      }

      if (activeId.startsWith("video-") && overId.startsWith("video-")) {
        const oldIndex = videoIdIndexMap.get(activeId) ?? -1;
        const newIndex = videoIdIndexMap.get(overId) ?? -1;
        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
        const nextVideos = arrayMove(localMedia.videos, oldIndex, newIndex);
        const currentVideoNodeIds = localMedia.videoNodeIds ?? [];
        const nextVideoNodeIds =
          currentVideoNodeIds.length === localMedia.videos.length
            ? arrayMove(currentVideoNodeIds, oldIndex, newIndex)
            : currentVideoNodeIds;
        const nextMedia = {
          ...localMedia,
          videos: nextVideos,
          videoNodeIds: nextVideoNodeIds,
          audios: localMedia.audios ?? [],
          imageNodeIds: localMedia.imageNodeIds ?? [],
          audioNodeIds: localMedia.audioNodeIds ?? [],
        };
        setLocalMedia(nextMedia);
        schedulePersistPredecessorOrder({
          images: nextMedia.images,
          videos: nextVideos,
          audios: nextMedia.audios ?? [],
          imageNodeIds: nextMedia.imageNodeIds ?? [],
          videoNodeIds: nextVideoNodeIds,
          audioNodeIds: nextMedia.audioNodeIds ?? [],
        });
        return;
      }

      if (activeId.startsWith("audio-") && overId.startsWith("audio-")) {
        const oldIndex = audioIdIndexMap.get(activeId) ?? -1;
        const newIndex = audioIdIndexMap.get(overId) ?? -1;
        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
        const nextAudios = arrayMove(
          localMedia.audios ?? [],
          oldIndex,
          newIndex,
        );
        const currentAudioNodeIds = localMedia.audioNodeIds ?? [];
        const sourceAudios = localMedia.audios ?? [];
        const nextAudioNodeIds =
          currentAudioNodeIds.length === sourceAudios.length
            ? arrayMove(currentAudioNodeIds, oldIndex, newIndex)
            : currentAudioNodeIds;
        const nextMedia = {
          ...localMedia,
          audios: nextAudios,
          audioNodeIds: nextAudioNodeIds,
        };
        setLocalMedia(nextMedia);
        schedulePersistPredecessorOrder({
          images: localMedia.images,
          videos: localMedia.videos,
          audios: nextAudios,
          imageNodeIds: localMedia.imageNodeIds ?? [],
          videoNodeIds: localMedia.videoNodeIds ?? [],
          audioNodeIds: nextAudioNodeIds,
        });
      }
    },
    [
      imageIdIndexMap,
      videoIdIndexMap,
      audioIdIndexMap,
      isReadOnly,
      localMedia,
      schedulePersistPredecessorOrder,
    ],
  );

  return {
    localMedia,
    sensors,
    handleMediaDragEnd,
    imageIds,
    videoIds,
    audioIds,
  };
}
