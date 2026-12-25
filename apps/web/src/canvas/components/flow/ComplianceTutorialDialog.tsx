"use client";

import { useTranslations } from "next-intl";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Box,
  Clapperboard,
  MoveRight,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Checkbox } from "@canvas/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Separator } from "@canvas/components/ui/separator";
import type { ComplianceTutorialCloseAction } from "@canvas/lib/flow/complianceTutorialPlan";
import { cn } from "@canvas/lib/utils";

export interface ComplianceTutorialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClose: (input: {
    action: ComplianceTutorialCloseAction;
    dontShowAgain: boolean;
  }) => void;
}

const DIALOG_Z = "z-[200]";
const OVERLAY_Z = "z-[200]";
const DESIGN_WIDTH = 923;
const DESIGN_HEIGHT_FALLBACK = 856;
const VIEWPORT_MARGIN = 32;

function useDialogFitScale(open: boolean) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: DESIGN_HEIGHT_FALLBACK });

  useLayoutEffect(() => {
    if (!open) return;

    const update = () => {
      const el = contentRef.current;
      const contentHeight = el?.offsetHeight || DESIGN_HEIGHT_FALLBACK;
      const viewport = window.visualViewport;
      const maxW = (viewport?.width ?? window.innerWidth) - VIEWPORT_MARGIN;
      const maxH = (viewport?.height ?? window.innerHeight) - VIEWPORT_MARGIN;
      const nextScale = Math.min(1, maxW / DESIGN_WIDTH, maxH / contentHeight);
      setFit({
        scale: Number.isFinite(nextScale) && nextScale > 0 ? nextScale : 1,
        height: contentHeight,
      });
    };

    update();
    const observer = new ResizeObserver(update);
    if (contentRef.current) observer.observe(contentRef.current);
    const viewport = window.visualViewport;
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
    };
  }, [open]);

  return { contentRef, ...fit };
}

const FLOW_STEPS = [
  { icon: Box, captionKey: "complianceHelp.full", titleKey: "complianceHelp.pickModel" },
  { icon: ShieldCheck, captionKey: "complianceHelp.full", titleKey: "complianceHelp.channel" },
  { icon: Clapperboard, captionKey: "complianceHelp.action", titleKey: "complianceHelp.start" },
] as const;

const EXAMPLE_CARDS = [
  {
    src: "/images/flow/compliance-tutorial-allowed.png",
    altKey: "complianceHelp.allowAlt",
    titleKey: "complianceHelp.allow",
    descriptionKey: "complianceHelp.allowBody",
  },
  {
    src: "/images/flow/compliance-tutorial-prohibited.png",
    altKey: "complianceHelp.denyAlt",
    titleKey: "complianceHelp.deny",
    descriptionKey: "complianceHelp.denyBody",
  },
] as const;

