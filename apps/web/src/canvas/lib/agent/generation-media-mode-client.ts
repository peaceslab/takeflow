import type {
  GenerationMediaMode,
  GenerationMediaRole,
  GenerationParameterAssetRoleAssignment,
  GenerationParameterAttachmentView,
} from "@canvas/lib/api/agent/types";

export function assignRolesForModeClient(
  mode: GenerationMediaMode,
  attachments: GenerationParameterAttachmentView[],
): GenerationParameterAttachmentView[] {
  const sorted = [...attachments].sort((a, b) => a.order - b.order);
  const images = sorted.filter((a) => a.mediaType === "image");
  const withRole = (
    item: GenerationParameterAttachmentView,
    role: GenerationMediaRole,
  ): GenerationParameterAttachmentView => ({ ...item, role });

  switch (mode) {
    case "text-to-image":
    case "text-to-video":
      return sorted.map((a) => ({ ...a, role: undefined }));
    case "image-to-image":
      return sorted.map((a) =>
        a.mediaType === "image" ? withRole(a, "reference_image") : a,
      );
    case "image-to-video": {
      // Single-image Provider-compat path only: first_frame is internal, last_frame is
      // never produced.
      const next: GenerationParameterAttachmentView[] = images.map((img) =>
        withRole(img, "first_frame"),
      );
      sorted
        .filter((a) => a.mediaType === "audio")
        .forEach((a) => next.push(withRole(a, "reference_audio")));
      return next.sort((a, b) => a.order - b.order);
    }
    case "multi-image-reference":
      return sorted.map((a) => {
        if (a.mediaType === "image") return withRole(a, "reference_image");
        if (a.mediaType === "video") return withRole(a, "reference_video");
        if (a.mediaType === "audio") return withRole(a, "reference_audio");
        return a;
      });
    case "video-to-video":
    case "video-extend":
      return sorted.map((a) => {
        if (a.mediaType === "video") return withRole(a, "reference_video");
        if (a.mediaType === "image") return withRole(a, "reference_image");
        if (a.mediaType === "audio") return withRole(a, "reference_audio");
        return a;
      });
    case "video-edit":
      return sorted.map((a) =>
        a.mediaType === "video" ? withRole(a, "input_video") : a,
      );
    default:
      return sorted;
  }
}

export function buildAssetRolesFromAttachments(
  attachments: GenerationParameterAttachmentView[],
): GenerationParameterAssetRoleAssignment[] {
  return attachments
    .filter((a): a is GenerationParameterAttachmentView & { role: GenerationMediaRole } =>
      Boolean(a.role),
    )
    .map((a) => ({ attachmentId: a.attachmentId, role: a.role }));
}
