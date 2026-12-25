"use client";

import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Card } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";
import { FlowModelPicker } from "@canvas/components/flow/FlowModelPicker";
import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";

type ReversePromptPanelProps = {
  open: boolean;
  provider: string;
  onProviderChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  loading?: boolean;
};

export function ReversePromptPanel({
  open,
  provider,
  onProviderChange,
  onSubmit,
  onClose,
  loading = false,
}: ReversePromptPanelProps) {
  const t = useTranslations("flow");
  const followStyle = useCanvasNodeFollowStyle("top");
  const { providers } = useProvidersByType("text");

  if (!open) return null;

  return (
    <Card
      className="nodrag nopan nowheel prevent-zoom absolute left-1/2 top-full min-w-80 w-auto space-y-3 p-3 shadow-lg"
      style={{ zIndex: 1200, marginTop: belowNodeAnchorMargin("1rem"), ...followStyle }}
    >
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">{t("reverse.title")}</h4>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={onClose}
          aria-label={t("reverse.close")}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">{t("reverse.hint")}</p>

      <div className="flex items-center justify-between gap-2">
        <FlowModelPicker
          value={provider}
          options={providers}
          placeholder={t("reverse.pickModel")}
          disabled={loading}
          ariaLabel={t("reverse.model")}
          onChange={onProviderChange}
        />
        <FlowSubmitPill
          loading={loading}
          disabled={loading || !provider}
          onSubmit={onSubmit}
          submitTitle={t("reverse.submit")}
          ariaLabel={t("reverse.submit")}
        />
      </div>
    </Card>
  );
}
