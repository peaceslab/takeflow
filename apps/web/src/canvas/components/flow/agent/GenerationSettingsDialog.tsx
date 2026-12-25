"use client";

import { useTranslations } from "next-intl";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@canvas/components/ui/dialog";
import { AgentScrollArea } from "./AgentScrollArea";
import { Button } from "@canvas/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@canvas/components/ui/select";
import { Input } from "@canvas/components/ui/input";
import { Switch } from "@canvas/components/ui/switch";
import type { AgentBootstrapModel, AgentConversation } from "@canvas/lib/api/agent/types";
import type { GenerationPreferenceMediaType } from "@canvas/lib/api/agent/client";
import type {
  GenerationParameterDefinition,
} from "@canvas/lib/api/agent/types";
import { useAgentGenerationPreferences } from "@canvas/hooks/agent/useAgentGenerationPreferences";
import {
  validateGenerationParameterValues,
  type ScalarValue,
} from "@canvas/lib/agent/generation-parameter-form";
import { staticParameterNameKey } from "@canvas/lib/agent/generation-parameter-field-ui";

function parseConversationModelParameters(
  model: AgentBootstrapModel,
  mediaType: GenerationPreferenceMediaType,
): GenerationParameterDefinition[] {
  const caps = (model.capabilities ?? {}) as Record<string, unknown>;
  if (caps.mediaParameterScope !== mediaType) return [];
  if (caps.complete !== true) return [];
  const params = caps.parameters;
  if (!Array.isArray(params)) return [];

  const out: GenerationParameterDefinition[] = [];
  for (const p of params) {
    if (!p || typeof p !== "object") continue;
    const r = p as Record<string, unknown>;
    const key = typeof r.key === "string" ? r.key : null;
    const label = typeof r.label === "string" ? r.label : null;
    const valueType = typeof r.valueType === "string" ? r.valueType : null;
    const required = Boolean(r.required);
    const rememberPolicy = typeof r.rememberPolicy === "string" ? r.rememberPolicy : null;
    if (!key || !label || !valueType || !rememberPolicy) continue;
    if (rememberPolicy !== "conversation_model") continue;

    if (valueType !== "enum" && valueType !== "number" && valueType !== "boolean") continue;

    const allowedValuesRaw = r.allowedValues;
    const allowedValues =
      valueType === "enum" && Array.isArray(allowedValuesRaw)
        ? allowedValuesRaw
            .map((a) => {
              if (!a || typeof a !== "object") return null;
              const ar = a as Record<string, unknown>;
              const v = ar.value;
              const l = ar.label;
              if (typeof l !== "string") return null;
              if (typeof v !== "string" && typeof v !== "number") return null;
              return { value: v, label: l };
            })
            .filter(Boolean) as Array<{ value: string | number; label: string }>
        : undefined;

    out.push({
      key,
      label,
      valueType,
      required,
      allowedValues,
      rememberPolicy: "conversation_model",
    });
  }
  return out;
}

