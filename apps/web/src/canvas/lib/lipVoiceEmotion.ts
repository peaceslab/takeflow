/**
 * LipVoice genre=1 时请求体 ext 的 8 维情绪强度（0–1），与 indextts2.4.provider normalizeEmotionExt 对齐。
 */
export type LipVoiceEmotionExt = {
  happy: number;
  angry: number;
  sad: number;
  afraid: number;
  disgusted: number;
  melancholic: number;
  surprised: number;
  calm: number;
};

export const DEFAULT_LIP_VOICE_EMOTION_EXT: LipVoiceEmotionExt = {
  happy: 0,
  angry: 0,
  sad: 0,
  afraid: 0,
  disgusted: 0,
  melancholic: 0,
  surprised: 0,
  calm: 0,
};

/** 两列网格顺序：左列自上而下、再右列（与产品示意一致） */
export const LIP_VOICE_EMOTION_SLIDERS: {
  key: keyof LipVoiceEmotionExt;
  label: string;
}[] = [
  { key: "happy", label: "开心" },
  { key: "angry", label: "愤怒" },
  { key: "sad", label: "悲伤" },
  { key: "afraid", label: "恐惧" },
  { key: "disgusted", label: "厌恶" },
  { key: "melancholic", label: "忧郁" },
  { key: "surprised", label: "惊讶" },
  { key: "calm", label: "平静" },
];

export function parseLipVoiceExt(raw: unknown): LipVoiceEmotionExt {
  const d = { ...DEFAULT_LIP_VOICE_EMOTION_EXT };
  if (!raw || typeof raw !== "object") return d;
  const o = raw as Record<string, unknown>;
  const pick = (k: keyof LipVoiceEmotionExt): number => {
    const v = o[k];
    if (typeof v !== "number" || Number.isNaN(v)) return d[k];
    return Math.min(1, Math.max(0, v));
  };
  return {
    happy: pick("happy"),
    angry: pick("angry"),
    sad: pick("sad"),
    afraid: pick("afraid"),
    disgusted: pick("disgusted"),
    melancholic: pick("melancholic"),
    surprised: pick("surprised"),
    calm: pick("calm"),
  };
}
