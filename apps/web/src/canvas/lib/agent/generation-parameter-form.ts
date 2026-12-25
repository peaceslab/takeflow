import type {
  GenerationMediaMode,
  GenerationParameterAssetRoleAssignment,
  GenerationParameterAttachmentView,
  GenerationParameterDefinition,
  GenerationParameterFormId,
  GenerationParameterInterruptFormView,
  GenerationParameterValueSource,
} from "@canvas/lib/api/agent/types";
import {
  assignRolesForModeClient,
} from "@canvas/lib/agent/generation-media-mode-client";

export type GenerationParameterResumeIntent = "confirm" | "cancel";

export type ScalarValue = string | number | boolean;

export type PendingGenerationResumeSubmission = {
  conversationId: string;
  runId: string;
  interruptId: string;
  resumeIdempotencyKey: string;
  signature: string;
  intent: "confirm" | "cancel";
  values: Record<string, ScalarValue>;
  remember: boolean;
  selectedMode?: GenerationMediaMode;
  assetRoles?: GenerationParameterAssetRoleAssignment[];
  outcome: "submitting" | "unknown";
};

export type GenerationParameterValidationResult = {
  valid: boolean;
  sanitizedValues: Record<string, ScalarValue>;
  fieldErrors: Record<string, string>;
  missingRequiredKeys: string[];
};

export function valueSourceToFriendlyText(source: GenerationParameterValueSource): string {
  switch (source) {
    case "user_explicit":
      return "本次要求";
    case "conversation_preference":
      return "当前对话设置";
    case "unselected":
      return "请选择";
    default: {
      // Defensive: never throw UI.
      return "请选择";
    }
  }
}

export function makeStableResumeSignature(params: {
  interruptId: string;
  intent: GenerationParameterResumeIntent;
  remember: boolean;
  values: Record<string, ScalarValue>;
  selectedMode?: GenerationMediaMode;
  assetRoles?: GenerationParameterAssetRoleAssignment[];
}): string {
  const keys = Object.keys(params.values).sort();
  const ordered: Record<string, ScalarValue> = {};
  for (const k of keys) ordered[k] = params.values[k]!;
  const roleKeys = (params.assetRoles ?? [])
    .slice()
    .sort((a, b) => a.attachmentId.localeCompare(b.attachmentId));
  return JSON.stringify({
    interruptId: params.interruptId,
    intent: params.intent,
    remember: params.remember,
    values: ordered,
    selectedMode: params.selectedMode ?? null,
    assetRoles: roleKeys,
  });
}

/**
 * Resume body must echo Interrupt.formId (image vs video). Never hardcode image.
 */
export function buildGenerationParameterResumeResponse(params: {
  formId: GenerationParameterFormId;
  intent: GenerationParameterResumeIntent;
  values: Record<string, ScalarValue>;
  remember: boolean;
  selectedMode?: GenerationMediaMode;
  assetRoles?: GenerationParameterAssetRoleAssignment[];
}) {
  if (params.intent === "cancel") {
    return {
      kind: "form" as const,
      formId: params.formId,
      intent: "cancel" as const,
      values: {},
      remember: false,
    };
  }
  return {
    kind: "form" as const,
    formId: params.formId,
    intent: "confirm" as const,
    values: { ...params.values },
    remember: Boolean(params.remember),
    selectedMode: params.selectedMode,
    assetRoles: params.assetRoles,
  };
}

/** Explicit `true` only; missing/undefined is treated as false (optional mode pick). */
export function normalizeModeSelectionRequired(
  form: Pick<GenerationParameterInterruptFormView, "modeSelectionRequired">,
): boolean {
  return form.modeSelectionRequired === true;
}

export function resolveSelectedModeFromForm(
  form: GenerationParameterInterruptFormView,
  selectedMode?: GenerationMediaMode,
): GenerationMediaMode | undefined {
  return selectedMode ?? form.selectedMode ?? form.generationMode;
}

export function resolveAttachmentsWithMode(
  form: GenerationParameterInterruptFormView,
  selectedMode: GenerationMediaMode | undefined,
  attachments: GenerationParameterAttachmentView[],
): GenerationParameterAttachmentView[] {
  if (!selectedMode) return attachments;
  return assignRolesForModeClient(selectedMode, attachments);
}

export function isDefinedScalarValue(v: unknown): v is ScalarValue {
  return typeof v === "string" || typeof v === "number" || typeof v === "boolean";
}

export function filterValuesByCapabilityFields(params: {
  fields: GenerationParameterDefinition[];
  values: Record<string, ScalarValue>;
}): Record<string, ScalarValue> {
  const allowed = new Set(params.fields.map((f) => f.key));
  const out: Record<string, ScalarValue> = {};
  for (const [k, v] of Object.entries(params.values)) {
    if (!allowed.has(k)) continue;
    if (!isDefinedScalarValue(v)) continue;
    out[k] = v;
  }
  return out;
}

