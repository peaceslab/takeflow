/** Clock under a persisted bubble, local time, e.g. 13:21. */
export function formatMessageClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${hour}:${minute}`;
}

/** Hover tooltip, e.g. 2026/09/22 13:21. */
export function formatMessageAbsolute(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}/${month}/${day} ${formatMessageClock(iso)}`;
}

/** Local calendar day, used to insert a separator when the day changes. */
export function messageDayKey(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export type MessageDayLabels = {
  today: string;
  yesterday: string;
  sameYear: (month: number, day: number) => string;
  otherYear: (year: number, month: number, day: number) => string;
};

const DEFAULT_DAY_LABELS: MessageDayLabels = {
  today: "今天",
  yesterday: "昨天",
  sameYear: (month, day) => `${month}月${day}日`,
  otherYear: (year, month, day) => `${year}年${month}月${day}日`,
};

/** Day separator: 今天 / 昨天 / 9月22日 / 2025年12月20日. */
export function formatMessageDayLabel(
  iso: string,
  now = Date.now(),
  labels: MessageDayLabels = DEFAULT_DAY_LABELS,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = startOfLocalDay(date);
  const today = startOfLocalDay(new Date(now));
  const diffDays = Math.round((today - day) / 86_400_000);
  if (diffDays === 0) return labels.today;
  if (diffDays === 1) return labels.yesterday;
  const month = date.getMonth() + 1;
  const dateOfMonth = date.getDate();
  if (date.getFullYear() === new Date(now).getFullYear()) {
    return labels.sameYear(month, dateOfMonth);
  }
  return labels.otherYear(date.getFullYear(), month, dateOfMonth);
}

export function persistedMessageIso(message: {
  streaming?: boolean;
  createdAt?: string | null;
}): string | null {
  if (message.streaming) return null;
  const iso = message.createdAt;
  if (typeof iso !== "string" || !iso.trim()) return null;
  if (Number.isNaN(Date.parse(iso))) return null;
  return iso;
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