export function ComplianceTutorialDialog({
  open,
  onOpenChange,
  onClose,
}: ComplianceTutorialDialogProps) {
  const { contentRef, scale, height } = useDialogFitScale(open);
  const t = useTranslations("flow");
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const leavingRef = useRef(false);
  const dontShowAgainRef = useRef(false);

  useEffect(() => {
    dontShowAgainRef.current = dontShowAgain;
  }, [dontShowAgain]);

  useEffect(() => {
    if (!open) return;
    leavingRef.current = false;
    queueMicrotask(() => {
      setDontShowAgain(false);
    });
  }, [open]);

  const leave = (action: ComplianceTutorialCloseAction) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    onClose({ action, dontShowAgain: dontShowAgainRef.current });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          leave("dismiss");
          return;
        }
        onOpenChange(true);
      }}
    >
      <DialogContent
        hideCloseButton
        overlayClassName={OVERLAY_Z}
        className={cn(
          DIALOG_Z,
          "gap-0 overflow-hidden rounded-2xl border-white/5 bg-[#141414] p-0 text-white shadow-2xl sm:rounded-2xl",
          "w-auto max-w-none",
        )}
        style={{
          width: DESIGN_WIDTH * scale,
          maxWidth: "none",
          height: height * scale,
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
          leave("dismiss");
        }}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          leave("dismiss");
        }}
      >
        <div
          ref={contentRef}
          className="relative origin-top-left px-7 pb-10 pt-6"
          style={{
            width: DESIGN_WIDTH,
            transform: `scale(${scale})`,
          }}
        >
          <div className="flex items-center gap-3 pr-12">
            <span className="flex size-[51px] items-center justify-center overflow-clip rounded-[5px] bg-[#d9d9d9]/[0.03]">
              <ShieldCheck
                className="size-[37px] text-[#CFCECE]"
                strokeWidth={2}
                aria-hidden
              />
            </span>
            <DialogTitle className="text-[25px] font-medium tracking-[1.5px] text-white">
              {t("complianceHelp.title")}
            </DialogTitle>
          </div>
          <DialogDescription className="sr-only">
            {t("complianceHelp.sr")}
          </DialogDescription>
          <button
            type="button"
            aria-label={t("close")}
            className="absolute right-5 top-[17px] flex size-10 items-center justify-center rounded-[10px] text-[#ccc] hover:bg-white/5"
            onClick={() => leave("dismiss")}
          >
            <X className="size-[15px]" strokeWidth={2} aria-hidden />
          </button>

          <Separator className="mt-4 bg-white/10" />

          <p className="mt-5 text-center text-xl font-light leading-6 text-[#ccc]">
            {t("complianceHelp.lead")}
          </p>

          <div className="mt-7 flex items-start justify-center">
            {FLOW_STEPS.map((step, index) => {
              const StepIcon = step.icon;
              return (
                <div key={step.titleKey} className="flex items-start">
                  {index > 0 ? (
                    <span className="mt-[22px] flex h-[35px] w-[105px] shrink-0 items-center justify-center text-[#366B8C]/70">
                      <MoveRight className="h-9 w-[105px]" strokeWidth={2} aria-hidden />
                    </span>
                  ) : null}
                  <div className="flex min-w-[168px] flex-col items-center text-center">
                    <span className="flex size-20 items-center justify-center overflow-clip rounded-[5px] bg-[#d9d9d9]/[0.03]">
                      <StepIcon
                        className="size-[58px] text-white"
                        strokeWidth={2}
                        aria-hidden
                      />
                    </span>
                    <p className="mt-2 whitespace-nowrap text-base font-light leading-6 text-white">
                      {t(step.captionKey)}
                    </p>
                    <p className="whitespace-nowrap text-xl font-light leading-6 text-white">
                      {t(step.titleKey)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-8 text-center text-lg font-light leading-[37px] text-white/70">
            {t("complianceHelp.note")}
          </p>

          <div className="mt-8 flex flex-wrap justify-center gap-x-[67px] gap-y-6">
            {EXAMPLE_CARDS.map((card) => (
              <figure key={card.titleKey} className="w-[324px] shrink-0">
                <div className="relative h-[187px] overflow-hidden rounded-lg border border-white/5">
                  <Image
                    src={card.src}
                    alt={t(card.altKey)}
                    fill
                    sizes="324px"
                    className="object-cover"
                    unoptimized
                  />
                </div>
                <figcaption className="mt-2 text-sm font-light leading-6 text-white">
                  <p className="font-bold">{t(card.titleKey)}</p>
                  <p>{t(card.descriptionKey)}</p>
                </figcaption>
              </figure>
            ))}
          </div>

          <div className="mt-14 flex flex-col">
            <div className="flex justify-center">
              <Button
                type="button"
                className="h-[50px] w-[168px] rounded-md bg-white text-2xl font-medium tracking-[1.2px] text-black hover:bg-white/90"
                onClick={() => leave("confirm")}
              >
                {t("complianceHelp.gotIt")}
              </Button>
            </div>
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-base font-medium text-[#f5fbff]">
              <Checkbox
                checked={dontShowAgain}
                onCheckedChange={(value) => setDontShowAgain(value === true)}
                className="size-[19px] rounded border-[#777] data-[state=checked]:border-white data-[state=checked]:bg-white data-[state=checked]:text-black"
              />
              {t("complianceHelp.dontShow")}
            </label>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