export function buildInitialSelectedValuesFromForm(form: GenerationParameterInterruptFormView): {
  values: Record<string, ScalarValue>;
  // Maintain only keys that exist in values to represent "unselected".
} {
  return {
    values: applyRequiredBooleanDefaults(form.fields, { ...form.values }),
  };
}

export function applyRequiredBooleanDefaults(
  fields: Array<Pick<GenerationParameterDefinition, 'key' | 'valueType' | 'required'>>,
  values: Record<string, ScalarValue>,
): Record<string, ScalarValue> {
  const next = { ...values };
  for (const field of fields) {
    if (field.valueType !== 'boolean' || !field.required) continue;
    if (!Object.prototype.hasOwnProperty.call(next, field.key)) {
      next[field.key] = false;
    }
  }
  return next;
}

function scalarFromUnknown(v: unknown): ScalarValue | undefined {
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return undefined;
}

/**
 * Fail-closed validator used by both:
 * - CapabilityParameterCard / generation resume mapping
 * - GenerationSettingsDialog save submission
 *
 * Rules (Task 16):
 * - only keys in `fields` are accepted
 * - enum must be present in allowedValues (strict)
 * - number must be finite
 * - boolean must be boolean
 * - required field must exist (key exists) and be valid
 * - unknown valueType / missing allowedValues fail-closed
 * - invalid/expired values are treated as "unselected" (key removed from sanitizedValues)
 */
export function validateGenerationParameterValues(
  fields: GenerationParameterDefinition[],
  submitted: Record<string, unknown>,
): GenerationParameterValidationResult {
  const allowedKeys = new Set(fields.map((f) => f.key));

  const sanitizedValues: Record<string, ScalarValue> = {};
  const fieldErrors: Record<string, string> = {};
  const missingRequiredKeys: string[] = [];

  for (const field of fields) {
    const rawHasKey = Object.prototype.hasOwnProperty.call(submitted, field.key);
    const rawValue = rawHasKey ? submitted[field.key] : undefined;

    const value = scalarFromUnknown(rawValue);

    const setError = (msg: string) => {
      fieldErrors[field.key] = msg;
    };

    if (field.valueType === "enum") {
      if (!field.allowedValues || field.allowedValues.length === 0) {
        if (field.required) missingRequiredKeys.push(field.key);
        if (rawHasKey) setError("请重新选择");
        continue;
      }

      if (!rawHasKey || value === undefined) {
        if (field.required) missingRequiredKeys.push(field.key);
        continue;
      }

      const found = field.allowedValues.find((a) => Object.is(a.value, value));
      if (!found) {
        // Treat invalid/stale enum as unselected.
        setError("请重新选择");
        if (field.required) missingRequiredKeys.push(field.key);
        continue;
      }

      sanitizedValues[field.key] = found.value;
      continue;
    }

    if (field.valueType === "number") {
      if (!rawHasKey || typeof value !== "number" || !Number.isFinite(value)) {
        if (field.required && (!rawHasKey || value === undefined)) missingRequiredKeys.push(field.key);
        if (rawHasKey) setError("请重新选择");
        continue;
      }
      sanitizedValues[field.key] = value;
      continue;
    }

    if (field.valueType === "boolean") {
      if (!rawHasKey || typeof value !== "boolean") {
        if (field.required && (!rawHasKey || value === undefined)) missingRequiredKeys.push(field.key);
        if (rawHasKey) setError("请重新选择");
        continue;
      }
      sanitizedValues[field.key] = value;
      continue;
    }

    // Unknown valueType fail-closed.
    setError("未知参数类型");
    if (field.required) missingRequiredKeys.push(field.key);
  }

  // Ignore extra keys not present in fields (fail-closed does NOT require hard-fail here).
  for (const key of Object.keys(submitted)) {
    if (!allowedKeys.has(key)) {
      // ignore silently; server remains authority
      void key;
    }
  }

  const valid = missingRequiredKeys.length === 0 && Object.keys(fieldErrors).length === 0;
  return { valid, sanitizedValues, fieldErrors, missingRequiredKeys };
}

/**
 * Decide whether a confirm/cancel click is allowed while a generation resume submission is frozen.
 * This is a fail-safe check:
 * - if there's a frozen submission for the same interrupt, only the same intent + same signature can retry
 * - otherwise, allow the caller to create a new resume submission
 */
export function decideGenerationResumeSubmission(params: {
  frozen: PendingGenerationResumeSubmission | null;
  interruptId: string;
  intent: "confirm" | "cancel";
  signature: string;
}): { kind: "ignore" } | { kind: "retry"; resumeIdempotencyKey: string } | { kind: "new" } {
  const { frozen, interruptId, intent, signature } = params;
  if (!frozen) return { kind: "new" };
  if (String(frozen.interruptId) !== String(interruptId)) return { kind: "new" };

  if (frozen.intent !== intent) return { kind: "ignore" };
  if (frozen.signature !== signature) return { kind: "ignore" };

  return { kind: "retry", resumeIdempotencyKey: frozen.resumeIdempotencyKey };
}

