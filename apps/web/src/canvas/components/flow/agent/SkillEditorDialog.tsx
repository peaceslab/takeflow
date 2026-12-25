"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@canvas/components/ui/badge";
import { Button } from "@canvas/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Input } from "@canvas/components/ui/input";
import { Label } from "@canvas/components/ui/label";
import { Textarea } from "@canvas/components/ui/textarea";
import { AgentApiError } from "@canvas/lib/api/agent";
import { createAgentSkill, updateAgentSkill } from "@canvas/lib/api/agent/client";
import type { AgentSkill } from "@canvas/lib/api/agent/types";
import {
  SKILL_LIMITS,
  draftToWriteInput,
  emptySkillDraft,
  skillFromApi,
  validateSkillDraftClient,
  type SkillEditorDraft,
} from "@canvas/lib/agent/skill-draft";

type FieldError = { field?: string; message: string };

export function SkillEditorDialog(props: Parameters<typeof SkillEditorDialogForm>[0]) {
  return props.open ? <SkillEditorDialogForm key={props.skill?.id} {...props} /> : null;
}

function SkillEditorDialogForm({
  open,
  onOpenChange,
  skill,
  readOnly,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  skill: AgentSkill | null;
  readOnly?: boolean;
  onSaved: (skill: AgentSkill) => void;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const showSkillDraftError = (message: string) => {
    if (message === "请填写技能名称") return tAgent("skillDraft.nameRequired");
    if (message === "请填写描述") return tAgent("skillDraft.descriptionRequired");
    if (message === "请填写指令") return tAgent("skillDraft.instructionsRequired");
    return message;
  };
  const showFieldError = (message: string | undefined) =>
    message ? showSkillDraftError(message) : undefined;
  const [draft, setDraft] = useState<SkillEditorDraft>(() => skill ? skillFromApi(skill) : emptySkillDraft());
  const [fieldErrors, setFieldErrors] = useState<FieldError[]>([]);
  const [saving, setSaving] = useState(false);

  const patch = (partial: Partial<SkillEditorDraft>) => {
    setDraft((d) => ({ ...d, ...partial }));
  };

  const handleOpenChange = (next: boolean) => {
    if (saving) return;
    onOpenChange(next);
  };

  const save = async () => {
    if (readOnly || saving) return;

    const clientErrors = validateSkillDraftClient(draft);
    if (clientErrors.length) {
      setFieldErrors(clientErrors);
      toast.error(
        clientErrors[0]?.message
          ? showSkillDraftError(clientErrors[0].message)
          : t("skillEditor.checkForm"),
      );
      return;
    }

    const body = draftToWriteInput(draft);
    setSaving(true);
    setFieldErrors([]);
    try {
      const saved = skill?.id
        ? await updateAgentSkill(skill.id, body)
        : await createAgentSkill(body);
      toast.success(skill?.id ? t("skillEditor.updated") : t("skillEditor.created"));
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof AgentApiError) {
        const details = err.details as { errors?: FieldError[] } | null;
        if (details?.errors?.length) setFieldErrors(details.errors);
        toast.error(err.message);
      } else {
        toast.error(err instanceof Error ? err.message : t("textNode.saveFailed"));
      }
    } finally {
      setSaving(false);
    }
  };

  const isCreate = !skill?.id;
  const isValid = validateSkillDraftClient(draft).length === 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        onPointerDownOutside={(e) => {
          if (saving) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (saving) e.preventDefault();
        }}
      >
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="flex items-center gap-2 text-base">
            {readOnly ? t("skillEditor.view") : isCreate ? t("skillEditor.createTitle") : t("skillEditor.editTitle")}
            {!readOnly && isCreate ? (
              <Badge variant="secondary" className="text-[10px] font-normal">
                {t("skillEditor.personal")}
              </Badge>
            ) : null}
          </DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <div className="flex flex-col gap-3">
            <Field label={t("skillEditor.name")} error={showFieldError(errorFor(fieldErrors, "name"))}>
              <Input
                value={draft.name}
                disabled={readOnly || saving}
                maxLength={SKILL_LIMITS.name}
                className="h-8 text-xs"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <Field label={t("skillEditor.description")} error={showFieldError(errorFor(fieldErrors, "description"))}>
              <Textarea
                value={draft.description}
                disabled={readOnly || saving}
                maxLength={SKILL_LIMITS.description}
                className="min-h-16 text-xs"
                onChange={(e) => patch({ description: e.target.value })}
              />
            </Field>
            <Field label={t("skillEditor.instructions")} error={showFieldError(errorFor(fieldErrors, "instructions"))}>
              <Textarea
                value={draft.instructions}
                disabled={readOnly || saving}
                maxLength={SKILL_LIMITS.instructions}
                className="min-h-32 text-xs"
                onChange={(e) => patch({ instructions: e.target.value })}
              />
            </Field>

            {skill?.manifestSummary?.length ? (
              <div className="flex flex-col gap-1.5">
                <Label className="text-[11px] font-medium text-muted-foreground">
                  {t("skillEditor.manifest")}
                </Label>
                <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border/70 bg-muted/20 p-2 text-[11px]">
                  {skill.manifestSummary.map((item) => (
                    <li
                      key={`${item.relativePath}:${item.contentHash}`}
                      className="flex items-start justify-between gap-2"
                    >
                      <span className="min-w-0 break-all text-foreground">{item.relativePath}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {item.mediaType} · {item.byteSize} B · {item.scanStatus}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {fieldErrors.length ? (
            <ul className="mt-3 space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">
              {fieldErrors.map((e, i) => (
                <li key={`${e.field ?? "e"}-${i}`}>
                  {e.field ? `${e.field}: ` : ""}
                  {showSkillDraftError(e.message)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border px-4 py-3">
          <Button type="button" variant="ghost" disabled={saving} onClick={() => handleOpenChange(false)}>
            {t("batch.cancel")}
          </Button>
          {!readOnly ? (
            <Button type="button" disabled={saving || !isValid} onClick={() => void save()}>
              {saving ? t("skillEditor.saving") : isCreate ? t("skillEditor.create") : t("save")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <Label className="text-[11px] font-medium text-muted-foreground">{label}</Label>
      {children}
      {error ? <span className="text-[10px] text-destructive">{error}</span> : null}
    </label>
  );
}

function errorFor(errors: FieldError[], field: string): string | undefined {
  return errors.find((e) => e.field === field || e.field?.startsWith(`${field}.`))?.message;
}
