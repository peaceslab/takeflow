export type ModelCapability = "chat" | "image" | "video" | "audio";

/** 明确是视频的标记优先，避免「image2video」「gemini-omni」被当成图片或对话。 */
const AUDIO_MARKERS =
  /tts|text-to-speech|speech|cosyvoice|qwen-tts|qwen3-tts|step-audio|fish-speech|chattts|audiogen|suno|musicgen|mureka|ace-step|elevenlabs|minimax-speech|(?:^|[-_./])(?:audio|voice|udio)(?:$|[-_./])/;
const VIDEO_MARKERS = /t2v|i2v|kf2v|r2v|s2v|video|seedance|sora|veo|gemini-omni|happywan|happy-wan|(?:^|[-_./])sd[-_.]?2/;
const VIDEO_KEYWORDS = ["kling", "hailuo", "vidu", "runway", "luma", "pixverse", "minimax-h", "可灵", "海螺", "即梦"];
const KLING_IMAGE_MARKERS = /kolors|可图|(?:^|[-_./])kling[-_.]?v?2[-_.]?1(?:$|[-_./])/;
const IMAGE_KEYWORDS = [
  "image",
  "seedream",
  "dall-e",
  "dalle",
  "imagen",
  "flux",
  "sdxl",
  "stable-diffusion",
  "midjourney",
  "mj-imagine",
  "banana",
  "t2i",
  "i2i",
];

/** 按名称预选用途，保存后以用户选择为准。 */
export function guessCapability(id: string): ModelCapability {
  const value = id.toLowerCase();
  if (AUDIO_MARKERS.test(value)) return "audio";
  if (VIDEO_MARKERS.test(value)) return "video";
  if (IMAGE_KEYWORDS.some((keyword) => value.includes(keyword))) return "image";
  if (KLING_IMAGE_MARKERS.test(value)) return "image";
  if (VIDEO_KEYWORDS.some((keyword) => value.includes(keyword))) return "video";
  if (/(?:^|[/_-])wanx/.test(value) && !/t2v|i2v|r2v|video/.test(value)) return "image";
  if (/(?:^|[/_-])wanx?\d/.test(value)) return "video";
  if (/(?:^|[-_./])mj(?:$|[-_./0-9])/.test(value)) return "image";
  return "chat";
}
