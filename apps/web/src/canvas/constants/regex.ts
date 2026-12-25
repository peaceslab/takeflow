/**
 * 全局正则表达式常量
 * 新增正则请统一在此文件维护
 */

/** 中国大陆手机号（11位，1开头，第二位3-9） */
export const PHONE_CN = /^1[3-9]\d{9}$/;

// ─── 密码强度规则（每条满足一项加一分）───────────────────────────
/** 至少 8 个字符 */
export const PWD_MIN_LENGTH = /^.{8,}$/;
/** 包含小写字母 */
export const PWD_HAS_LOWER = /[a-z]/;
/** 包含大写字母 */
export const PWD_HAS_UPPER = /[A-Z]/;
/** 包含数字 */
export const PWD_HAS_NUMBER = /\d/;
/** 包含特殊字符 */
export const PWD_HAS_SPECIAL = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/;

/**
 * 密码强度等级：0 弱 | 1 中 | 2 强
 * 规则：满足 [长度] + [大写/小写/数字/特殊] 共 5 条，累计得分
 *   0-2 分 → 弱，3 分 → 中，4-5 分 → 强
 */
export function calcPasswordStrength(pwd: string): 0 | 1 | 2 {
  if (!pwd) return 0;
  let score = 0;
  if (PWD_MIN_LENGTH.test(pwd)) score++;
  if (PWD_HAS_LOWER.test(pwd)) score++;
  if (PWD_HAS_UPPER.test(pwd)) score++;
  if (PWD_HAS_NUMBER.test(pwd)) score++;
  if (PWD_HAS_SPECIAL.test(pwd)) score++;
  if (score <= 2) return 0;
  if (score === 3) return 1;
  return 2;
}
