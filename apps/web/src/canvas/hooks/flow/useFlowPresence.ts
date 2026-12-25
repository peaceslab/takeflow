"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getRealtimeSupabaseClient,
  type RealtimeChannel,
} from "@canvas/lib/supabase/realtime";
import {
  ensureAccessTokenFresh,
  isAccessTokenExpired,
} from "@canvas/lib/api/session-refresh";
import type { AuthUser, UserProfile } from "@canvas/types/user";

/**
 * 画布协同（最终最小版）：仅维护团队画布顶栏的在线成员列表。
 *
 * 设计参见 `team-0409/画布协同-方案A-执行计划.md` v2.5：
 *   - 仅使用 Supabase Realtime Presence（**不**引入 Broadcast）
 *   - 只同步"在线身份"，**不**做 selectedNodeIds / cursor / viewport
 *   - `track()` 时机**唯一**：订阅成功那一次 —— 单端整个会话只发 1 次 Presence
 *     事件，从根本上不可能触发 "Client presence rate limit exceeded"
 *   - CLOSED 指数退避自动重连作为网络抖动兜底
 */

const FLOW_DEBUG_PRESENCE =
  process.env.NEXT_PUBLIC_FLOW_DEBUG_PRESENCE === "1" ||
  process.env.NEXT_PUBLIC_FLOW_DEBUG_PRESENCE === "true";

const debugPresence = (...args: unknown[]) => {
  if (!FLOW_DEBUG_PRESENCE) return;
  console.log("[flow-presence]", ...args);
};

/** channel 未成功订阅时最长等到此时限后强制 remove，避免泄漏。 */
const REALTIME_CLEANUP_FALLBACK_MS = 3000;

/** CLOSED 后自动重连的退避序列（ms）。超出长度则不再重连。 */
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000, 16000] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 类型
// ─────────────────────────────────────────────────────────────────────────────

export type FlowPresenceOnlineMember = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  /** 由 userId hash 生成的稳定色，供头像边框 / 占位 使用 */
  color: string;
};

/** Supabase Presence 里我们 track 出去的 payload（只含身份） */
type TrackPayload = {
  userId: string;
  username: string;
  avatarUrl: string | null;
};

export type UseFlowPresenceOptions = {
  /** 画布 projectId；为 'new' 或 falsy 时 hook 不订阅 */
  projectId: string;
  /** 总开关：调用方负责决定（例如仅 team 项目 && 数据已 ready）*/
  enabled: boolean;
};

export type UseFlowPresenceResult = {
  /** 其他在线成员（不含自己），按 userId 去重 */
  onlineMembers: FlowPresenceOnlineMember[];
  /** 频道是否已 SUBSCRIBED */
  isConnected: boolean;
};

// ─────────────────────────────────────────────────────────────────────────────
// 工具函数
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 从 localStorage 读当前登录用户（用于 Presence 身份）。与其它模块保持一致的 key
 * 约定：'user' 存 AuthUser，'profile' 存 UserProfile。读失败 / 缺字段时返回 null。
 */
function readLocalUser(): {
  id: string;
  username: string;
  avatarUrl: string | null;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const userRaw = window.localStorage.getItem("user");
    const profileRaw = window.localStorage.getItem("profile");
    if (!userRaw) return null;
    const user = JSON.parse(userRaw) as AuthUser;
    if (!user?.id) return null;
    const profile = profileRaw
      ? (JSON.parse(profileRaw) as UserProfile)
      : null;
    return {
      id: user.id,
      username:
        profile?.username ||
        user.email ||
        user.phone ||
        user.id.slice(0, 6),
      avatarUrl: profile?.avatar_url ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * 为 userId 生成稳定的 HSL 颜色字符串。
 * 相同 userId 在所有端看到的颜色一致。
 */
function colorForUserId(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i += 1) {
    h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  }
  const hue = h % 360;
  return `hsl(${hue} 70% 55%)`;
}

/**
 * 解析一条 presence meta 为 TrackPayload。本实现只认自己写进去的三字段，
 * 遇到字段缺失就整体丢弃。不对 selectedNodeIds / cursor 做任何兼容处理。
 */
function parseTrackPayload(raw: unknown): TrackPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const userId = typeof r.userId === "string" ? r.userId : null;
  const username = typeof r.username === "string" ? r.username : null;
  if (!userId || !username) return null;
  const avatarUrl =
    typeof r.avatarUrl === "string" ? r.avatarUrl : r.avatarUrl === null ? null : null;
  return { userId, username, avatarUrl };
}

