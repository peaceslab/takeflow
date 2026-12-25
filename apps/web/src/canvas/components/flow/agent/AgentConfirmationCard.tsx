"use client";

import { useTranslations } from "next-intl";
import { Button } from "@canvas/components/ui/button";
import type { ConfirmationRequiredPayload } from "@canvas/lib/api/agent";

export function AgentConfirmationCard({
  confirmation,
  disabled,
  onSelect,
}: {
  confirmation: ConfirmationRequiredPayload;
  disabled?: boolean;
  onSelect: (optionId: string) => void;
}) {
  const t = useTranslations("flow");
  const options = Array.isArray(confirmation.options) ? confirmation.options : [];

  return (
    <div className="rounded-lg border border-border bg-card p-3 text-sm shadow-sm">
      <p className="font-medium text-foreground">{confirmation.question}</p>
      {confirmation.actions && confirmation.actions.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1.5 text-muted-foreground">
          {confirmation.actions.map((a) => (
            <li key={a.actionId} className="rounded-md bg-muted/60 px-2 py-1.5 text-xs">
              <span className="font-medium text-foreground">{a.type}</span>
              {a.payloadSummary ? (
                <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words font-sans text-[11px] opacity-80">
                  {JSON.stringify(a.payloadSummary, null, 0)}
                </pre>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {options.map((opt) => {
          const optionId = String(opt.optionId ?? opt.id ?? "");
          if (!optionId) return null;
          return (
            <Button
              key={optionId}
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => onSelect(optionId)}
            >
              {opt.label}
            </Button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        {t("confirmNext")}
      </p>
    </div>
  );
}
