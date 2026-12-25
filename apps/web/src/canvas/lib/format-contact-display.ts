import { PHONE_CN } from '@canvas/constants/regex';

type ProfileContactFields = {
  phone_masked?: string | null;
  phone?: string | null;
  email?: string | null;
};

/**
 * 将资料中的手机号归一成大陆 11 位数字；无法识别时返回 null。
 * 与账户页 `formatProfilePhoneDisplay` 的归一规则一致。
 */
export function normalizeProfilePhoneToChina11(
  raw: string | null | undefined,
): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  if (PHONE_CN.test(s)) return s;
  if (/^\+861[3-9]\d{9}$/.test(s)) return s.slice(3);
  if (/^861[3-9]\d{9}$/.test(s)) return s.slice(2);
  return null;
}

/** 大陆 11 位：前三 + 掩码 + 后四（执行计划 3-5） */
export function maskChinaMobile11(phone11: string): string {
  return `${phone11.slice(0, 3)}****${phone11.slice(7)}`;
}

/** 非标准手机号时的保守脱敏，避免过长明文 */
export function maskPhoneConservative(raw: string): string {
  const t = raw.replace(/\s/g, '');
  if (!t) return '';
  if (t.length <= 4) return '****';
  const head = 2;
  const tail = 2;
  if (t.length <= head + tail) {
    return `${t.slice(0, 1)}****`;
  }
  const midLen = Math.min(Math.max(t.length - head - tail, 4), 8);
  return `${t.slice(0, head)}${'*'.repeat(midLen)}${t.slice(-tail)}`;
}

/**
 * 联系方式展示（3-5）：有手机号则优先展示脱敏手机号；无手机号则展示邮箱。
 */
export function formatContactDisplayForPrivacy(
  phone: string | null | undefined,
  email: string | null | undefined,
): string {
  const phoneTrim = (phone ?? '').trim();
  if (phoneTrim) {
    const eleven = normalizeProfilePhoneToChina11(phoneTrim);
    if (eleven && PHONE_CN.test(eleven)) {
      return maskChinaMobile11(eleven);
    }
    return maskPhoneConservative(phoneTrim);
  }
  return (email ?? '').trim();
}

/**
 * 团队成员等接口：后端已脱敏的 `phoneMasked` 优先，否则邮箱（与 3-5 一致）。
 */
export function teamMemberDisplayContact(member: {
  phoneMasked?: string | null;
  email?: string;
}): string {
  const masked = (member.phoneMasked ?? '').trim();
  if (masked) return masked;
  return (member.email ?? '').trim();
}

/**
 * 当前登录用户 `UserProfile` 副文案（3-6）：`phone_masked`（后端）优先，否则按 3-5 从 phone/email 推导。
 */
export function profileSubtitleContact(p: ProfileContactFields): string {
  const masked = (p.phone_masked ?? '').trim();
  if (masked) return masked;
  return formatContactDisplayForPrivacy(p.phone ?? null, p.email ?? null);
}

/**
 * 复制用明文：界面可脱敏，剪贴板写入完整手机号或邮箱。
 * 展示手机号时复制 `phone`；展示邮箱时复制 `email`。
 */
export function profilePlaintextContactForCopy(p: ProfileContactFields): string {
  const phoneTrim = (p.phone ?? '').trim();
  const showingPhone = Boolean((p.phone_masked ?? '').trim() || phoneTrim);
  if (showingPhone && phoneTrim) {
    return normalizeProfilePhoneToChina11(phoneTrim) ?? phoneTrim;
  }
  return (p.email ?? '').trim();
}
