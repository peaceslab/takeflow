export type VideoBilling = "second" | "request" | "token";
export type VideoRule = {
  maxImages?: number;
  maxVideos?: number;
  maxAudios?: number;
  sound?: boolean;
  durations?: number[];
};
export type VideoLimits = VideoRule & {
  byResolution?: Record<string, VideoRule>;
  resolutions?: string[];
  durations?: number[];
  billing?: VideoBilling;
  price?: {
    unit: "request" | "second";
    currency: "CNY" | "USD" | "credits";
    micros: number;
  };
};
export const billingLabels = {
  second: "按秒",
  request: "按次",
  token: "按 Token",
};
export const videoSizes = ["480p", "720p", "768P", "1080p", "2K", "4K"];
const sizes = new Map(videoSizes.map((size) => [size.toLowerCase(), size]));

function cleanRule(input: unknown): VideoLimits {
  const raw = (input ?? {}) as VideoLimits;
  const limits: VideoLimits = {};
  for (const key of ["maxImages", "maxVideos", "maxAudios"] as const) {
    const n = raw[key];
    if (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100)
      limits[key] = n;
  }
  if (typeof raw.sound === "boolean") limits.sound = raw.sound;
  if (Array.isArray(raw.resolutions)) {
    const list = [
      ...new Set(
        raw.resolutions
          .map((v) => sizes.get(String(v).toLowerCase()))
          .filter((v): v is string => !!v),
      ),
    ];
    if (list.length) limits.resolutions = list;
  }
  if (Array.isArray(raw.durations)) {
    const list = [
      ...new Set(
        raw.durations.filter((n) => Number.isInteger(n) && n >= 1 && n <= 600),
      ),
    ].sort((a, b) => a - b);
    if (list.length) limits.durations = list;
  }
  if (
    raw.billing === "second" ||
    raw.billing === "request" ||
    raw.billing === "token"
  )
    limits.billing = raw.billing;
  const p = raw.price;
  if (
    p &&
    (p.unit === "request" || p.unit === "second") &&
    ["CNY", "USD", "credits"].includes(p.currency) &&
    Number.isSafeInteger(p.micros) &&
    p.micros >= 0
  )
    limits.price = { unit: p.unit, currency: p.currency, micros: p.micros };
  return limits;
}

export function cleanLimits(input: unknown): VideoLimits {
  const result = cleanRule(input);
  const rules = (input as VideoLimits | null)?.byResolution;
  if (rules && typeof rules === "object") {
    for (const [size, rule] of Object.entries(rules)) {
      const canonical = sizes.get(size.toLowerCase());
      if (!canonical) continue;
      const value = cleanRule(rule);
      delete value.billing;
      delete value.price;
      delete value.resolutions;
      if (Object.keys(value).length)
        (result.byResolution ??= {})[canonical] = value;
    }
  }
  return result;
}
export function referenceLimits(title: string): VideoRule {
  const textOnly = /仅文生|纯文生|(?:^|[-_ ])text[-_]?only(?:$|[-_ ])/i.test(
    title,
  );
  return {
    ...(textOnly ? { maxImages: 0 } : {}),
    ...(textOnly || /no[-_ ]?video|不含视频参考|不支持参考视频/i.test(title)
      ? { maxVideos: 0 }
      : {}),
    ...(textOnly || /no[-_ ]?audio|不含音频参考|不支持参考音频/i.test(title)
      ? { maxAudios: 0 }
      : {}),
  };
}

export function durationList(text: string) {
  const result: number[] = [];
  for (const part of text.trim().split(/[,，、/]+/)) {
    const m = /^\s*(\d+)\s*(?:[-~～–至]\s*(\d+))?\s*$/u.exec(part);
    if (!m || +m[1] < 1 || +m[1] > 600) return [];
    const end = Number(m[2] ?? m[1]);
    if (end > 600 || end < +m[1]) return [];
    for (let i = +m[1]; i <= end; i++) result.push(i);
  }
  return [...new Set(result)].sort((a, b) => a - b);
}

