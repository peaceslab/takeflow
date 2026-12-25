/**
 * Pick which conversation should stay selected after the list changes.
 * Returns the next id, or null to keep the current selection.
 */
export function nextActiveConversationId(input: {
  activeConversationId: string | null;
  listIds: string[];
  storedId: string | null;
  listFetching: boolean;
}): string | null {
  const { activeConversationId, listIds, storedId, listFetching } = input;

  if (activeConversationId && listIds.includes(activeConversationId)) {
    return activeConversationId;
  }

  // Newly created id is not in a stale list yet — do not bounce back.
  if (activeConversationId && listFetching) {
    return activeConversationId;
  }

  if (!listIds.length) {
    return activeConversationId && listFetching ? activeConversationId : null;
  }

  if (storedId && listIds.includes(storedId)) {
    return storedId;
  }
  return listIds[0] ?? null;
}