/**
 * 把 `channel.presenceState()` 转成按 userId 去重的在线成员列表（不含自己）。
 *
 * Supabase 存的是 `{ [presenceKey]: Array<MetaItem> }`，其中 `MetaItem` 包含 Supabase
 * 自带字段 + 我们 track 进去的字段；同一个 key 可能有多条（historical），取最新即可。
 */
function presenceStateToMembers(
  state: Record<string, unknown[]>,
  myPresenceKey: string,
): FlowPresenceOnlineMember[] {
  const byUser = new Map<string, FlowPresenceOnlineMember>();
  for (const [key, metas] of Object.entries(state)) {
    if (key === myPresenceKey) continue;
    if (!Array.isArray(metas) || metas.length === 0) continue;
    // 取最新一条 meta
    const latest = metas[metas.length - 1];
    const payload = parseTrackPayload(latest);
    if (!payload) continue;
    if (byUser.has(payload.userId)) continue; // 同一用户多 tab 只保留一条
    byUser.set(payload.userId, {
      userId: payload.userId,
      username: payload.username,
      avatarUrl: payload.avatarUrl,
      color: colorForUserId(payload.userId),
    });
  }
  return [...byUser.values()];
}

/**
 * 用 queueMicrotask 把 presence UI 重置推迟到当前 effect 之外，避免触发
 * react-hooks/set-state-in-effect。
 */
