export const CAPABILITY_PARAMETER_TEXT_MAX_CHARS = 2000;

export type CapabilityParameterInputKind = "choice" | "text" | "image_upload";

export type CapabilityParameterFieldLike = {
  fieldKey: string;
  required: boolean;
  inputKind?: CapabilityParameterInputKind;
  options: Array<{ optionId: string; kind: "preset" | "custom_input" }>;
};

export type CapabilityParameterAnswerDraft = {
  fieldKey: string;
  optionId?: string;
  customText?: string;
};

export function resolveCapabilityParameterInputKind(
  field: Pick<CapabilityParameterFieldLike, "inputKind" | "options">,
): CapabilityParameterInputKind {
  if (field.inputKind === "text") return "text";
  if (field.inputKind === "choice") return "choice";
  if (field.inputKind === "image_upload") return "image_upload";
  return field.options.length === 0 ? "text" : "choice";
}

export function isCapabilityParameterTextField(
  field: Pick<CapabilityParameterFieldLike, "inputKind" | "options">,
): boolean {
  const kind = resolveCapabilityParameterInputKind(field);
  return kind === "text" || kind === "image_upload";
}

export function isCapabilityParameterImageUploadField(
  field: Pick<CapabilityParameterFieldLike, "inputKind" | "options">,
): boolean {
  return resolveCapabilityParameterInputKind(field) === "image_upload";
}

export function isCapabilityParameterFieldSatisfied(
  field: CapabilityParameterFieldLike,
  answers: Record<string, CapabilityParameterAnswerDraft>,
): boolean {
  const answer = answers[field.fieldKey];
  if (!answer) return false;
  if (isCapabilityParameterTextField(field)) {
    return Boolean(String(answer.customText ?? "").trim());
  }
  const option = field.options.find((o) => o.optionId === answer.optionId);
  if (!option) return false;
  if (option.kind === "custom_input") {
    return Boolean(String(answer.customText ?? "").trim());
  }
  return true;
}

export function canSkipCapabilityParameterField(
  field: Pick<CapabilityParameterFieldLike, "required">,
  allowSkipOptional: boolean,
): boolean {
  return allowSkipOptional && !field.required;
}

export function isCapabilityParameterFieldDone(
  field: CapabilityParameterFieldLike,
  answers: Record<string, CapabilityParameterAnswerDraft>,
  skippedFieldKeys: ReadonlySet<string>,
  allowSkipOptional: boolean,
): boolean {
  if (isCapabilityParameterFieldSatisfied(field, answers)) return true;
  if (
    skippedFieldKeys.has(field.fieldKey) &&
    canSkipCapabilityParameterField(field, allowSkipOptional)
  ) {
    return true;
  }
  return false;
}

export function buildCapabilityParameterConfirmPayload(params: {
  fields: CapabilityParameterFieldLike[];
  answers: Record<string, CapabilityParameterAnswerDraft>;
  skippedKeys: ReadonlySet<string>;
  allowSkipOptional: boolean;
}): { answers: CapabilityParameterAnswerDraft[]; skippedFieldKeys: string[] } | null {
  const allDone = params.fields.every((field) =>
    isCapabilityParameterFieldDone(
      field,
      params.answers,
      params.skippedKeys,
      params.allowSkipOptional,
    ),
  );
  if (!allDone) return null;
  const answers = params.fields
    .filter((f) => params.answers[f.fieldKey] && !params.skippedKeys.has(f.fieldKey))
    .map((f) => {
      const draft = params.answers[f.fieldKey]!;
      if (isCapabilityParameterTextField(f)) {
        return {
          fieldKey: f.fieldKey,
          customText: String(draft.customText ?? "").trim(),
        };
      }
      return draft;
    });
  const skippedFieldKeys = params.fields
    .filter(
      (f) =>
        params.skippedKeys.has(f.fieldKey) &&
        canSkipCapabilityParameterField(f, params.allowSkipOptional),
    )
    .map((f) => f.fieldKey);
  return { answers, skippedFieldKeys };
}
