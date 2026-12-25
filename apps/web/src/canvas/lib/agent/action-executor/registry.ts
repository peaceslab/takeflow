import type { ActionHandler, AgentActionType } from "./types";

const handlers = new Map<string, ActionHandler>();

function key(type: string, version: string): string {
  return `${type}@${version}`;
}

export function registerActionHandler(handler: ActionHandler): void {
  const k = key(handler.type, handler.schemaVersion);
  if (handlers.has(k)) {
    throw new Error(`Duplicate Action handler registration: ${k}`);
  }
  handlers.set(k, handler);
}

export function getActionHandler(
  type: string,
  schemaVersion: string,
): ActionHandler | undefined {
  return handlers.get(key(type, schemaVersion));
}

export function listRegisteredActionTypes(): AgentActionType[] {
  return [...new Set([...handlers.values()].map((h) => h.type))];
}

export function isActionTypeSupported(type: string, schemaVersion: string): boolean {
  return handlers.has(key(type, schemaVersion));
}

/** Test helper */
export function clearActionRegistryForTests(): void {
  handlers.clear();
}
