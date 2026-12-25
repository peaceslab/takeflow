import type { ArkButtonState } from "@canvas/hooks/flow/node/resolveArkComplianceButtonState";
import type { DawnloadButtonState } from "@canvas/hooks/flow/node/resolveDawnloadComplianceButtonState";
import {
  ARK_COMPLIANCE_APPROVED_TOOLTIP,
  ARK_COMPLIANCE_FAILED_TOOLTIP,
  DAWNLOAD_COMPLIANCE_APPROVED_TOOLTIP,
  DAWNLOAD_COMPLIANCE_FAILED_TOOLTIP,
  DAWNLOAD_COMPLIANCE_REVIEWING_TOOLTIP,
} from "@canvas/components/flow/NodeTitleBar";

export type ComplianceChannelId = "ark" | "dawnload";
export type ComplianceChannelVisualState =
  | "idle"
  | "reviewing"
  | "approved"
  | "failed";

export interface ComplianceChannelMenuItem {
  id: ComplianceChannelId;
  label: string;
  tooltip: string;
  disabled: boolean;
  visualState: ComplianceChannelVisualState;
}

const ARK_IDLE_LABEL = "满血版合规验证";
const DAWNLOAD_IDLE_LABEL = "补贴版合规认证";
const ARK_IDLE_TOOLTIP = ARK_IDLE_LABEL;
const DAWNLOAD_IDLE_TOOLTIP = DAWNLOAD_IDLE_LABEL;

function mapChannel(
  id: ComplianceChannelId,
  state: ArkButtonState | DawnloadButtonState,
): ComplianceChannelMenuItem | null {
  if (state === "hidden") return null;
  const isArk = id === "ark";
  const visualState: ComplianceChannelVisualState =
    state === "reviewing" || state === "approved" || state === "failed"
      ? state
      : "idle";
  const disabled = state === "approved" || state === "reviewing";
  const label =
    state === "approved"
      ? isArk
        ? "满血版角色已合规"
        : "补贴版角色已认证"
      : state === "failed"
        ? isArk
          ? "满血版角色违规"
          : "补贴版角色认证失败"
        : isArk
          ? ARK_IDLE_LABEL
          : DAWNLOAD_IDLE_LABEL;
  const tooltip =
    state === "approved"
      ? isArk
        ? ARK_COMPLIANCE_APPROVED_TOOLTIP
        : DAWNLOAD_COMPLIANCE_APPROVED_TOOLTIP
      : state === "failed"
        ? isArk
          ? ARK_COMPLIANCE_FAILED_TOOLTIP
          : DAWNLOAD_COMPLIANCE_FAILED_TOOLTIP
        : state === "reviewing"
          ? isArk
            ? "满血版角色认证中"
            : DAWNLOAD_COMPLIANCE_REVIEWING_TOOLTIP
          : isArk
            ? ARK_IDLE_TOOLTIP
            : DAWNLOAD_IDLE_TOOLTIP;
  return { id, label, tooltip, disabled, visualState };
}

export function buildComplianceChannelMenuItems(input: {
  arkState: ArkButtonState;
  dawnloadState: DawnloadButtonState;
}): ComplianceChannelMenuItem[] {
  return [
    mapChannel("ark", input.arkState),
    mapChannel("dawnload", input.dawnloadState),
  ].filter((x): x is ComplianceChannelMenuItem => x != null);
}
