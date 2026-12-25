/**
 * 画布媒体出图并发闸门：缩小时避免一次性挂上百张图打满网络/解码。
 *
 * 离开视口必须 cancel 并从 waiters 摘掉，否则 zombie 会堵住真正可见的图。
 */

const DEFAULT_MAX_CONCURRENT = 8;

export type MediaLoadSlotHandle = {
  /** 拿到名额后得到 release；加载结束或卸载时调用 */
  promise: Promise<() => void>;
  /** 排队中：dequeue；已持有名额：release */
  cancel: () => void;
};

type Waiter = {
  id: number;
  resolve: (release: () => void) => void;
};

let maxConcurrent = DEFAULT_MAX_CONCURRENT;
let activeCount = 0;
let nextWaiterId = 1;
const waiters: Waiter[] = [];

function makeRelease(): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseSlot();
  };
}

function releaseSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = waiters.shift();
  if (!next) return;
  activeCount += 1;
  next.resolve(makeRelease());
}

/** 测试或调参用 */
export function setMediaLoadMaxConcurrent(max: number): void {
  maxConcurrent = Math.max(1, Math.floor(max));
}

/** 测试用：清空排队与占用 */
export function resetMediaLoadLimiter(): void {
  activeCount = 0;
  waiters.length = 0;
  maxConcurrent = DEFAULT_MAX_CONCURRENT;
}

export function getMediaLoadLimiterStats(): {
  active: number;
  waiting: number;
  max: number;
} {
  return { active: activeCount, waiting: waiters.length, max: maxConcurrent };
}

/**
 * 获取一个出图名额。
 * 离开视口请 cancel()：仍在排队则 dequeue（不占坑）；已拿到则 release。
 */
export function acquireMediaLoadSlot(): MediaLoadSlotHandle {
  if (activeCount < maxConcurrent) {
    activeCount += 1;
    const release = makeRelease();
    return {
      promise: Promise.resolve(release),
      cancel: () => release(),
    };
  }

  const id = nextWaiterId++;
  let settled = false;
  let releaseFn: (() => void) | null = null;
  let resolvePromise!: (release: () => void) => void;

  const promise = new Promise<() => void>((resolve) => {
    resolvePromise = resolve;
  });

  waiters.push({
    id,
    resolve: (release) => {
      if (settled) {
        // 已 cancel 出队后又被错误唤起：立刻还回去
        release();
        return;
      }
      settled = true;
      releaseFn = release;
      resolvePromise(release);
    },
  });

  const cancel = () => {
    if (releaseFn) {
      releaseFn();
      releaseFn = null;
      return;
    }
    if (settled) return;

    const index = waiters.findIndex((waiter) => waiter.id === id);
    if (index >= 0) {
      waiters.splice(index, 1);
    }
    settled = true;
    // 结束 promise，避免 then 挂起；noop release
    resolvePromise(() => {});
  };

  return { promise, cancel };
}