export function GenerationSettingsDialog({
  open,
  onOpenChange,
  conversation,
  mediaType,
  model,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversation: AgentConversation | null;
  mediaType: GenerationPreferenceMediaType;
  model: AgentBootstrapModel | null;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const parameterLabel = (key: string, fallback: string) => {
    const messageKey = staticParameterNameKey(key);
    return messageKey ? tAgent(messageKey) : fallback;
  };
  const mediaLabel = mediaType === "video" ? t("tasks.video") : t("tasks.image");
  const conversationId = conversation?.id ?? null;
  const modelId = model?.modelId ?? null;
  const capabilityVersion = model?.capabilityVersion ?? null;

  const latestScopeRef = useRef<{ conversationId: string | null; modelId: string | null }>({
    conversationId,
    modelId,
  });
  useEffect(() => {
    latestScopeRef.current = { conversationId, modelId };
  }, [conversationId, modelId]);

  const definitions = useMemo(() => {
    if (!model) return [];
    return parseConversationModelParameters(model, mediaType);
  }, [model, mediaType]);

  const pref = useAgentGenerationPreferences({
    conversationId,
    modelId,
    capabilityVersion,
    mediaType,
  });

  const [values, setValues] = useState<Record<string, ScalarValue>>({});

  useEffect(() => {
    if (!open) return;
    if (!model || !conversationId || !modelId) return;

    if (pref.status.kind === "active") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setValues(pref.status.preference.parameters as Record<string, ScalarValue>);
      return;
    }

    // none / expired / model_unavailable => clear local values.
    // Skip the write when already empty, so an unstable status cannot drive a render loop.
    setValues((prev) => (Object.keys(prev).length === 0 ? prev : {}));
  }, [open, pref.status, conversationId, modelId, model]);

  const validation = useMemo(() => {
    return validateGenerationParameterValues(definitions, values);
  }, [definitions, values]);
  const sanitizedValues = validation.sanitizedValues;

  const capabilityUsable = Boolean(definitions.length && modelId && capabilityVersion);
  const canSave =
    open &&
    !pref.isLoading &&
    !pref.isFetching &&
    !pref.isSaving &&
    !pref.isClearing &&
    capabilityUsable &&
    pref.status.kind !== "model_unavailable" &&
    validation.valid &&
    Object.keys(validation.sanitizedValues).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && (pref.isSaving || pref.isClearing)) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-md flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="flex flex-row items-center space-y-0 border-b border-border px-4 py-3 pr-12">
          <DialogTitle className="text-base">{t("settings.title", { media: mediaLabel })}</DialogTitle>
        </DialogHeader>
        <AgentScrollArea className="min-h-0 flex-1 px-3 py-2">
          <div className="flex flex-col gap-2">
            <div className="rounded-md border border-border/60 bg-muted/20 p-2">
              <p className="text-xs font-medium text-foreground">
                {model?.displayName ?? t("settings.noModel", { media: mediaLabel })}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">{t("settings.currentOnly")}</p>
            </div>

            {pref.status.kind === "expired" ? (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-300">
                {t("settings.paramsUpdated")}
              </div>
            ) : null}

            {pref.status.kind === "model_unavailable" ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
                {t("settings.modelUnavailable")}
              </div>
            ) : null}

            {!capabilityUsable ? (
              <div className="rounded-md border border-destructive/20 bg-destructive/10 p-2 text-xs text-muted-foreground">
                {t("settings.prefsUnavailable")}
              </div>
            ) : null}

            {definitions.length ? (
              <div className="flex flex-col gap-2">
                {definitions.map((f) => (
                  <div key={f.key} className="rounded-md border border-border/60 p-2">
                    <p className="text-xs font-medium text-foreground">
                      {parameterLabel(f.key, f.label)}
                      {f.required ? <span className="ml-1 text-destructive">*</span> : null}
                    </p>

                    <div className="mt-2">
                      {f.valueType === "enum" ? (
                        <Select
                          disabled={Boolean(pref.isSaving || pref.isClearing || pref.status.kind === "model_unavailable")}
                          value={
                            Object.prototype.hasOwnProperty.call(sanitizedValues, f.key) &&
                            (typeof sanitizedValues[f.key] === "string" ||
                              typeof sanitizedValues[f.key] === "number")
                              ? String(sanitizedValues[f.key])
                              : ""
                          }
                          onValueChange={(v) => {
                            setValues((prev) => {
                              const next = { ...prev };
                              if (!v) {
                                delete next[f.key];
                                return next;
                              }
                              const found = f.allowedValues?.find((a) => String(a.value) === v);
                              if (found) next[f.key] = found.value;
                              else delete next[f.key];
                              return next;
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder={t("settings.unselected")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__" disabled>
                              {t("settings.unselected")}
                            </SelectItem>
                            {(f.allowedValues ?? []).map((a) => (
                              <SelectItem key={String(a.value)} value={String(a.value)}>
                                {a.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : f.valueType === "number" ? (
                        <Input
                          type="number"
                          disabled={Boolean(pref.isSaving || pref.isClearing || pref.status.kind === "model_unavailable")}
                          className="h-8 text-xs"
                          value={
                            Object.prototype.hasOwnProperty.call(sanitizedValues, f.key)
                              ? String(sanitizedValues[f.key])
                              : ""
                          }
                          placeholder={t("settings.placeholder")}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setValues((prev) => {
                              const next = { ...prev };
                              if (!raw) {
                                delete next[f.key];
                                return next;
                              }
                              const n = Number(raw);
                              if (!Number.isFinite(n)) return next;
                              next[f.key] = n;
                              return next;
                            });
                          }}
                        />
                      ) : f.valueType === "boolean" ? (
                        <div className="flex items-center gap-3 pt-1">
                          <Switch
                            disabled={Boolean(pref.isSaving || pref.isClearing || pref.status.kind === "model_unavailable")}
                            checked={
                              Object.prototype.hasOwnProperty.call(sanitizedValues, f.key)
                                ? Boolean(sanitizedValues[f.key])
                                : false
                            }
                            onCheckedChange={(v) => {
                              setValues((prev) => {
                                const next = { ...prev };
                                next[f.key] = Boolean(v);
                                return next;
                              });
                            }}
                            aria-label={`bool-${f.key}`}
                          />
                          {f.required ? (
                            <span className="text-[11px] text-muted-foreground">{t("settings.required")}</span>
                          ) : null}
                        </div>
                      ) : (
                        <p className="text-xs text-destructive">{t("settings.unknownType")}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
                {t("settings.unsupported", { media: mediaLabel })}
              </div>
            )}
          </div>
        </AgentScrollArea>

        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              !definitions.length ||
              pref.isLoading ||
              pref.isFetching ||
              pref.isSaving ||
              pref.isClearing ||
              pref.status.kind === "model_unavailable"
            }
            onClick={() => {
              void (async () => {
                if (!conversationId || !modelId) return;
                const reqScope = { conversationId, modelId };
                try {
                  const resScope = await pref.clear();
                  setValues({});
                  // Scope guard: only close when still on the same request scope.
                  const latest = latestScopeRef.current;
                  if (
                    latest.conversationId === reqScope.conversationId &&
                    latest.modelId === reqScope.modelId &&
                    resScope
                  ) {
                    onOpenChange(false);
                  }
                } catch {
                  // Hook already toasts; keep dialog open and keep current values.
                  return;
                }
              })();
            }}
          >
            {t("settings.clear")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSave}
            onClick={() => {
              void (async () => {
                if (!canSave) return;
                if (!conversationId || !modelId) return;
                try {
                  const reqScope = { conversationId, modelId };
                  const resScope = await pref.save(validation.sanitizedValues);
                  const latest = latestScopeRef.current;
                  if (latest.conversationId === reqScope.conversationId && latest.modelId === reqScope.modelId && resScope) {
                    onOpenChange(false);
                  }
                } catch {
                  // Hook already toasts; keep dialog open.
                  return;
                }
              })();
            }}
          >
            {t("save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

