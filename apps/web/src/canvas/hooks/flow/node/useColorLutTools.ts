"use client";

import { useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useColorLuts } from "@canvas/hooks/api/useColorLuts";
import type { AddNodeAdjacentResult } from "@canvas/hooks/flow/useFlowAddNode";
import { createAsset } from "@canvas/lib/api/assets";
import type { ColorLutPreset } from "@canvas/lib/api/colorLuts";
import { getOssUploadUrl, uploadToOss } from "@canvas/lib/api/oss";
import { bindCanvasTools, canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import {
  CURVE_PRESETS,
  hasColorCurves,
  normalizeColorCurves,
  type ColorCurves,
  type CurveChannel,
  type CurvePoint,
  type CurvePresetId,
} from "@canvas/lib/flow/colorCurves";
import {
  DEFAULT_COLOR_GRADE_ADJUSTMENTS,
  clampColorGradeAdjustment,
  clampColorGradeAdjustments,
  hasColorGradeAdjustments,
  hasColorGradeChanges,
  type ColorGradeAdjustmentKey,
  type ColorGradeAdjustments,
  type ColorGradeParams,
  type ColorGradeRenderParams,
} from "@canvas/lib/flow/colorGrade";
import {
  ZERO_HSL_ADJUSTMENT,
  hasColorHslAdjustments,
  normalizeColorHsl,
  type ColorHsl,
  type HslAdjustmentKey,
  type HslBand,
} from "@canvas/lib/flow/colorHsl";
import {
  ZERO_COLOR_WHEEL,
  hasColorWheels,
  normalizeColorWheels,
  type ColorWheels,
  type WheelZone,
} from "@canvas/lib/flow/colorWheels";
import {
  COLOR_LUT_DEFAULT_INTENSITY,
  COLOR_LUT_INLINE_PRESET_COUNT,
  COLOR_LUT_RESULT_NODE_TYPE,
  buildColorLutAssetPayload,
  buildInlineColorLutPresets,
  clampColorLutIntensity,
  createColorLutResultNodeData,
  formatColorGradeNodeName,
  resolveColorLutErrorMessage,
  resolveColorLutImageExportFormat,
  resolveColorLutName,
  resolveColorLutVideoLimitError,
  resolveReEditPreset,
  type ColorGradeReEditParams,
  type ColorLutImageExportFormat,
  type ColorLutMediaKind,
} from "@canvas/lib/flow/colorLut";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import { rollbackFlushedToolNodes } from "@canvas/lib/flow/flowStructuralCommands";
import { flushToolCreatedNodes, patchToolNodeData } from "@canvas/lib/flow/toolTaskBind";
import { applyLutToImageUrl } from "@canvas/lib/lut/applyLutToImage";
import { IDENTITY_LUT } from "@canvas/lib/lut/identityLut";
import { lutCache } from "@canvas/lib/lut/lutCache";
import { isWebGL2Supported } from "@canvas/lib/lut/lutRenderer";
import type { CubeLut } from "@canvas/lib/lut/parseCube";
import {
  applyLutToVideoBlob,
  isColorLutVideoSupported,
} from "@canvas/lib/media/applyLutToVideoMediabunny";
import { downloadVideoClipSourceBlob } from "@canvas/lib/media/trimVideoMediabunny";
import { serializeMediaResult } from "@canvas/lib/result-parser";
import { useColorLutJobStore } from "@canvas/stores/colorLutJobStore";

type AddNodeAfter = (
  nodeId: string,
  nodeType: NodeType,
  options: { data: Record<string, unknown> },
) => AddNodeAdjacentResult | undefined;
type SetNodes = (updater: (nodes: Node[]) => Node[]) => void;
type SetEdges = (updater: (edges: Edge[]) => Edge[]) => void;
type UpdateSingleNode = (nodeId: string, updater: (node: Node) => Node) => (nodes: Node[]) => Node[];

export type ColorLutApplyStatus =
  | "completed"
  | "kept_without_asset"
  | "failed"
  | "rolled_back"
  | "cancelled";

export type ColorLutPanelTab = "presets" | "custom";

/** 预览对比方式。split 时主画面不跟悬停走，避免左右两格被悬停打乱。 */
export type ColorLutCompareMode = "line" | "diag" | "single" | "split";

export type OrchestrateColorLutApplyParams = {
  kind: ColorLutMediaKind;
  sourceId: string;
  sourceUrl: string;
  sourceAssetId?: string;
  sourceDuration?: number;
  projectId?: string;
  preset?: { id: string; name: string; lutUrl: string };
  intensity: number;
  adjustments?: ColorGradeAdjustments;
  wheels?: ColorWheels;
  curves?: ColorCurves;
  hsl?: ColorHsl;
  addNodeAfter: AddNodeAfter;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: SetNodes;
  setEdges: SetEdges;
  updateSingleNode: UpdateSingleNode;
  flushCommands?: () => Promise<void>;
  dropPendingForCreatedNodes?: (nodeIds: readonly string[]) => string[] | void;
  dispatchCommand?: (action: CanvasAction) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
  onResultNodeCreated?: (resultId: string) => void | Promise<void>;
  loadLut?: (presetId: string, url: string) => Promise<CubeLut>;
  renderImage?: (params: {
    url: string;
    lut: CubeLut;
    grade: ColorGradeRenderParams;
    format: ColorLutImageExportFormat;
  }) => Promise<{ blob: Blob; width: number; height: number }>;
  downloadVideo?: (url: string) => Promise<Blob>;
  renderVideo?: (params: {
    input: Blob;
    lut: CubeLut;
    grade: ColorGradeRenderParams;
    onProgress?: (progress: number) => void;
  }) => Promise<{ blob: Blob; width?: number; height?: number }>;
  upload?: (blob: Blob, fileName: string, mimeType: string) => Promise<{ publicUrl: string }>;
  createAssetRecord?: (
    payload: ReturnType<typeof buildColorLutAssetPayload>,
  ) => Promise<{ id: string }>;
  t?: CanvasToolsT;
};

async function uploadColorLutBlob(blob: Blob, fileName: string, mimeType: string) {
  const file = new File([blob], fileName, { type: mimeType });
  const { url, headers, publicUrl } = await getOssUploadUrl(fileName, mimeType);
  await uploadToOss(file, url, headers);
  return { publicUrl };
}

export async function orchestrateColorLutApply(
  params: OrchestrateColorLutApplyParams,
): Promise<{ status: ColorLutApplyStatus; errorMessage?: string }> {
  const {
    kind,
    sourceId,
    sourceUrl,
    preset,
    t,
    getNodes,
    getEdges,
    loadLut = (id, url) => lutCache.load(id, url),
    renderImage = applyLutToImageUrl,
    downloadVideo = downloadVideoClipSourceBlob,
    renderVideo = applyLutToVideoBlob,
    upload = uploadColorLutBlob,
    createAssetRecord = (payload) => createAsset(payload),
  } = params;
  const intensity = clampColorLutIntensity(params.intensity);
  const jobs = useColorLutJobStore.getState();

  const adjustments = clampColorGradeAdjustments(params.adjustments);
  const wheels = normalizeColorWheels(params.wheels);
  const curves = normalizeColorCurves(params.curves);
  const hsl = normalizeColorHsl(params.hsl);
  const hasAdjustments = hasColorGradeChanges({ adjustments, wheels, curves, hsl });
  if (!preset && !hasAdjustments) throw new Error("COLOR_LUT_NOTHING_TO_APPLY");
  const grade: ColorGradeRenderParams = {
    intensity,
    adjustments,
    ...(wheels ? { wheels } : {}),
    ...(curves ? { curves } : {}),
    ...(hsl ? { hsl } : {}),
  };

  const lut = preset ? await loadLut(preset.id, preset.lutUrl) : IDENTITY_LUT;

  const duration = kind === "video" ? params.sourceDuration : undefined;
  const colorGradeParams: ColorGradeParams = {
    ...(preset ? { lut: { id: preset.id, name: preset.name } } : {}),
    intensity,
    adjustments,
    ...(wheels ? { wheels } : {}),
    ...(curves ? { curves } : {}),
    ...(hsl ? { hsl } : {}),
    source: {
      url: sourceUrl,
      ...(params.sourceAssetId ? { assetId: params.sourceAssetId } : {}),
      ...(typeof duration === "number" ? { duration } : {}),
    },
  };
  const added = params.addNodeAfter(sourceId, COLOR_LUT_RESULT_NODE_TYPE[kind], {
    data: createColorLutResultNodeData(
      formatColorGradeNodeName({ lutName: preset?.name, intensity, hasAdjustments }, t),
      colorGradeParams,
    ),
  });
  if (!added) throw new Error("COLOR_LUT_NO_RESULT_NODE");
  const resultId = added.nodeId;

  const rollback = () =>
    rollbackFlushedToolNodes({
      submitOperation: params.submitOperation,
      projectId: params.projectId,
      nodeIds: [resultId],
      getNodes,
      getEdges,
    });

  // 必须在任何 await 之前上锁：flush 会让出事件循环，结果节点此时挂载，
  // 它会把「pending + 无锁」当成刷新残留标失败。
  if (!jobs.begin(sourceId, resultId)) {
    await rollback();
    throw new Error("COLOR_LUT_BUSY");
  }

  const patch = (data: Record<string, unknown>) =>
    patchToolNodeData({
      dispatchCommand: params.dispatchCommand,
      projectId: params.projectId,
      nodeId: resultId,
      data,
      setNodes: params.setNodes,
      updateSingleNode: params.updateSingleNode,
    });
  const resultExists = () => getNodes().some((node) => node.id === resultId);
  const writeCompleted = (url: string, assetId?: string) =>
    patch({
      result: serializeMediaResult([
        { url, ...(assetId ? { assetId } : {}), ...(typeof duration === "number" ? { duration } : {}) },
      ]),
      status: "completed",
    });

  let stage: "process" | "asset" = "process";
  let publicUrl = "";

  try {
    const flushed = await flushToolCreatedNodes({
      t,
      flushCommands: params.flushCommands,
      dropPendingForCreatedNodes: params.dropPendingForCreatedNodes,
      createdNodeIds: [resultId],
      getNodes,
      getEdges,
      setNodes: params.setNodes,
      setEdges: params.setEdges,
    });
    if (!flushed) {
      if (!resultExists()) return { status: "rolled_back" };
      // Create 所在批次可能已落库、只是后续批次失败，本地节点被保留，需要撤掉服务端节点。
      const rolledBack = await rollback().catch(() => false);
      if (rolledBack) return { status: "rolled_back" };
      const errorMessage = canvasText(t, "colorLut.failed", "调色失败，请重试");
      if (resultExists()) patch({ status: "failed", error: errorMessage });
      return { status: "failed", errorMessage };
    }

    let blob: Blob;
    let fileName: string;
    let mimeType: string;
    let width: number | undefined;
    let height: number | undefined;

    if (kind === "image") {
      const format = resolveColorLutImageExportFormat(sourceUrl);
      const rendered = await renderImage({ url: sourceUrl, lut, grade, format });
      blob = rendered.blob;
      width = rendered.width;
      height = rendered.height;
      mimeType = format.mimeType;
      fileName = `color_lut_${Date.now()}.${format.extension}`;
    } else {
      const source = await downloadVideo(sourceUrl);
      if (!resultExists()) return { status: "cancelled" };
      const rendered = await renderVideo({
        input: source,
        lut,
        grade,
        onProgress: (progress) => useColorLutJobStore.getState().setProgress(resultId, progress),
      });
      blob = rendered.blob;
      width = rendered.width;
      height = rendered.height;
      mimeType = blob.type || "video/mp4";
      fileName = `color_lut_${Date.now()}.mp4`;
    }

    if (!resultExists()) return { status: "cancelled" };

    const uploaded = await upload(blob, fileName, mimeType);
    publicUrl = uploaded.publicUrl;
    stage = "asset";

    const asset = await createAssetRecord(
      buildColorLutAssetPayload({
        kind,
        fileName,
        publicUrl,
        fileSize: blob.size,
        projectId: params.projectId,
        inputAssetId: params.sourceAssetId,
        width,
        height,
        duration,
      }),
    );
    writeCompleted(publicUrl, asset.id);
    await params.onResultNodeCreated?.(resultId);
    return { status: "completed" };
  } catch (error) {
    if (stage === "asset") {
      if (!resultExists()) return { status: "cancelled" };
      writeCompleted(publicUrl);
      await params.onResultNodeCreated?.(resultId);
      return { status: "kept_without_asset" };
    }
    console.error("[colorLut] apply failed", error);
    const errorMessage = resolveColorLutErrorMessage(error, t);
    if (resultExists()) {
      patch({ status: "failed", error: errorMessage });
    }
    return { status: "failed", errorMessage };
  } finally {
    useColorLutJobStore.getState().end(sourceId, resultId);
  }
}

export interface ColorLutSourceMedia {
  url: string;
  assetId?: string;
  duration?: number;
}

export interface UseColorLutToolsParams {
  nodeId: string;
  kind: ColorLutMediaKind;
  selected: boolean;
  projectId?: string;
  mediaObjects: ColorLutSourceMedia[];
  addNodeAfter: AddNodeAfter;
  setNodes: SetNodes;
  setEdges: SetEdges;
  updateSingleNode: UpdateSingleNode;
  getSourceMediaSize?: () => { width: number; height: number } | null;
}

type ColorGradeReEditSession = {
  source: ColorLutSourceMedia;
  pendingPresetId: string | null;
  presetRemoved: boolean;
};

export function useColorLutTools({
  nodeId,
  kind,
  selected,
  projectId,
  mediaObjects,
  addNodeAfter,
  setNodes,
  setEdges,
  updateSingleNode,
  getSourceMediaSize,
}: UseColorLutToolsParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const locale = useLocale();
  const { flushCommands, dropPendingForCreatedNodes, dispatchCommand, submitOperation } =
    useFlowContext();
  const { getNodes, getEdges, fitView } = useReactFlow();
  const nodeSource = mediaObjects[0];

  const [isColorLutMode, setIsColorLutMode] = useState(false);
  const [reEdit, setReEdit] = useState<ColorGradeReEditSession | null>(null);
  const isActive = isColorLutMode || reEdit !== null;
  const source = reEdit ? reEdit.source : nodeSource;
  const pendingPresetId = reEdit?.pendingPresetId ?? null;
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [advancedStartTime, setAdvancedStartTime] = useState(0);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [pinnedPresetId, setPinnedPresetId] = useState<string | null>(null);
  const [intensity, setIntensityState] = useState(COLOR_LUT_DEFAULT_INTENSITY);
  const intensityRef = useRef(COLOR_LUT_DEFAULT_INTENSITY);
  const intensityFrameRef = useRef(0);
  const [activeTab, setActiveTab] = useState<ColorLutPanelTab>("presets");
  const [adjustments, setAdjustments] = useState<ColorGradeAdjustments>(
    DEFAULT_COLOR_GRADE_ADJUSTMENTS,
  );
  const [wheels, setWheels] = useState<ColorWheels | undefined>(undefined);
  const [curves, setCurves] = useState<ColorCurves | undefined>(undefined);
  const [hsl, setHsl] = useState<ColorHsl | undefined>(undefined);
  const hasAdjustments = hasColorGradeAdjustments(adjustments);
  const hasWheels = hasColorWheels(wheels);
  const hasCurves = hasColorCurves(curves);
  const hasHsl = hasColorHslAdjustments(hsl);
  const hasChanges = hasAdjustments || hasWheels || hasCurves || hasHsl;
  const [isComparing, setComparing] = useState(false);
  const [compareMode, setCompareMode] = useState<ColorLutCompareMode>("line");
  const [previewResetEpoch, setPreviewResetEpoch] = useState(0);
  const [preview, setPreview] = useState<{ id: string; url: string; lut: CubeLut } | null>(null);
  const previewGrade = useMemo<ColorGradeRenderParams>(
    () => ({
      intensity,
      adjustments,
      ...(wheels ? { wheels } : {}),
      ...(curves ? { curves } : {}),
      ...(hsl ? { hsl } : {}),
    }),
    [adjustments, curves, hsl, intensity, wheels],
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const isDialogOpenRef = useRef(false);
  useLayoutEffect(() => {
    isDialogOpenRef.current = isDialogOpen;
  }, [isDialogOpen]);
  const isAdvancedOpenRef = useRef(false);
  useLayoutEffect(() => {
    isAdvancedOpenRef.current = isAdvancedOpen;
  }, [isAdvancedOpen]);

  const isJobRunning = useColorLutJobStore((state) => Boolean(state.resultBySourceId[nodeId]));
  const presetsQuery = useColorLuts(isActive);
  const presets = useMemo(() => presetsQuery.data?.presets ?? [], [presetsQuery.data]);
  const categories = useMemo(
    () => presetsQuery.data?.categories ?? [],
    [presetsQuery.data],
  );
  const presetsStatus: "loading" | "error" | "ready" = presetsQuery.isError
    ? "error"
    : presetsQuery.isLoading
      ? "loading"
      : "ready";
  const { refetch: refetchPresets, isSuccess: presetsLoaded } = presetsQuery;
  const retryPresets = useCallback(() => {
    void refetchPresets();
  }, [refetchPresets]);
  const selectedPreset = presets.find((preset) => preset.id === selectedPresetId) ?? null;
  const inlinePresets = useMemo(
    () => buildInlineColorLutPresets(presets, pinnedPresetId, COLOR_LUT_INLINE_PRESET_COUNT),
    [presets, pinnedPresetId],
  );

  const unsupportedHint = useMemo(() => {
    if (!isWebGL2Supported()) return tTools("colorLut.webglUnsupported");
    if (kind === "video" && !isColorLutVideoSupported()) return tTools("colorLut.videoUnsupported");
    return null;
  }, [kind, tTools]);

  const resetControls = useCallback(() => {
    setIsColorLutMode(false);
    setReEdit(null);
    setIsDialogOpen(false);
    setIsAdvancedOpen(false);
    setAdvancedStartTime(0);
    setSelectedPresetId(null);
    setPinnedPresetId(null);
    setIntensityState(COLOR_LUT_DEFAULT_INTENSITY);
    setActiveTab("presets");
    setAdjustments(DEFAULT_COLOR_GRADE_ADJUSTMENTS);
    setWheels(undefined);
    setCurves(undefined);
    setHsl(undefined);
    setComparing(false);
    setCompareMode("line");
    setPreview(null);
  }, []);

  const close = useCallback(() => {
    window.cancelAnimationFrame(intensityFrameRef.current);
    intensityRef.current = COLOR_LUT_DEFAULT_INTENSITY;
    resetControls();
  }, [resetControls]);

  const ensureCanOpen = useCallback(
    (url: string | undefined) => {
      if (isSubmittingRef.current || isJobRunning) {
        toast.error(tTools("colorLut.busy"));
        return false;
      }
      if (unsupportedHint) {
        toast.error(unsupportedHint);
        return false;
      }
      if (!url) {
        toast.error(tTools("colorLut.noMedia"));
        return false;
      }
      return true;
    },
    [isJobRunning, tTools, unsupportedHint],
  );

  const open = useCallback(() => {
    if (!ensureCanOpen(nodeSource?.url)) return;
    setIsColorLutMode(true);
  }, [ensureCanOpen, nodeSource?.url]);

  const openReEdit = useCallback(
    (params: ColorGradeReEditParams) => {
      if (!ensureCanOpen(params.source.url)) return;
      close();
      const restoredIntensity = clampColorLutIntensity(params.intensity);
      intensityRef.current = restoredIntensity;
      setIntensityState(restoredIntensity);
      setAdjustments(params.adjustments);
      setWheels(params.wheels);
      setCurves(params.curves);
      setHsl(params.hsl);
      setReEdit({
        source: params.source,
        pendingPresetId: params.lut?.id ?? null,
        presetRemoved: false,
      });
      setIsAdvancedOpen(true);
    },
    [close, ensureCanOpen],
  );

  if (!selected && isActive) resetControls();
  useLayoutEffect(() => {
    if (selected) return;
    window.cancelAnimationFrame(intensityFrameRef.current);
    intensityRef.current = COLOR_LUT_DEFAULT_INTENSITY;
  }, [selected]);

  useEffect(() => {
    if (!isColorLutMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        isSubmittingRef.current ||
        isDialogOpenRef.current ||
        isAdvancedOpenRef.current
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [close, isColorLutMode]);

  if (pendingPresetId && presetsLoaded) {
    const restored = resolveReEditPreset(pendingPresetId, presets);
    setSelectedPresetId(restored.presetId);
    setPinnedPresetId(restored.presetId);
    setReEdit((prev) =>
      prev ? { ...prev, pendingPresetId: null, presetRemoved: restored.presetRemoved } : prev,
    );
  }

  const selectedLutUrl = selectedPreset?.lutUrl ?? null;
  const previewPresetName = selectedPreset ? resolveColorLutName(selectedPreset, locale) : null;
  const requestedId = isActive && selectedLutUrl ? selectedPresetId : null;
  const previewReadyId = preview?.url === selectedLutUrl ? preview.id : null;
  const loadingPresetId = requestedId !== previewReadyId ? requestedId : null;
  const previewStatus = !requestedId ? "idle" as const : loadingPresetId ? "loading" as const : "ready" as const;
  // Preserve the previous preview while a new LUT loads, but never apply it to another preset.
  const overlayLut = (requestedId && preview ? preview.lut : null) ?? (hasChanges ? IDENTITY_LUT : null);
  useEffect(() => {
    if (!requestedId || !selectedLutUrl) return;
    let cancelled = false;
    const requestId = requestedId;
    lutCache
      .load(requestId, selectedLutUrl)
      .then((lut) => {
        if (cancelled) return;
        setPreview({ id: requestId, url: selectedLutUrl, lut });
      })
      .catch(() => {
        if (cancelled) return;
        setPreview(null);
        setSelectedPresetId(null);
        toast.error(tTools("colorLut.lutLoadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [requestedId, selectedLutUrl, tTools]);

  const selectPreset = useCallback(
    (id: string | null) => {
      setSelectedPresetId(id);
      if (id === null && !hasChanges) setComparing(false);
    },
    [hasChanges],
  );

  const setIntensity = useCallback((value: number, animated = false) => {
    if (!animated) window.cancelAnimationFrame(intensityFrameRef.current);
    const next = clampColorLutIntensity(value);
    intensityRef.current = next;
    setIntensityState(next);
  }, []);
  const animateIntensity = useCallback(
    (to: number) => {
      window.cancelAnimationFrame(intensityFrameRef.current);
      const from = intensityRef.current;
      const target = clampColorLutIntensity(to);
      const started = performance.now();
      const step = (now: number) => {
        const progress = Math.min(1, (now - started) / 380);
        const eased = 1 - (1 - progress) ** 3;
        setIntensity(from + (target - from) * eased, true);
        if (progress < 1) intensityFrameRef.current = window.requestAnimationFrame(step);
      };
      intensityFrameRef.current = window.requestAnimationFrame(step);
    },
    [setIntensity],
  );
  useEffect(() => () => window.cancelAnimationFrame(intensityFrameRef.current), []);
  const resetLook = useCallback(() => {
    setSelectedPresetId(null);
    animateIntensity(1);
    setPreviewResetEpoch((epoch) => epoch + 1);
  }, [animateIntensity]);

  const setAdjustment = useCallback((key: ColorGradeAdjustmentKey, value: number) => {
    setAdjustments((prev) => ({ ...prev, [key]: clampColorGradeAdjustment(key, value) }));
  }, []);
  const resetAdjustment = useCallback((key: ColorGradeAdjustmentKey) => {
    setAdjustments((prev) => ({ ...prev, [key]: 0 }));
  }, []);
  const resetAdjustments = useCallback(() => {
    setAdjustments(DEFAULT_COLOR_GRADE_ADJUSTMENTS);
  }, []);

  const setWheelPoint = useCallback((zone: WheelZone, point: { x: number; y: number }) => {
    setWheels((prev) =>
      normalizeColorWheels({
        ...prev,
        [zone]: { ...ZERO_COLOR_WHEEL, ...prev?.[zone], x: point.x, y: point.y },
      }),
    );
  }, []);
  const setWheelLuma = useCallback((zone: WheelZone, value: number) => {
    setWheels((prev) =>
      normalizeColorWheels({ ...prev, [zone]: { ...ZERO_COLOR_WHEEL, ...prev?.[zone], luma: value } }),
    );
  }, []);
  const resetWheel = useCallback((zone: WheelZone) => {
    setWheels((prev) => normalizeColorWheels({ ...prev, [zone]: undefined }));
  }, []);

  const setCurve = useCallback((channel: CurveChannel, points: readonly CurvePoint[]) => {
    setCurves((prev) => normalizeColorCurves({ ...prev, [channel]: points }));
  }, []);
  const resetCurve = useCallback((channel: CurveChannel) => {
    setCurves((prev) => normalizeColorCurves({ ...prev, [channel]: undefined }));
  }, []);
  const applyCurvePreset = useCallback(
    (id: CurvePresetId) => setCurve("master", CURVE_PRESETS[id]),
    [setCurve],
  );
  const setHslValue = useCallback((band: HslBand, key: HslAdjustmentKey, value: number) => {
    setHsl((prev) =>
      normalizeColorHsl({
        ...prev,
        [band]: { ...ZERO_HSL_ADJUSTMENT, ...prev?.[band], [key]: value },
      }),
    );
  }, []);
  const resetHsl = useCallback(() => setHsl(undefined), []);
  const resetAllGrade = useCallback(() => {
    setAdjustments(DEFAULT_COLOR_GRADE_ADJUSTMENTS);
    setWheels(undefined);
    setCurves(undefined);
    setHsl(undefined);
  }, []);

  const canApply =
    !isSubmitting &&
    !pendingPresetId &&
    (selectedPresetId ? Boolean(selectedPreset) && previewReadyId === selectedPresetId : hasChanges);
  const canCompare = overlayLut !== null;

  if (!canCompare && isComparing) setComparing(false);

  const openDialog = useCallback(() => setIsDialogOpen(true), []);
  const closeDialog = useCallback(() => setIsDialogOpen(false), []);
  const confirmDialog = useCallback((id: string) => {
    setPinnedPresetId(id);
    setSelectedPresetId(id);
    setIsDialogOpen(false);
  }, []);

  const openAdvanced = useCallback(
    (startTime = 0) => {
      if (!isColorLutMode) return;
      setAdvancedStartTime(Number.isFinite(startTime) ? Math.max(0, startTime) : 0);
      setIsAdvancedOpen(true);
    },
    [isColorLutMode],
  );
  const closeAdvanced = useCallback(() => {
    if (isSubmittingRef.current) return;
    if (reEdit) {
      close();
      return;
    }
    setIsAdvancedOpen(false);
    setIsDialogOpen(false);
    setComparing(false);
  }, [close, reEdit]);
  const handleAdvancedSourceError = useCallback(() => {
    if (!reEdit) return;
    toast.error(tTools("colorLut.sourceUnavailable"));
    close();
  }, [close, reEdit, tTools]);

  const submit = useCallback(async () => {
    if (isSubmittingRef.current || isJobRunning) {
      toast.error(tTools("colorLut.busy"));
      return;
    }
    if (!canApply || !source?.url) return;
    if (unsupportedHint) {
      toast.error(unsupportedHint);
      return;
    }
    if (kind === "video") {
      const size = getSourceMediaSize?.() ?? null;
      const limit = resolveColorLutVideoLimitError({
        duration: source.duration,
        width: size?.width,
        height: size?.height,
      });
      if (limit === "duration") {
        toast.error(tTools("colorLut.videoTooLong"));
        return;
      }
      if (limit === "resolution") {
        toast.error(tTools("colorLut.videoTooLarge"));
        return;
      }
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const outcome = await orchestrateColorLutApply({
        kind,
        sourceId: nodeId,
        sourceUrl: source.url,
        sourceAssetId: source.assetId,
        sourceDuration: source.duration,
        projectId,
        preset: selectedPreset
          ? {
              id: selectedPreset.id,
              name: resolveColorLutName(selectedPreset, locale),
              lutUrl: selectedPreset.lutUrl,
            }
          : undefined,
        intensity,
        adjustments,
        wheels,
        curves,
        hsl,
        addNodeAfter,
        getNodes,
        getEdges,
        setNodes,
        setEdges,
        updateSingleNode,
        flushCommands,
        dropPendingForCreatedNodes,
        dispatchCommand,
        submitOperation,
        t: tTools,
        onResultNodeCreated: (resultId) => {
          close();
          window.setTimeout(() => {
            fitView({ nodes: [{ id: resultId }], padding: 0.2, duration: 300 });
          }, 100);
        },
      });
      if (outcome.status === "completed") toast.success(tTools("colorLut.done"));
      if (outcome.status === "kept_without_asset") toast.warning(tTools("colorLut.assetRecordFailed"));
      if (outcome.status === "failed") toast.error(outcome.errorMessage ?? tTools("colorLut.failed"));
    } catch (error) {
      console.error("[colorLut] submit failed", error);
      toast.error(resolveColorLutErrorMessage(error, tTools));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [
    addNodeAfter,
    adjustments,
    canApply,
    close,
    curves,
    dispatchCommand,
    dropPendingForCreatedNodes,
    fitView,
    flushCommands,
    getEdges,
    getNodes,
    getSourceMediaSize,
    hsl,
    intensity,
    isJobRunning,
    kind,
    locale,
    nodeId,
    projectId,
    selectedPreset,
    setEdges,
    setNodes,
    source,
    submitOperation,
    tTools,
    unsupportedHint,
    updateSingleNode,
    wheels,
  ]);

  return {
    kind,
    isColorLutMode,
    isReEdit: reEdit !== null,
    reEditPresetRemoved: reEdit?.presetRemoved ?? false,
    previewSource: source ?? null,
    isDialogOpen,
    isAdvancedOpen,
    advancedStartTime,
    presets,
    categories,
    inlinePresets,
    presetsStatus,
    selectedPresetId,
    selectedPreset: selectedPreset as ColorLutPreset | null,
    intensity,
    previewGrade,
    previewLut: overlayLut,
    previewPresetName,
    previewStatus,
    loadingPresetId,
    compareMode,
    setCompareMode,
    isHoverPreview: false,
    previewResetEpoch,
    isComparing,
    isSubmitting,
    activeTab,
    setActiveTab,
    adjustments,
    hasAdjustments,
    wheels,
    curves,
    hsl,
    hasCurves,
    hasHsl,
    hasWheels,
    hasAdvancedChanges: hasWheels || hasCurves || hasHsl,
    hasChanges,
    setAdjustment,
    resetAdjustment,
    resetAdjustments,
    setWheelPoint,
    setWheelLuma,
    resetWheel,
    setCurve,
    resetCurve,
    applyCurvePreset,
    setHslValue,
    resetHsl,
    resetAllGrade,
    canApply,
    canCompare,
    isBusy: isSubmitting || isJobRunning,
    unsupportedHint,
    open,
    close,
    openReEdit,
    openAdvanced,
    closeAdvanced,
    handleAdvancedSourceError,
    selectPreset,
    setIntensity,
    animateIntensity,
    resetLook,
    setComparing,
    openDialog,
    closeDialog,
    confirmDialog,
    retryPresets,
    submit,
  };
}

export type ColorLutTool = ReturnType<typeof useColorLutTools>;
