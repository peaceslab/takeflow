/**
 * fal.ai / Replicate 这类平台每个模型自带一套输入 schema（OpenAPI）。
 * 这里负责：从 OpenAPI 文档里取出输入字段，再按「这次要生成什么」组装请求体。
 * 只发 schema 里确实存在的字段，避免上游因为多传参数直接 422。
 */

export type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  default?: unknown;
  $ref?: string;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
};

type OpenApiDoc = {
  paths?: Record<string, Record<string, { requestBody?: { content?: Record<string, { schema?: JsonSchema }> } }>>;
  components?: { schemas?: Record<string, JsonSchema> };
};

export type InputSchema = {
  properties: Record<string, JsonSchema>;
  required: string[];
};

/** 参考图的字段名各平台不一致，按常见写法依次尝试。 */
const SINGLE_IMAGE_FIELDS = [
  "image_url",
  "image",
  "input_image",
  "init_image",
  "start_image",
  "first_frame_url",
  "start_image_url",
  "first_frame_image_url",
  "reference_image",
];
const MULTI_IMAGE_FIELDS = ["image_urls", "images", "input_images", "reference_images", "reference_image_urls"];
const TAIL_IMAGE_FIELDS = ["tail_image_url", "last_image_url", "end_image_url","last_frame_url","last_frame_image_url"];

/** fal 的 image_size 预设值，和它的枚举一致。 */
const SIZE_PRESETS: Record<string, string> = {
  "1:1": "square_hd",
  "4:3": "landscape_4_3",
  "3:4": "portrait_4_3",
  "3:2": "landscape_4_3",
  "2:3": "portrait_4_3",
  "16:9": "landscape_16_9",
  "21:9": "landscape_16_9",
  "9:16": "portrait_16_9",
};

/** 图像短边基准：1K / 2K / 4K 分别按 1024 / 1440 / 2048 像素起算。 */
const IMAGE_SHORT_SIDE: Record<string, number> = { "1K": 1024, "2K": 1440, "4K": 2048 };

function deref(doc: OpenApiDoc, schema: JsonSchema | undefined, depth = 0): JsonSchema | undefined {
  if (!schema || depth > 6) return schema;
  if (schema.$ref) {
    const name = schema.$ref.split("/").pop();
    return name ? deref(doc, doc.components?.schemas?.[name], depth + 1) : undefined;
  }
  if (schema.allOf?.length) {
    // 只取第一个带 properties 的分支，够用且不会引入额外字段。
    const merged = schema.allOf.map((item) => deref(doc, item, depth + 1)).find((item) => item?.properties);
    if (merged) return { ...merged, ...schema, allOf: undefined };
  }
  return schema;
}

/** anyOf/oneOf 里若有对象分支，把它摊平进字段本身，方便后面识别 {width,height} 形态。 */
function flattenProperty(doc: OpenApiDoc, schema: JsonSchema): JsonSchema {
  const resolved = deref(doc, schema) || schema;
  if (resolved.properties) return resolved;
  for (const item of [...(resolved.anyOf || []), ...(resolved.oneOf || [])]) {
    const branch = deref(doc, item);
    if (branch?.enum || (branch?.type && branch.type!=="null")) return {...resolved,...branch};
    if (branch?.properties) return { ...resolved, properties: branch.properties, required: branch.required };
  }
  return resolved;
}

function toInputSchema(doc: OpenApiDoc, schema: JsonSchema | undefined): InputSchema | null {
  const resolved = deref(doc, schema);
  if (!resolved?.properties) return null;
  const properties: Record<string, JsonSchema> = {};
  for (const [key, value] of Object.entries(resolved.properties)) {
    properties[key] = flattenProperty(doc, value);
  }
  return { properties, required: Array.isArray(resolved.required) ? resolved.required : [] };
}

/** 从 OpenAPI 文档里取出模型的输入字段；取不到返回 null。 */
export function resolveInputSchema(openapi: unknown): InputSchema | null {
  if (!openapi || typeof openapi !== "object") return null;
  const doc = openapi as OpenApiDoc;
  for (const operations of Object.values(doc.paths || {})) {
    for (const operation of Object.values(operations || {})) {
      const schema = operation?.requestBody?.content?.["application/json"]?.schema;
      const input = toInputSchema(doc, schema);
      if (input) return input;
    }
  }
  const schemas = doc.components?.schemas;
  if (!schemas) return null;
  // Replicate 的 openapi_schema 直接把输入命名为 Input。
  const named = Object.keys(schemas).find((name) => /Input$/i.test(name));
  if (named) {
    const input = toInputSchema(doc, schemas[named]);
    if (input) return input;
  }
  for (const value of Object.values(schemas)) {
    const input = toInputSchema(doc, value);
    if (input) return input;
  }
  return null;
}

export type MediaIntent = {
  prompt: string;
  /** http(s) 地址或 data URL。 */
  references: string[];
  videos?: string[];
  audios?: string[];
  hasSound?:boolean;
  ratio: string;
  resolution: string;
  /** 视频时长（秒）。 */
  duration?: number;
  /** 视频：文生 / 图生 / 参考图；未传时按有没有参考图推断。 */
  mode?: string;
  /** 语音：音色。schema 里有 voice 字段时才会带上。 */
  speech?: boolean;
  voice?: string;
};