// A price unit, maximum length or usage example cannot establish a fixed duration.
export function inferLimits(title: string): VideoLimits {
  const resolutions = Array.from(
    title.matchAll(
      /(?:^|[^a-z0-9])((?:480|720|768|1080)p|[24]k)(?![a-z0-9])/gi,
    ),
    (m) => m[1],
  );
  if (
    !resolutions.length &&
    /^(?:sd[-_.]?2|happy-?wan|wan\d|seedance)/i.test(title)
  ) {
    const bare = /(?:^|[-_])(480|720|768|1080)(?=[-_]|$)/.exec(title);
    if (bare) resolutions.push(bare[1] + "p");
  }
  const range =
    /(?:^|[^\d.])(\d{1,3})\s*(?:s|秒)?\s*[-~～–至]\s*(\d{1,3})\s*(?:秒|s\b)/i.exec(
      title,
    );
  const exact =
    /(?:固定(?:时长)?|仅支持|只支持|仅限|只能(?:一次性)?(?:生成|跑)?|时长[:：])\s*(\d{1,3})\s*(?:秒|s\b)/i.exec(
      title,
    );
  const slots = Array.from(
    title.matchAll(/(?:^|[-_/\s(【])(\d{1,3})\s*(?:秒|s)(?=$|[-_/\s)】])/gi),
    (m) => Number(m[1]),
  );
  const durations =
    range && Number(range[1]) <= Number(range[2])
      ? durationList(range[1] + "-" + range[2])
      : exact
        ? [+exact[1]]
        : /最长|最多|上限|以内|建议|参考|不超过|至少|起步|每秒|(?:max|up.to)[-_ ]/i.test(
              title,
            )
          ? []
          : slots;
  const upperBound = /最高|最大分辨率|至多|up to|max(?:imum)?[-_ ]/i.test(
    title,
  );
  return cleanLimits({
    ...referenceLimits(title),
    billing: /按次|一口价|per[-_ ]request/i.test(title)
      ? "request"
      : /按秒|per[-_ ]second/i.test(title)
        ? "second"
        : undefined,
    resolutions: upperBound && resolutions.length === 1 ? [] : resolutions,
    durations,
  });
}

export function token75Limits(row: {
  id: string;
  description?: string;
  second?: boolean;
}): VideoLimits {
  const desc = row.description || "";
  const fromId = inferLimits(row.id);
  const bare = /(?:^|-)(480|720|768|1080)(?=-|$)/.exec(row.id);
  const range =
    /(\d{1,3})\s*(?:秒|s)?\s*[-~～–至]\s*(\d{1,3})\s*(?:秒|s\b)/i.exec(desc);
  const fixed =
    /(?:固定(?:时长)?|仅支持|只支持|只能(?:一次性)?(?:生成|跑)?)\s*(\d{1,3})\s*(?:秒|s\b)/i.exec(
      desc,
    );
  return cleanLimits({
    ...referenceCounts(desc),
    ...referenceLimits(row.id + " " + desc),
    resolutions:
      fromId.resolutions ??
      (bare ? [bare[1] + "p"] : inferLimits(desc).resolutions),
    durations:
      fromId.durations ??
      (range
        ? durationList(range[1] + "-" + range[2])
        : fixed
          ? [+fixed[1]]
          : undefined),
    billing:
      row.second || /按秒|元\/秒/.test(desc)
        ? "second"
        : /按次/.test(desc) || /-fixed(?=-|$)/i.test(row.id)
          ? "request"
          : /按\s*token/i.test(desc)
            ? "token"
            : undefined,
  });
}

function referenceCounts(desc: string): VideoRule {
  const triple =
    /(?:^|[^0-9])(\d{1,2})\s*\+\s*(\d{1,2})\s*\+\s*(\d{1,2})(?![0-9])/.exec(
      desc,
    );
  const result: VideoRule = triple
    ? { maxImages: +triple[1], maxVideos: +triple[2], maxAudios: +triple[3] }
    : {};
  for (const [key, re] of [
    ["maxImages", /(\d{1,2})\s*(?:张)?图/],
    ["maxVideos", /(\d{1,2})\s*(?:个|段)?视频/],
    ["maxAudios", /(\d{1,2})\s*(?:个|段)?音频/],
  ] as const) {
    const match = re.exec(desc);
    if (match) result[key] = Number(match[1]);
  }
  return result;
}

/** Display-only estimate for simple, explicitly priced SKUs. Never used to settle charges. */
export function estimateVideoCost(
  limits: VideoLimits,
  seconds: number,
  count = 1,
) {
  const rate = limits.price;
  if (
    !rate ||
    rate.unit !== limits.billing ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isSafeInteger(seconds) ||
    seconds < 1
  )
    return;
  const micros = rate.micros * count * (rate.unit === "second" ? seconds : 1);
  if (!Number.isSafeInteger(micros) || micros < 0) return;
  return "预估 " + micros / 1000000 + " " + rate.currency;
}
