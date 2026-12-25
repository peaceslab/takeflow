"use client";

import { useEffect, useMemo, useState } from "react";
import type { ClipTimelineSegment } from "@canvas/lib/flow/clipTimeline";
import {
  clipTimelineFilmstripCacheKey,
  clipTimelineFilmstripFrameCount,
  type ClipTimelineFilmstripFrame,
} from "@canvas/lib/flow/clipTimelineFilmstrip";
import { extractVideoFilmstripCanvases } from "@canvas/lib/media/extractVideoFilmstrip";

/** 时间线胶片条只显示 48px 高，按 96px 出图就够清晰，也比原片分辨率快。 */
const CLIP_TIMELINE_FILMSTRIP_PREVIEW_HEIGHT = 96;

const filmstripCache = new Map<string, ClipTimelineFilmstripFrame[]>();

type FilmstripJob = {
  frames: ClipTimelineFilmstripFrame[];
  listeners: Set<(frames: ClipTimelineFilmstripFrame[]) => void>;
  promise: Promise<ClipTimelineFilmstripFrame[]>;
};

const filmstripJobs = new Map<string, FilmstripJob>();

function uniqueSources(
  segments: ClipTimelineSegment[],
): Array<{ url: string; duration: number }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; duration: number }> = [];
  for (const segment of segments) {
    if (!segment.sourceUrl) continue;
    const key = clipTimelineFilmstripCacheKey(segment.sourceUrl, segment.sourceDuration);
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({ url: segment.sourceUrl, duration: segment.sourceDuration });
  }
  return sources;
}

function publishJob(job: FilmstripJob) {
  const snapshot = job.frames.slice();
  for (const listener of job.listeners) listener(snapshot);
}

function loadFilmstrip(
  url: string,
  duration: number,
  onUpdate?: (frames: ClipTimelineFilmstripFrame[]) => void,
): Promise<ClipTimelineFilmstripFrame[]> {
  const key = clipTimelineFilmstripCacheKey(url, duration);
  const cached = filmstripCache.get(key);
  if (cached) {
    onUpdate?.(cached);
    return Promise.resolve(cached);
  }
  const existing = filmstripJobs.get(key);
  if (existing) {
    if (onUpdate) {
      existing.listeners.add(onUpdate);
      if (existing.frames.length > 0) onUpdate(existing.frames.slice());
    }
    return existing.promise.finally(() => {
      if (onUpdate) existing.listeners.delete(onUpdate);
    });
  }

  const job: FilmstripJob = {
    frames: [],
    listeners: new Set(onUpdate ? [onUpdate] : []),
    promise: Promise.resolve([]),
  };
  job.promise = extractVideoFilmstripCanvases(url, duration, {
    frameCount: clipTimelineFilmstripFrameCount(duration),
    previewHeight: CLIP_TIMELINE_FILMSTRIP_PREVIEW_HEIGHT,
    onFrame: (frame) => {
      job.frames.push(frame);
      publishJob(job);
    },
  })
    .then((frames) => {
      const ready = frames.length > 0 ? frames : job.frames.slice();
      filmstripCache.set(key, ready);
      job.frames = ready;
      publishJob(job);
      return ready;
    })
    .finally(() => {
      filmstripJobs.delete(key);
    });
  filmstripJobs.set(key, job);
  return job.promise;
}

function cachedFrames(
  segments: ClipTimelineSegment[],
): Map<string, ClipTimelineFilmstripFrame[]> {
  const next = new Map<string, ClipTimelineFilmstripFrame[]>();
  for (const source of uniqueSources(segments)) {
    const key = clipTimelineFilmstripCacheKey(source.url, source.duration);
    const frames = filmstripCache.get(key);
    if (frames) next.set(key, frames);
  }
  return next;
}

export function useClipTimelineFilmstrips(
  segments: ClipTimelineSegment[],
): Map<string, ClipTimelineFilmstripFrame[]> {
  const sourceKey = useMemo(
    () => JSON.stringify(uniqueSources(segments)),
    [segments],
  );
  const [trackedKey, setTrackedKey] = useState(sourceKey);
  const [framesBySource, setFramesBySource] = useState<
    Map<string, ClipTimelineFilmstripFrame[]>
  >(() => cachedFrames(segments));
  if (trackedKey !== sourceKey) {
    setTrackedKey(sourceKey);
    setFramesBySource(cachedFrames(segments));
  }

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    const current = JSON.parse(sourceKey) as Array<{
      url: string;
      duration: number;
    }>;
    const draft = new Map<string, ClipTimelineFilmstripFrame[]>();
    for (const source of current) {
      const key = clipTimelineFilmstripCacheKey(source.url, source.duration);
      const cached = filmstripCache.get(key);
      if (cached) draft.set(key, cached);
    }
    const flush = () => {
      raf = 0;
      if (!cancelled) setFramesBySource(new Map(draft));
    };
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(flush);
    };

    for (const source of current) {
      const key = clipTimelineFilmstripCacheKey(source.url, source.duration);
      void loadFilmstrip(source.url, source.duration, (frames) => {
        if (cancelled) return;
        draft.set(key, frames);
        schedule();
      });
    }

    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
    };
  }, [sourceKey]);

  return framesBySource;
}
