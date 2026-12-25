/**
 * 原画布用 Supabase Realtime 做多人协作和任务推送。TakeFlow 是单机版，
 * 这里保留同样的调用方式：协作频道不会连接，任务推送改由本地生成队列发出。
 */
import { onLocalTaskUpdate } from "@canvas/lib/idb/local-generate";

export type RealtimePayload = {
  payload?: unknown;
  eventType?: string;
  new: Record<string, unknown>;
  old: Record<string, unknown>;
};

export type RealtimeSubscribeStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "CLOSED" | "TIMED_OUT";

export interface RealtimeChannel {
  on(
    type: string,
    filter: Record<string, unknown>,
    callback: (payload: RealtimePayload) => void,
  ): RealtimeChannel;
  subscribe(callback?: (status: RealtimeSubscribeStatus, err?: Error) => void): RealtimeChannel;
  presenceState(): Record<string, unknown[]>;
  track(payload: Record<string, unknown>): Promise<"ok">;
}

export interface RealtimeClient {
  channel(name: string, options?: Record<string, unknown>): RealtimeChannel;
  removeChannel(channel: RealtimeChannel): Promise<"ok">;
}

const idleChannel: RealtimeChannel = {
  on: () => idleChannel,
  subscribe: () => idleChannel,
  presenceState: () => ({}),
  track: async () => "ok",
};

const localClient: RealtimeClient = {
  channel: () => idleChannel,
  removeChannel: async () => "ok",
};

export function getRealtimeSupabaseClient(): RealtimeClient {
  return localClient;
}

type TaskBroadcastUpdate = {
  id: string;
  type?: string;
  status: string;
  items?: Array<{
    id: string;
    url: string;
    metadata?: Record<string, unknown>;
  }>;
  error?: string;
};

/** 任务推送来自浏览器内的本地生成队列。连接状态一直报「未连接」，让画布保留备份轮询。 */
export function subscribeToTaskBroadcasts(
  _userId: string,
  onTaskUpdate: (task: TaskBroadcastUpdate) => void,
  _onStatusChange?: (isConnected: boolean) => void,
): () => void {
  return onLocalTaskUpdate(onTaskUpdate);
}
