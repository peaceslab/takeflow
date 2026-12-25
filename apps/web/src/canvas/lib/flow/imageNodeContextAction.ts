export const IMAGE_NODE_CONTEXT_ACTION_EVENT = "takeflow:image-node-context-action";

export type ImageNodeContextAction = "setCover" | "createAsset";

export function isImageContextNode(
  node: { type?: string; data?: Record<string, unknown> } | undefined,
): boolean {
  if (!node) return false;
  if (node.type === "imageNode" || node.type === "processedImageNode") return true;
  if (node.type !== "uploadNode") return false;
  const uploaded = node.data?.uploadedFileType;
  return uploaded == null || uploaded === "image";
}

export function dispatchImageNodeContextAction(
  nodeId: string,
  action: ImageNodeContextAction,
) {
  window.dispatchEvent(
    new CustomEvent(IMAGE_NODE_CONTEXT_ACTION_EVENT, {
      detail: { nodeId, action },
    }),
  );
}
