/** 会话列表展示用的最近活动时间：最近消息优先，否则用更新或创建时间。 */
export function conversationActivityIso(conversation: {
  lastMessageAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}): string | null {
  for (const value of [conversation.lastMessageAt, conversation.updatedAt, conversation.createdAt]) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

/** 悬停时的绝对时间，例如 2026/09/22 13:05。 */
export function formatConversationActivityAbsolute(iso: string, locale = "zh-CN"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type ActivityTimeLabels = {
  justNow: string;
  minutesAgo: (count: number) => string;
  hoursAgo: (count: number) => string;
  yesterday: string;
  daysAgo: (count: number) => string;
  sameYear: (month: number, day: number) => string;
  otherYear: (year: number, month: number, day: number) => string;
};

const DEFAULT_ACTIVITY_LABELS: ActivityTimeLabels = {
  justNow: "刚刚",
  minutesAgo: (count) => `${count}分钟前`,
  hoursAgo: (count) => `${count}小时前`,
  yesterday: "昨天",
  daysAgo: (count) => `${count}天前`,
  sameYear: (month, day) => `${month}月${day}日`,
  otherYear: (year, month, day) => `${year}年${month}月${day}日`,
};

/**
 * 列表上的短时间。一周内用相对时间，更早用月日（跨年补年份）。
 * 相对时间用中文，避免 1m 同时表示分钟和月份。
 */
export function formatConversationActivityTime(
  iso: string,
  now = Date.now(),
  labels: ActivityTimeLabels = DEFAULT_ACTIVITY_LABELS,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = now - date.getTime();
  if (diffMs < 0) return formatConversationActivityDate(date, now, labels);

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diffMs < minute) return labels.justNow;
  if (diffMs < hour) return labels.minutesAgo(Math.floor(diffMs / minute));
  if (diffMs < day) return labels.hoursAgo(Math.floor(diffMs / hour));
  if (diffMs < 2 * day) return labels.yesterday;
  if (diffMs < 7 * day) return labels.daysAgo(Math.floor(diffMs / day));
  return formatConversationActivityDate(date, now, labels);
}

function formatConversationActivityDate(
  date: Date,
  now: number,
  labels: ActivityTimeLabels,
): string {
  const current = new Date(now);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (date.getFullYear() === current.getFullYear()) return labels.sameYear(month, day);
  return labels.otherYear(date.getFullYear(), month, day);
}