function schedulePresenceUiReset(
  setMembers: (v: FlowPresenceOnlineMember[]) => void,
  setIsConnected: (v: boolean) => void,
) {
  queueMicrotask(() => {
    setMembers([]);
    setIsConnected(false);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

export function useFlowPresence({
  projectId,
  enabled,
}: UseFlowPresenceOptions): UseFlowPresenceResult {
  // 每 Tab 一个稳定的 presenceKey（lazy init 避免 react-hooks/purity）
  const [presenceKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );

  const [members, setMembers] = useState<FlowPresenceOnlineMember[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  /** CLOSED 退避后 +1 触发 effect 重跑以重建 channel */
  const [reconnectToken, setReconnectToken] = useState(0);

  /** 自动重连的当前尝试序号；SUBSCRIBED 一次即清零。 */
  const reconnectAttemptRef = useRef(0);
  /** 当前的重连定时器（便于 cleanup 取消）。 */
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  /** token 刷新重连进行中，避免 CHANNEL_ERROR/CLOSED 连发导致同步风暴。 */
  const tokenReconnectInFlightRef = useRef(false);

  const applyPresenceState = useCallback(
    (ch: RealtimeChannel) => {
      const raw = ch.presenceState() as Record<string, unknown[]>;
      const next = presenceStateToMembers(raw, presenceKey);
      debugPresence("presence state", {
        totalKeys: Object.keys(raw).length,
        otherCount: next.length,
      });
      setMembers(next);
    },
    [presenceKey],
  );

  useEffect(() => {
    debugPresence("effect start", { projectId, enabled, presenceKey });

    if (!enabled || !projectId || projectId === "new") {
      debugPresence("effect early-return (no subscribe)", {
        reason: !enabled ? "enabled=false" : "projectId missing/new",
      });
      schedulePresenceUiReset(setMembers, setIsConnected);
      return;
    }

    const user = readLocalUser();
    if (!user) {
      debugPresence("skip: missing user in localStorage");
      schedulePresenceUiReset(setMembers, setIsConnected);
      return;
    }

    const client = getRealtimeSupabaseClient();
    const myKey = presenceKey;
    const payload: TrackPayload = {
      userId: user.id,
      username: user.username,
      avatarUrl: user.avatarUrl,
    };

    const channel = client.channel(`flow-presence:${projectId}`, {
      config: { presence: { key: myKey } },
    });

    channel
      .on("presence", { event: "sync" }, () => applyPresenceState(channel))
      .on("presence", { event: "join" }, () => applyPresenceState(channel))
      .on("presence", { event: "leave" }, () => applyPresenceState(channel));

    let subscribed = false;
    let pendingUnsubscribe = false;
    let fallbackTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const doRemove = () => {
      if (fallbackTimeoutId) {
        clearTimeout(fallbackTimeoutId);
        fallbackTimeoutId = null;
      }
      void client.removeChannel(channel);
    };

    channel.subscribe(async (status, err) => {
      debugPresence("subscribe", projectId, status, err ?? "");
      if (status === "SUBSCRIBED") {
        subscribed = true;
        setIsConnected(true);
        reconnectAttemptRef.current = 0;
        tokenReconnectInFlightRef.current = false;
        if (pendingUnsubscribe) {
          doRemove();
          return;
        }
        // 时机唯一：订阅成功即 track 一次身份。之后整个会话不再 track。
        try {
          const res = await channel.track({ ...payload });
          debugPresence("track ok", res);
        } catch (e) {
          console.warn("[flow-presence] track failed", e);
        }
      } else if (
        status === "CHANNEL_ERROR" ||
        status === "CLOSED" ||
        status === "TIMED_OUT"
      ) {
        setIsConnected(false);
        if (pendingUnsubscribe) return;

        // 1) token 过期场景：先 refresh，再触发重建 channel；不消耗指数退避配额。
        //    此分支不打印 warn，避免 idle 期间控制台刷屏。
        const errMessage =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : "";
        // 仅当错误文案明确是 token 过期，或本地 JWT 已过期时走 refresh。
        // 注意：不可把「任意 CLOSED + isAccessTokenExpired」做成零退避热循环，
        // 否则 doRemove→CLOSED→setReconnectToken 会打穿 React 更新深度。
        const errSaysTokenExpired = /token\s*(has)?\s*expired/i.test(errMessage);
        const localTokenExpired = isAccessTokenExpired();
        const tokenExpired = errSaysTokenExpired || localTokenExpired;
        if (tokenExpired) {
          if (tokenReconnectInFlightRef.current) {
            doRemove();
            return;
          }
          debugPresence("channel error due to expired token, refreshing", {
            status,
            errMessage,
            errSaysTokenExpired,
            localTokenExpired,
          });
          tokenReconnectInFlightRef.current = true;
          doRemove();
          if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
          }
          void (async () => {
            try {
              const newToken = await ensureAccessTokenFresh();
              if (pendingUnsubscribe) {
                tokenReconnectInFlightRef.current = false;
                return;
              }
              if (!newToken) {
                // refresh 失败：交给统一 401 兜底处理，Presence 不再重连
                console.warn(
                  "[flow-presence] refresh access token failed, stop reconnecting",
                );
                tokenReconnectInFlightRef.current = false;
                return;
              }
              reconnectAttemptRef.current = 0;
              // 最短间隔，打断同 tick 内 ERROR→refresh→重建→ERROR 的同步风暴
              reconnectTimeoutRef.current = setTimeout(() => {
                reconnectTimeoutRef.current = null;
                tokenReconnectInFlightRef.current = false;
                if (pendingUnsubscribe) return;
                setReconnectToken((n) => n + 1);
              }, 250);
            } catch (e) {
              tokenReconnectInFlightRef.current = false;
              console.warn("[flow-presence] token refresh reconnect failed", e);
            }
          })();
          return;
        }

        // 2) 非 token 错误：保持指数退避
        if (status !== "CLOSED" || err) {
          console.warn(
            "[flow-presence] channel non-subscribed status",
            status,
            err,
          );
        }
        const attempt = reconnectAttemptRef.current;
        const backoff = RECONNECT_BACKOFF_MS[attempt];
        if (backoff === undefined) {
          console.warn("[flow-presence] reconnect attempts exhausted, give up");
          return;
        }
        reconnectAttemptRef.current = attempt + 1;
        debugPresence(
          `reconnect scheduled in ${backoff}ms (attempt ${attempt + 1})`,
        );
        doRemove();
        if (reconnectTimeoutRef.current) {
          clearTimeout(reconnectTimeoutRef.current);
        }
        reconnectTimeoutRef.current = setTimeout(() => {
          reconnectTimeoutRef.current = null;
          setReconnectToken((n) => n + 1);
        }, backoff);
      }
    });

    return () => {
      debugPresence("effect cleanup", { projectId, presenceKey });
      pendingUnsubscribe = true;
      tokenReconnectInFlightRef.current = false;
      schedulePresenceUiReset(setMembers, setIsConnected);
      if (reconnectTimeoutRef.current !== null) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (subscribed) {
        doRemove();
      } else {
        fallbackTimeoutId = setTimeout(doRemove, REALTIME_CLEANUP_FALLBACK_MS);
      }
    };
    // `reconnectToken` 进入依赖是有意的：递增时触发 effect 重跑 → 重建 channel。
  }, [applyPresenceState, enabled, presenceKey, projectId, reconnectToken]);

  const onlineMembers = useMemo(() => members, [members]);

  return { onlineMembers, isConnected };
}
