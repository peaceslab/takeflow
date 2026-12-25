export interface AuthUser {
  id: string;
  email?: string;
  phone?: string;
}

export interface UserProfile {
  id: string;
  /** 可为 null：纯手机号用户无邮箱（DB 约束为 email 与 phone 至少其一） */
  email: string | null;
  username: string | null;
  avatar_url: string | null;
  /** 可为 null：仅邮箱登录且未绑定手机的用户 */
  phone: string | null;
  /** 后端根据 phone 生成的脱敏展示，用于头像旁等 UI；明文 phone 仍可能下发给本人用于绑定表单 */
  phone_masked?: string | null;
  /** 非空表示已在业务侧设置过可密码登录的密码；纯验证码用户多为 null */
  password_set_at?: string | null;
}
