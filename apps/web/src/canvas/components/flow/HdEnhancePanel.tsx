"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { X } from "lucide-react";
import { Card } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";
import { FlowModelPicker } from "@canvas/components/flow/FlowModelPicker";
import { FlowSubmitPill } from "@canvas/components/flow/FlowSubmitPill";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@canvas/components/ui/select";
import {
  HD_ENHANCE_MODELS,
  type HdEnhanceModel,
  type HdEnhanceResolution,
} from "@canvas/hooks/flow/node/useHdEnhanceTools";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { belowNodeAnchorMargin } from "@canvas/lib/flow/expandedResultLayout";


type HdEnhancePanelProps = {
  open: boolean;
  model: HdEnhanceModel;
  resolution: HdEnhanceResolution;
  onModelChange: (value: HdEnhanceModel) => void;
  onResolutionChange: (value: HdEnhanceResolution) => void;
  onSubmit: (provider: string) => void;
  onClose: () => void;
  loading?: boolean;
  preferredProvider?: string;
};

export function HdEnhancePanel({
  open,
  model,
  resolution,
  onModelChange,
  onResolutionChange,
  onSubmit,
  onClose,
  loading = false,
  preferredProvider,
}: HdEnhancePanelProps) {
  const t = useTranslations("flow");
  const followStyle = useCanvasNodeFollowStyle("top");
  const { providers } = useProvidersByType("image");
  const [chosenProvider, setProvider] = useState(preferredProvider ?? "");

  const provider = providers.find(item => item.id === chosenProvider)?.id
    ?? providers.find(item => item.id === preferredProvider)?.id
    ?? providers[0]?.id ?? "";

  if (!open) return null;

  return (
    <Card
      className="nodrag nopan nowheel prevent-zoom absolute left-1/2 top-full min-w-100 w-auto p-3 space-y-3 shadow-lg"
      style={{ zIndex: 1200, marginTop: belowNodeAnchorMargin("1rem"), ...followStyle }}
    >
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">{t("hd.title")}</h4>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={onClose}
          aria-label={t("hd.close")}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="space-y-2">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{t("hd.mode")}</p>
          <Select value={model} onValueChange={(value) => onModelChange(value as HdEnhanceModel)}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue placeholder={t("hd.placeholder")} />
            </SelectTrigger>
            <SelectContent>
              {HD_ENHANCE_MODELS.map((item) => (
                <SelectItem key={item} value={item} className="text-xs">
                  {t(item === "Standard V2" ? "hd.standard" : item === "Low Resolution V2" ? "hd.low" : item === "CGI" ? "hd.cgi" : item === "High Fidelity V2" ? "hd.fidelity" : "hd.text")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">{t("hd.size")}</p>
          <div className="grid grid-cols-2 gap-1">
            {(["2K", "4K"] as const).map((item) => (
              <Button
                key={item}
                type="button"
                variant="ghost"
                className={`h-8 text-xs ${
                  resolution === item ? "bg-accent text-accent-foreground hover:bg-accent" : ""
                }`}
                onClick={() => onResolutionChange(item)}
              >
                {item}
              </Button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("hd.hint")}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2">
          <FlowModelPicker
            value={provider}
            options={providers}
            placeholder={t("hd.pickModel")}
            disabled={loading}
            ariaLabel={t("hd.model")}
            onChange={setProvider}
          />
          <FlowSubmitPill
            loading={loading}
            disabled={loading || !provider}
            onSubmit={() => onSubmit(provider)}
          />
        </div>
      </div>
    </Card>
  );
}

