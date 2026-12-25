export type StickScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

/** Largest legal scrollTop. Assigning scrollHeight overshoots and the browser clamps it. */
export function maxScrollOffset(metrics: StickScrollMetrics): number {
  return Math.max(0, metrics.scrollHeight - metrics.clientHeight);
}

export function distanceFromBottom(metrics: StickScrollMetrics): number {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
}

/**
 * Pin target while the user is parked at the bottom.
 * Null means the viewport is already there — writing scrollTop again emits a
 * useless scroll event that the follower can mistake for the user scrolling up.
 */
export function stickPinTarget(metrics: StickScrollMetrics): number | null {
  const maxScroll = maxScrollOffset(metrics);
  if (maxScroll - metrics.scrollTop <= 1) return null;
  return maxScroll;
}

/**
 * True when this scroll event is the pin we just wrote.
 * A drag that moves above that target is the user, and must be allowed to
 * release follow even if the pin flag has not been cleared yet.
 */
export function isOwnPinScroll(scrollTop: number, pinTarget: number | null): boolean {
  if (pinTarget == null) return false;
  return scrollTop >= pinTarget - 1;
}

/**
 * Release follow only for a real upward scroll.
 * Programmatic pins, and any scroll that arrived because the content height
 * changed, must keep following. Otherwise the clamp after a pin looks like
 * the user scrolled up, follow turns off, and the next height change pins
 * again — the viewport and scrollbar jump back and forth.
 */
export function shouldReleaseStick(input: {
  programmatic: boolean;
  scrollTop: number;
  previousScrollTop: number;
  scrollHeight: number;
  previousScrollHeight: number;
  clientHeight: number;
}): boolean {
  if (input.programmatic) return false;
  if (distanceFromBottom(input) <= 16) return false;
  const heightChanged = Math.abs(input.scrollHeight - input.previousScrollHeight) > 1;
  if (heightChanged) return false;
  return input.scrollTop < input.previousScrollTop - 1;
}
