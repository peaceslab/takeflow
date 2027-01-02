export type ModelCapability = "chat" | "image" | "video" | "audio" | "unknown";

/** 音频：语音合成、音乐生成。 */
const AUDIO_MARKERS =
  /tts|text-to-speech|speech|cosyvoice|qwen-tts|qwen3-tts|step-audio|fish-speech|chattts|audiogen|suno|musicgen|mureka|ace-step|elevenlabs|minimax-speech|minimax-music|(?:^|[-_./])(?:audio|voice|udio)(?:$|[-_./])/;
const AUDIO_KEYWORDS = ["语音", "配音", "音色", "广播剧", "朗读"];

/** 视频标记优先，避免「image2video」「gemini-omni」被当成图片或对话。 */
const VIDEO_MARKERS =
  /t2v|i2v|kf2v|r2v|s2v|video|seedance|sora|veo|gemini-omni|happywan|happy-wan|cogvideo|hunyuan-video|ltx-video|mochi|framepack|(?:^|[-_./])sd[-_.]?2/;

/** 图片：生图、图像编辑。 */
const IMAGE_MARKERS =
  /image|seedream|seededit|dall-?e|imagen|flux|sdxl|stable-diffusion|midjourney|mj-imagine|banana|t2i|i2i|ideogram|recraft|playground|grok-?imagine|kolors|可图/;

/** 可灵 / 可图命名和可灵视频接近，先按图片处理。 */
const KLING_IMAGE_MARKERS = /kolors|可图|(?:^|[-_./])kling[-_.]?v?2[-_.]?1(?:$|[-_./])/;

/** 只有品牌名、没有明确 video/t2v 标记的视频模型。 */
const VIDEO_KEYWORDS = [
  "kling",
  "hailuo",
  "vidu",
  "runway",
  "luma",
  "pixverse",
  "pika",
  "minimax-h",
  "minimax-video",
  "dreamina",
  "gen-3",
  "gen3",
  "可灵",
  "海螺",
  "即梦",
];

/** 对话：主流大模型命名，放在媒体特征之后兜底，避免把 chat 模型误判成未分类。 */
const CHAT_MARKERS =
  /gpt|chatgpt|claude|gemini|deepseek|qwen|llama|mistral|mixtral|moonshot|kimi|chatglm|glm|ernie|doubao|seed-|step-|abab|spark|grok|minimax|hunyuan|yi-|gemma|phi-|command-r|internlm|baichuan|nvidia|sonar|^tt|davinci|bard|command/;

/** 按名称预选用途；都匹配不上时归为 unknown，让模型在节点里以「未分类」露出，而不是被当成对话藏起来。 */
export function guessCapability(id: string): ModelCapability {
  const value = id.toLowerCase();
  if (VIDEO_MARKERS.test(value)) return "video";
  if (/gpt-4o(?:-mini)?-audio-preview/.test(value)) return "chat";
  if (AUDIO_MARKERS.test(value) || AUDIO_KEYWORDS.some((keyword) => value.includes(keyword))) return "audio";
  if (IMAGE_MARKERS.test(value)) return "image";
  if (KLING_IMAGE_MARKERS.test(value)) return "image";
  if (VIDEO_KEYWORDS.some((keyword) => value.includes(keyword))) return "video";
  if (/(?:^|[/_-])wanx/.test(value) && !/t2v|i2v|r2v|video/.test(value)) return "image";
  if (/(?:^|[/_-])wanx?\d/.test(value)) return "video";
  if (/(?:^|[-_./])mj(?:$|[-_./0-9])/.test(value)) return "image";
  if (CHAT_MARKERS.test(value)) return "chat";
  return "unknown";
}

/** 少数渠道的 /models 会带明确的能力字段；只有精确命中白名单才采用，避免误判。fal 的 metadata.category 也在其中。 */
const META_CAPABILITY: Record<string, ModelCapability> = {
  image: "image",
  images: "image",
  "image-generation": "image",
  t2i: "image",
  i2i: "image",
  "text-to-image": "image",
  "image-to-image": "image",
  video: "video",
  videos: "video",
  "video-generation": "video",
  t2v: "video",
  i2v: "video",
  "text-to-video": "video",
  "image-to-video": "video",
  "video-to-video": "video",
  audio: "audio",
  speech: "audio",
  tts: "audio",
  music: "audio",
  "text-to-audio": "audio",
  "text-to-speech": "audio",
  chat: "chat",
  text: "chat",
  llm: "chat",
  language: "chat",
};

/** 用 /models 里的能力字段定用途，无法确定时返回 null，回退到名字猜测。 */
export function capabilityFromModelMeta(type?: string): ModelCapability | null {
  if (!type) return null;
  const key = type.trim().toLowerCase().replaceAll("_", "-");
  return Object.hasOwn(META_CAPABILITY, key) ? META_CAPABILITY[key] : null;
}
