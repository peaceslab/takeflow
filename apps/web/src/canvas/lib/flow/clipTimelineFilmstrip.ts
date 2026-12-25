export type ClipTimelineFilmstripFrame = {
  time: number;
  dataUrl: string;
};

/** 按原片时长多抽一些帧，放大后还能切出新的画面，而不是把少数几帧拉宽。 */
export function clipTimelineFilmstripFrameCount(duration: number): number {
  const safe = Number.isFinite(duration) && duration > 0 ? duration : 1;
  return Math.min(80, Math.max(8, Math.ceil(safe * 4)));
}

export function clipTimelineFilmstripCacheKey(
  sourceUrl: string,
  sourceDuration: number,
): string {
  return `${clipTimelineFilmstripFrameCount(sourceDuration)}\n${sourceDuration}\n${sourceUrl}`;
}

/**
 * 胶片条按整段原片抽帧。片段只露出 [trimStart, trimEnd) 里的画面。
 * 窗口里一帧都没有时，用最靠近入点的那一帧，避免时间线还是一块灰底。
 */
export function selectClipTimelineFilmstripFrames(
  frames: ClipTimelineFilmstripFrame[],
  trimStart: number,
  trimEnd: number,
): ClipTimelineFilmstripFrame[] {
  const inside = frames.filter(
    (frame) => frame.time >= trimStart && frame.time < trimEnd,
  );
  if (inside.length > 0) return inside;
  if (frames.length === 0) return [];

  let nearest = frames[0];
  let nearestDistance = Math.abs(nearest.time - trimStart);
  for (const frame of frames) {
    const distance = Math.abs(frame.time - trimStart);
    if (distance < nearestDistance) {
      nearest = frame;
      nearestDistance = distance;
    }
  }
  return [nearest];
}

/** 按片段像素宽度抽稀，避免几十帧挤成一条细纹。 */
export function sampleClipTimelineFilmstripFrames(
  frames: ClipTimelineFilmstripFrame[],
  slotCount: number,
): ClipTimelineFilmstripFrame[] {
  if (frames.length === 0) return [];
  const slots = Math.max(1, Math.floor(slotCount));
  if (frames.length <= slots) return frames;
  if (slots === 1) return [frames[0]];
  const picked: ClipTimelineFilmstripFrame[] = [];
  for (let i = 0; i < slots; i++) {
    const index = Math.round((i * (frames.length - 1)) / (slots - 1));
    const frame = frames[index];
    if (frame && picked[picked.length - 1] !== frame) picked.push(frame);
  }
  return picked;
}

/** 每格宽度差不多。帧不够时按时间重复最近的一帧，避免一张图被拉满整段。 */
export function tileClipTimelineFilmstripFrames(
  frames: ClipTimelineFilmstripFrame[],
  slotCount: number,
): ClipTimelineFilmstripFrame[] {
  if (frames.length === 0) return [];
  const slots = Math.max(1, Math.floor(slotCount));
  const tiled: ClipTimelineFilmstripFrame[] = [];
  for (let index = 0; index < slots; index++) {
    const frameIndex = Math.min(
      frames.length - 1,
      Math.floor((index * frames.length) / slots),
    );
    const frame = frames[frameIndex];
    if (frame) tiled.push(frame);
  }
  return tiled;
}
