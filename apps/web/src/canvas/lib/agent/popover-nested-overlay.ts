/**
 * Keep a composer popover open only while the pointer is on a nested portaled
 * overlay (skill editor, generation settings, skill upload menu, select menu).
 *
 * Match the attributes and roles this app actually renders. Do not use
 * role="dialog": the Agent panel itself is role="dialog", and that match
 * swallows every click inside the panel.
 * Radix menu/select content in this version exposes role="menu" / role="listbox",
 * not data-radix-dropdown-menu-content / data-radix-select-content.
 */
const NESTED_OVERLAY_SELECTOR = [
  "[data-radix-dialog-content]",
  "[data-radix-dialog-overlay]",
  '[role="menu"]',
  '[role="listbox"]',
].join(",");

function elementFromEventTarget(target: EventTarget | null): Element | null {
  if (!target || typeof target !== "object") return null;
  const record = target as { closest?: unknown; parentElement?: Element | null };
  if (typeof record.closest === "function") return target as Element;
  return record.parentElement ?? null;
}

export function isNestedOverlayTarget(target: EventTarget | null): boolean {
  return Boolean(elementFromEventTarget(target)?.closest(NESTED_OVERLAY_SELECTOR));
}

export function preventPopoverDismissForNestedOverlay(event: {
  preventDefault: () => void;
  target: EventTarget | null;
}): void {
  if (isNestedOverlayTarget(event.target)) {
    event.preventDefault();
  }
}