function ratioNumber(ratio: string) {
  const [width, height] = ratio.split(":").map(Number);
  return width && height ? width / height : null;
}

function imagePixels(resolution: string, ratio: string) {
  const short = IMAGE_SHORT_SIDE[resolution.toUpperCase()] || 1024;
  const value = ratioNumber(ratio);
  if (!value) return { width: short, height: short };
  const long = Math.max(16, Math.round((short * Math.max(value, 1 / value)) / 16) * 16);
  return value >= 1 ? { width: long, height: short } : { width: short, height: long };
}

/** 从枚举里挑和请求值最接近的一项，保留原类型（字符串枚举 "5" 不会被转成数字）。 */
function pickClosest(allowed: unknown[], want: number | null, fallback: string) {
  const items = allowed.filter((item) => typeof item === "string" || typeof item === "number");
  if (!items.length) return fallback;
  if (want == null) return items[0];
  let best = items[0];
  let bestDiff = Infinity;
  for (const item of items) {
    const value = Number(item);
    if (!Number.isFinite(value)) continue;
    const diff = Math.abs(value - want);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = item;
    }
  }
  return best;
}

function resolutionNumber(value: string) {
  if (/^1k$/i.test(value)) return 1080;
  if (/^2k$/i.test(value)) return 1440;
  if (/^4k$/i.test(value)) return 2160;
  const match = /(\d+)/.exec(value);
  return match ? Number(match[1]) : null;
}

function pickRatio(schema: JsonSchema, ratio: string) {
  const allowed = Array.isArray(schema.enum) ? schema.enum.filter((item) => typeof item === "string") : [];
  if (!allowed.length) return ratio;
  if (allowed.includes(ratio)) return ratio;
  return String(pickClosest(allowed, ratioNumber(ratio), allowed[0]));
}

function applyReferences(out: Record<string, unknown>, props: Record<string, JsonSchema>, intent: MediaIntent) {
  const { references } = intent;
  if (intent.mode === "text-to-video" || !references.length) return;
  const multi = MULTI_IMAGE_FIELDS.find((name) => props[name]);
  const single = SINGLE_IMAGE_FIELDS.find((name) => props[name]);
  if (intent.mode === "image-to-image") {
    if (!multi && !single) throw new Error("此模型的输入定义不支持参考图");
    if (references.length > (multi ? props[multi].maxItems ?? Infinity : 1)) throw new Error("参考图数量超出模型限制");
  }
  if (multi && references.length > 1) out[multi] = references;
  else if (single) out[single] = references[0];
  else if (multi) out[multi] = references;
  const tail = TAIL_IMAGE_FIELDS.find((name) => props[name]);
  if (tail && references[1]) out[tail] = references[1];
}

function applySize(out: Record<string, unknown>, props: Record<string, JsonSchema>, intent: MediaIntent) {
  const imageSize = props.image_size;
  if (imageSize) {
    const preset = SIZE_PRESETS[intent.ratio];
    const objectLike = Boolean(imageSize.properties?.width && imageSize.properties?.height);
    // fal 的 flux 系默认值是 "landscape_4_3" 这类字符串预设，优先按预设发。
    if (typeof imageSize.default === "string" && preset) out.image_size = preset;
    else if (objectLike) out.image_size = imagePixels(intent.resolution, intent.ratio);
    else if (preset) out.image_size = preset;
  }
  if (props.aspect_ratio) out.aspect_ratio = pickRatio(props.aspect_ratio, intent.ratio);
  if (props.resolution && Array.isArray(props.resolution.enum)) {
    const exact = props.resolution.enum.find(value => String(value).toLowerCase() === intent.resolution.toLowerCase());
    out.resolution = exact ?? pickClosest(props.resolution.enum, resolutionNumber(intent.resolution), intent.resolution);
  }
  if (props.size && !out.image_size && !out.aspect_ratio && !out.resolution) {
    const { width, height } = imagePixels(intent.resolution, intent.ratio);
    out.size = `${width}x${height}`;
  }
  if (props.width && props.height && !out.image_size) {
    const { width, height } = imagePixels(intent.resolution, intent.ratio);
    out.width = width;
    out.height = height;
  }
}

function applyDuration(out: Record<string, unknown>, props: Record<string, JsonSchema>, intent: MediaIntent) {
  if (!intent.duration || !props.duration) return;
  const allowed = props.duration.enum;
  if (Array.isArray(allowed) && allowed.length) out.duration = pickClosest(allowed, intent.duration, String(intent.duration));
  else if (props.duration.type === "string") out.duration = String(intent.duration);
  else out.duration = intent.duration;
}

/** schema 拉不到时的兜底：只发最常见、各大平台都认的字段。 */
export function fallbackInput(intent: MediaIntent): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (intent.mode === "image-to-image" && intent.references.length > 1) throw new Error("暂时无法读取模型输入定义，未提交多张参考图");
  if (intent.prompt) out[intent.speech ? "text" : "prompt"] = intent.prompt;
  if (intent.mode !== "text-to-video" && intent.references[0]) out.image_url = intent.references[0];
  return out;
}

