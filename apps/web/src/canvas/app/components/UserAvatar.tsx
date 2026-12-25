"use client";

import { useTranslations } from "next-intl";
import Image from "next/image";
import { cn } from "@canvas/lib/utils";
import { profileSubtitleContact } from "@canvas/lib/format-contact-display";
import { useUserStore } from "@canvas/stores/userStore";

interface UserAvatarProps {
  avatarUrl?: string | null;
  name?: string | null;
  email?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function UserAvatar({
  avatarUrl: propAvatarUrl,
  name: propName,
  email: propEmail,
  size = "md",
  className,
}: UserAvatarProps) {
  const t = useTranslations("shell");
  const profile = useUserStore((s) => s.profile);

  // 优先使用 props，否则从 store 读取
  const avatarUrl = propAvatarUrl !== undefined ? propAvatarUrl : (profile?.avatar_url ?? null);
  const name = propName !== undefined ? propName : (profile?.username ?? null);
  const email = propEmail !== undefined ? propEmail : (profile?.email ?? null);
  const contactFromProfile =
    propName !== undefined || propEmail !== undefined || propAvatarUrl !== undefined
      ? ""
      : profileSubtitleContact({
          phone_masked: profile?.phone_masked,
          phone: profile?.phone,
          email: profile?.email,
        });

  const displayName = (name || email || contactFromProfile || t("user")).trim();

  // 计算展示文字：统一只取首字符（中文取第一个字，英文取首字母）
  const initials = displayName.charAt(0).toUpperCase();

  const sizeClass =
    size === "lg"
      ? "w-16 h-16 text-2xl"
      : size === "sm"
      ? "w-8 h-8 text-sm"
      : "w-12 h-12 text-base";

  const sizePx = size === "lg" ? 64 : size === "sm" ? 32 : 40;
  const trimmedAvatarUrl = avatarUrl?.trim() || "";
  const hasAvatar = Boolean(trimmedAvatarUrl);

  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden rounded-full font-medium text-foreground",
        !hasAvatar && "border border-border bg-muted",
        sizeClass,
        className,
      )}
    >
      {hasAvatar ? (
        <Image
          src={trimmedAvatarUrl}
          alt={displayName || t("userAvatar")}
          width={sizePx}
          height={sizePx}
          className="h-full w-full object-cover"
          unoptimized
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}