/** 按模型 schema 组装请求体。 */
export function buildModelInput(schema: InputSchema, intent: MediaIntent): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (intent.speech) {
    const field = ["text", "input", "prompt"].find(key => schema.properties[key]);
    if (!field) throw new Error("该模型未声明可用的语音文本输入字段");
    out[field] = intent.prompt;
    const voice = ["voice_id", "voice"].find(key => schema.properties[key]);
    if (voice && intent.voice) out[voice] = intent.voice;
    return out;
  }
  if (intent.prompt) {
    // 生图 / 视频用 prompt，语音模型多数用 text，按 schema 里实际有的字段发。
    if (schema.properties.prompt) out.prompt = intent.prompt;
    else if (schema.properties.text) out.text = intent.prompt;
  }
  if (intent.mode === "image-to-image" || intent.mode === "text-to-image") {
    if (schema.properties.num_images) out.num_images = 1;
    if (schema.properties.num_outputs) out.num_outputs = 1;
    const ratio = schema.properties.aspect_ratio?.enum;
    if (ratio?.length && !ratio.includes(intent.ratio)) throw new Error("图片比例仅支持 " + ratio.join(" / "));
    const tiers = schema.properties.resolution?.enum;
    if (tiers?.length && tiers.every(value => /^\d+(?:\.\d+)?k$/i.test(String(value))) &&
        !tiers.some(value => String(value).toLowerCase() === intent.resolution.toLowerCase())) {
      throw new Error("图片分辨率仅支持 " + tiers.join(" / "));
    }
  }
  if (intent.voice && schema.properties.voice) out.voice = intent.voice;
  applyReferences(out, schema.properties, intent);
  applySize(out, schema.properties, intent);
  applyDuration(out, schema.properties, intent);
  return out;
}

const videoFields=["video_urls","reference_video_urls","videos","video_url","reference_video_url"];
const audioFields=["audio_urls","reference_audio_urls","audios","audio_url","reference_audio_url"];
function mediaField(props:InputSchema["properties"],names:string[]){
 const key=names.find(name=>props[name]);
 if(!key)return;
 const multi=props[key].type==="array" || key.endsWith("s");
 return {key,multi,max:multi?props[key].maxItems??undefined:1};
}
export function falVideoLimits(schema:InputSchema){
 const props=schema.properties;
 const images=mediaField(props,MULTI_IMAGE_FIELDS);
 const video=mediaField(props,videoFields),audio=mediaField(props,audioFields);
 const frames=Number(!!mediaField(props,SINGLE_IMAGE_FIELDS))+Number(!!mediaField(props,TAIL_IMAGE_FIELDS));
 return {
   maxImages:images?images.max:frames,
   maxVideos:video?video.max:0,
   maxAudios:audio?audio.max??1:0,
   sound:!!props.generate_audio,
   resolutions:props.resolution?.enum,
   durations:props.duration?.enum?.map(item=>Number(String(item).replace(/s$/i,""))),
 };
}

export function buildFalVideo(schema:InputSchema,intent:MediaIntent){
 const props=schema.properties;
 const out=buildModelInput(schema,{...intent,references:[]});
 for(const [key,value] of [["duration",intent.duration],["resolution",intent.resolution],["aspect_ratio",intent.ratio]] as const){
  const field=props[key];
  if(!field||!value)continue;
  if(field.enum?.length){
    const exact=field.enum.find(v=>key==="duration"? Number(String(v).replace(/s$/i,""))===value:String(v).toLowerCase()===String(value).toLowerCase());
    if(exact===undefined)throw Error("fal "+key+" 仅支持 "+field.enum.join(" / "));
    out[key]=exact;
  }else{
    if(typeof value==="number" && (value<(field.minimum??0)||value>(field.maximum??Infinity)))throw Error("fal 时长超出模型范围");
    out[key]=field.type==="string"?String(value):value;
  }
 }
 if(props.generate_audio && intent.hasSound!=null)out.generate_audio=intent.hasSound;
 function put(items:string[],names:string[],label:string){
  if(!items.length)return;
  const field=mediaField(props,names);
  if(!field||items.length>(field.max??Infinity))throw Error("fal 模型不支持当前数量的"+label);
  out[field.key]=field.multi?items:items[0];
 }
 const images=intent.references;
 if(images.length){
  if(mediaField(props,MULTI_IMAGE_FIELDS) && (intent.mode!=="image-to-video"||!mediaField(props,SINGLE_IMAGE_FIELDS)))put(images,MULTI_IMAGE_FIELDS,"参考图");
  else{
   put(images.slice(0,1),SINGLE_IMAGE_FIELDS,"首帧");
   put(images.slice(1),TAIL_IMAGE_FIELDS,"尾帧");
  }
 }
 put(intent.videos??[],videoFields,"参考视频");
 put(intent.audios??[],audioFields,"参考音频");
 for(const key of schema.required)if(out[key]==null && props[key]?.default===undefined)throw Error("fal 缺少必填字段 "+key);
 return out;
}
