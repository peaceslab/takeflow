import { usePromptDraft } from "@canvas/hooks/flow/usePromptDraft";
import { useMemo, useEffect, useState, memo, useCallback, useRef } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import { Card } from "@canvas/components/ui/card";
import { Button } from "@canvas/components/ui/button";
import {
  NodeOperationPanel,
  type NodeConfigChangeMeta,
  type NodeOperationGenerateParams,
} from "@canvas/components/flow/NodeOperationPanel";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateAudio } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { useRegisterGroupRunDraft } from "@canvas/hooks/flow/useRegisterGroupRunDraft";
import { outcomeFromGenerateError } from "@canvas/lib/flow/groupRunLiveDraft";
import { estimateNodeFromSnapshot } from "@canvas/lib/flow/groupRunSubmit";
import { requireFlushBeforeBind } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import { dispatchGenerationTaskBind } from "@canvas/lib/flow/toCanvasCommands";
import { requestDeleteIncomingEdges } from "@canvas/lib/flow/flowStructuralCommands";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { failedGenerationNodePatch } from "@canvas/lib/flow/node-utils";
import { GENERATION_RESULT_LIMIT, isGenerationResultLimitReached } from "@canvas/lib/flow/generationResultLimit";
import { hasUnfilledPromptArgument } from "@canvas/lib/flow/promptSubmitGuard";
import {
  expandedMediaIdentity,
  loadDetachedResultPrompt,
  withoutExpandedMediaObject,
} from "@canvas/lib/flow/detachedResultPrompt";
import { toast } from "sonner";
import { buildPredecessorNodeOrderData, processPredecessorData } from "@canvas/lib/predecessor.utils";
import { formatPromptForAI, countRealChars } from "@canvas/lib/utils";
import { GenerationPlaceholder } from "@canvas/components/GenerationPlaceholder";
import { NodeResultCountBadge } from "@canvas/components/flow/NodeResultCountBadge";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import { NodeToolbar } from "@canvas/components/flow/NodeToolbar";
import { audioNodeToolbarLayout } from "@canvas/lib/flow/audioNodeToolbar";
import { AudioClipPanel } from "@canvas/components/flow/AudioClipPanel";
import { AudioAdjustPanel } from "@canvas/components/flow/AudioAdjustPanel";
import { useAudioNodeTools } from "@canvas/hooks/flow/node/useAudioNodeTools";
import { createUpdateSingleNode } from "@canvas/hooks/flow/node/useMediaNodeActions";
import { isAudioClipRangeValid } from "@canvas/lib/flow/audioClip";
import { MediaPreviewLightbox } from "@canvas/components/flow/MediaPreviewLightbox";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { useExpandedMediaPresence } from "@canvas/hooks/flow/useExpandedMediaPresence";
import {
  expandedBottomClearanceStyle,
  getExpandedResultFrameStyle,
} from "@canvas/lib/flow/expandedResultLayout";
import { usePersistNodeOperationDraft, useNodeOperationDraftOmitKeys } from "@canvas/hooks/flow/node/usePersistNodeOperationDraft";
import { useCommonNodeTools } from "@canvas/hooks/useCommonNodeTools";
import { usePreviewTools } from "@canvas/hooks/usePreviewTools";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { useTranslations } from "next-intl";
import { NODE_DEFAULT_WIDTH, NODE_DEFAULT_HEIGHT, getNodeTypeDefaultName } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import { CanvasMedia } from "@canvas/components/flow/CanvasMedia";
import { ViewportMediaGate } from "@canvas/components/flow/ViewportMediaGate";
import { useNodeGenerationState } from "@canvas/hooks/flow/node/useNodeGenerationState";
import { useNodeGenerateLoading } from "@canvas/hooks/flow/node/useNodeGenerateLoading";
import {
  getLastNodeConfig,
  pickInheritedProviderId,
  saveLastNodeConfig,
} from "@canvas/lib/flow/nodeConfigDefaults";
import { useFlowAddNodeFromContext, withToolCause } from "@canvas/hooks/flow/useFlowAddNode";
import { useFillMissingAudioDurations } from "@canvas/hooks/flow/node/useFillMissingAudioDurations";
import { ArrowUpRight, AudioLines } from "lucide-react";
import { NodeEmptyIcon } from "@canvas/components/flow/NodeEmptyIcon";
import {
  parseLipVoiceExt,
  type LipVoiceEmotionExt,
} from "@canvas/lib/lipVoiceEmotion";

export const AudioNode = memo(function AudioNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const {
    updateNode,
    projectId,
    isReadOnly,
    dispatchCommand,
    flushCommands,
    groupRuns,
  } = useFlowContext();
  const { getEdges, getNodes, setNodes, setEdges, deleteElements } = useReactFlow();
  const { addNode, addNodeAfter } = useFlowAddNodeFromContext();
  const toolAddNodeAfter = withToolCause(addNodeAfter);
  const updateSingleNode = useMemo(() => createUpdateSingleNode(), []);
  const { providers } = useProvidersByType("audio");
  const generateAudioMutation = useCanvasGenerateAudio();

  // ✅ 使用本地状态存储编辑中的数据（不自动保存）
  const [localPrompt, setLocalPrompt, promptRevision] = usePromptDraft(data?.prompt);
  const [localProvider, setLocalProvider] = useState(
    (data?.provider as string) || "",
  );
  const [localVoice, setLocalVoice] = useState((data?.voice as string) || "");
  const [localGenre, setLocalGenre] = useState((data?.genre as string) || "0");
  const [localLipVoiceExt, setLocalLipVoiceExt] = useState<LipVoiceEmotionExt>(
    () => parseLipVoiceExt(data?.lipVoiceExt),
  );

  // 「上一次有效配置」候选（仅对新建空节点生效；providers 加载后再按 provider 校验应用）
  const [inheritedConfig] = useState(() => getLastNodeConfig("audioNode"));
  const [isFreshNode] = useState(
    () =>
      data?.inheritLastNodeConfig === true &&
      !data?.provider &&
      !data?.result &&
      (((data?.status as string) ?? "idle") === "idle"),
  );
  /** lipVoiceExt（与 genre 绑定）只在首次种入一次 */
  const inheritedEmotionAppliedRef = useRef(false);
  const { omitKeys, markAuto, markUser } = useNodeOperationDraftOmitKeys();

  const lipVoiceExtSyncKey = useMemo(
    () => JSON.stringify(data?.lipVoiceExt ?? null),
    [data?.lipVoiceExt],
  );

  useEffect(() => {
    queueMicrotask(() => {
      setLocalLipVoiceExt(parseLipVoiceExt(data?.lipVoiceExt));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lipVoiceExtSyncKey 已序列化 data.lipVoiceExt
  }, [id, lipVoiceExtSyncKey]);

  // 补齐音频 result 中缺失的 duration，供下游视频节点上报 inputAudioDuration
  useFillMissingAudioDurations(
    data?.result as string | undefined,
    id,
    updateNode,
  );

  const generationState = useNodeGenerationState({
    kind: "audio",
    nodeId: id,
    prompt: localPrompt,
    data,
    getNodes,
  });

  const allInputs = generationState.allInputs;
  const completedInputs = generationState.completedInputs;
  const hasInputs = generationState.hasInputs;
  const hasUnfinishedInputs = generationState.hasUnfinished;
  const canGenerate = generationState.canGenerate || false;
  const selectedCount = useSelectedNodeCount();
  const showSingle = selected && selectedCount === 1;
  const hasTextPredecessor = generationState.hasTextPredecessor;
  const audios = generationState.mediaData.audios;
  const autoAudioMode = generationState.autoMode;
  const hasAudioUploadPredecessor = audios.length > 0;
  const predecessorMedia = useMemo(
    () => ({
      images: [] as string[],
      videos: [] as string[],
      audios: generationState.mediaData.audios ?? [],
      audioNodeIds: generationState.mediaData.audioNodeIds ?? [],
    }),
    [generationState.mediaData.audios, generationState.mediaData.audioNodeIds],
  );

  // 前置文本节点合并后的真实字符数（仅按字数计费的 indextts2.4 需要，用于积分预估与字数上限校验）
  const predecessorTextChars = useMemo(() => {
    if (localProvider !== "indextts2.4" || !hasTextPredecessor) return 0;
    const { texts } = processPredecessorData(completedInputs, {
      collectImages: false,
      collectVideos: false,
      collectAudios: false,
      getNodes,
    });
    return countRealChars(texts.join("\n"));
  }, [localProvider, hasTextPredecessor, completedInputs, getNodes]);

  // ✅ localName: 优先使用 data.name（从数据库加载），如果用户正在编辑则使用本地状态
  const t = useTranslations("flow");
  const [localName, setLocalName] = useState((data?.name as string) || getNodeTypeDefaultName("audioNode"));
  const [isEditingName, setIsEditingName] = useState(false);

  // 当数据从数据库加载时，如果用户没有正在编辑，则更新 localName
  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  // ✅ 从 data 读取生成相关的状态（这些由后端更新）
  const status = (data?.status as string) || "idle";
  const isGenerateLoading = useNodeGenerateLoading(
    generateAudioMutation.isPending,
    status,
  );
  const result = data?.result as string | undefined;

  // ✅ 从 result 解析音频对象数组（支持资产ID）
  const audioObjects = useMemo(() => parseMediaObjects(result), [result]);
  const audioUrls = useMemo(
    () => audioObjects.map((obj) => obj.url),
    [audioObjects],
  );
  const audioUrl = audioUrls.length > 0 ? audioUrls[0] : undefined;
  const audioCount = audioObjects.length;
  const audioTools = useAudioNodeTools({
    nodeId: id,
    projectId,
    selected: Boolean(selected),
    audioObjects,
    addNodeAfter: toolAddNodeAfter,
    setNodes,
    setEdges,
    updateSingleNode,
  });
  const audioToolbar = audioNodeToolbarLayout();

  // ✅ 展开状态：默认收起，只显示第一个音频
  const isExpanded =
    data?.isExpanded !== undefined ? (data.isExpanded as boolean) : false;
  const { mounted: extrasMounted, placed: extrasPlaced } =
    useExpandedMediaPresence(isExpanded);

  // ✅ 使用通用工具 Hook（下载功能）
  const { handleDownload: handleDownloadTool, isDownloading: isDownloadLoading } =
    useCommonNodeTools({
      urls: audioUrls,
      fileType: "audio",
      nodeName: displayName,
    });

  // ✅ 使用预览工具 Hook（全屏预览功能）
  const {
    isLightboxOpen,
    setIsLightboxOpen,
    handleFullscreen: handleFullscreenTool,
  } = usePreviewTools({
    urls: audioUrls,
    type: "audio",
  });

  const handleLightboxClose = useCallback(() => {
    setIsLightboxOpen(false);
  }, [setIsLightboxOpen]);

  // ✅ 初始化 / 校正提供商：仅在 providers 变化时，无效则落到列表第一个
  useEffect(() => {
    if (providers.length === 0) return;

    // 新建空节点：缓存 provider 校验通过则作为候选默认值，否则回退现有默认
    const inheritedProviderId = isFreshNode
      ? pickInheritedProviderId(inheritedConfig?.provider, providers)
      : undefined;

    queueMicrotask(() => {
      setLocalProvider((current) => {
        if (current && providers.some((p) => p.id === current)) {
          return current;
        }
        return inheritedProviderId ?? providers[0].id;
      });
    });
  }, [providers, isFreshNode, inheritedConfig]);

  // 一次性继承标记：首次种入后清除内存标记，避免虚拟化重挂载时按最新缓存重复种入。
  // 缓存只在节点创建时继承一次；标记由 sanitizeNodeData 剥离，清除不会产生额外落库。
  const inheritFlagClearedRef = useRef(false);
  useEffect(() => {
    if (!isFreshNode || inheritFlagClearedRef.current || providers.length === 0) {
      return;
    }
    inheritFlagClearedRef.current = true;
    updateNode(id, { inheritLastNodeConfig: false });
  }, [isFreshNode, providers.length, id, updateNode]);

  // ✅ 音色与当前提供商对齐：默认第一个；切换提供商后若当前音色不在列表则切到第一个
  // 新建空节点：缓存音色被当前 provider 支持时优先沿用
  useEffect(() => {
    if (providers.length === 0 || !localProvider) return;

    const p = providers.find((pr) => pr.id === localProvider);
    const voices = p?.supportedVoices;
    if (!voices?.length) return;

    queueMicrotask(() => {
      setLocalVoice((prev) => {
        if (prev && voices.some((v) => v.value === prev)) return prev;
        const inheritedVoice = inheritedConfig?.voice;
        if (
          isFreshNode &&
          inheritedVoice &&
          voices.some((v) => v.value === inheritedVoice)
        ) {
          return inheritedVoice;
        }
        return voices[0].value;
      });
    });
  }, [providers, localProvider, isFreshNode, inheritedConfig]);

  useEffect(() => {
    if (providers.length === 0 || !localProvider) return;

    const p = providers.find((pr) => pr.id === localProvider);
    const genres = p?.supportedAudioGenres;
    if (!genres?.length) return;

    const inheritedGenre = inheritedConfig?.genre;
    const inheritedGenreOk =
      isFreshNode &&
      !!inheritedGenre &&
      genres.some((g) => g.value === inheritedGenre);

    queueMicrotask(() => {
      setLocalGenre((prev) => {
        if (prev && genres.some((g) => g.value === prev)) return prev;
        if (inheritedGenreOk) return inheritedGenre as string;
        return genres[0].value;
      });
      // genre 命中缓存时，一并种入对应的情绪强度（仅一次）
      if (
        inheritedGenreOk &&
        inheritedConfig?.lipVoiceExt &&
        !inheritedEmotionAppliedRef.current
      ) {
        inheritedEmotionAppliedRef.current = true;
        setLocalLipVoiceExt(inheritedConfig.lipVoiceExt);
      }
    });
  }, [providers, localProvider, isFreshNode, inheritedConfig]);

  const hasAudioGenres = useMemo(() => {
    const p = providers.find((pr) => pr.id === localProvider);
    return Boolean(p?.supportedAudioGenres?.length);
  }, [providers, localProvider]);

  // 用户主动修改底部配置时，立即记忆当前完整有效配置（仅生成相关字段）。
  // genre / lipVoiceExt 仅在当前 provider 支持语气时才记忆。
  const saveAudioConfig = useCallback(
    (overrides: { provider?: string; voice?: string; genre?: string; lipVoiceExt?: LipVoiceEmotionExt }) => {
      saveLastNodeConfig("audioNode", {
        provider: localProvider,
        voice: localVoice || undefined,
        ...(hasAudioGenres
          ? { genre: localGenre, lipVoiceExt: localLipVoiceExt }
          : {}),
        ...overrides,
      });
    },
    [localProvider, localVoice, localGenre, localLipVoiceExt, hasAudioGenres],
  );

  const handleProviderChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("provider");
      else markUser("provider");
      setLocalProvider(value);
      if (meta?.source !== "auto") saveAudioConfig({ provider: value });
    },
    [markAuto, markUser, saveAudioConfig],
  );
  const handleVoiceChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") markAuto("voice");
      else markUser("voice");
      setLocalVoice(value);
      if (meta?.source !== "auto") saveAudioConfig({ voice: value });
    },
    [markAuto, markUser, saveAudioConfig],
  );
  const handleAudioGenreChange = useCallback(
    (value: string, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") {
        markAuto("genre");
        setLocalGenre(value);
        return;
      }
      markUser("genre");
      setLocalGenre(value);
      updateNode(id, { genre: value });
      saveAudioConfig({ genre: value });
    },
    [markAuto, markUser, saveAudioConfig, updateNode, id],
  );
  const handleAudioEmotionExtChange = useCallback(
    (ext: LipVoiceEmotionExt, meta?: NodeConfigChangeMeta) => {
      if (meta?.source === "auto") {
        markAuto("lipVoiceExt");
        setLocalLipVoiceExt(ext);
        return;
      }
      markUser("lipVoiceExt");
      setLocalLipVoiceExt(ext);
      updateNode(id, { lipVoiceExt: ext });
      saveAudioConfig({ lipVoiceExt: ext });
    },
    [markAuto, markUser, saveAudioConfig, updateNode, id],
  );

  // 写回 node.data：虚拟化卸载后重挂载才能还原用户选择，而不是再跑一遍默认值/自动修正
  usePersistNodeOperationDraft(
    id,
    updateNode,
    data,
    {
      provider: localProvider,
      prompt: localPrompt,
      config: {
        voice: localVoice,
        ...(hasAudioGenres
          ? { genre: localGenre, lipVoiceExt: localLipVoiceExt }
          : {}),
      },
      omitKeys,
    },
    !isReadOnly,
  );

  const groupSkipHistoryRef = useRef(false);
  const handleGenerate = async (
    params?: NodeOperationGenerateParams,
  ): Promise<import("@canvas/lib/flow/groupRunLiveDraft").GroupRunSubmitOutcome> => {
    const skipHistory = groupSkipHistoryRef.current;
    groupSkipHistoryRef.current = false;
    const writeNode: typeof updateNode = (nodeId, patch, options) =>
      updateNode(nodeId, patch, skipHistory ? { skipHistory: true } : options);
    const { canGenerate: canGenerateCheck } = generationState;
    if (isReadOnly) {
      return { status: "skipped" };
    }
    if (!localProvider) {
      toast.error("请先在设置里启用一个模型");
      return { status: "skipped" };
    }
    if (!canGenerateCheck) {
      return { status: "skipped" };
    }

    if (generateAudioMutation.isPending) {
      return { status: "skipped" };
    }

    if (isGenerationResultLimitReached(audioObjects.length)) {
      toast.warning(t("maxResultsFixed", { count: GENERATION_RESULT_LIMIT }));
      return { status: "skipped" };
    }

    try {
      writeNode(id, { status: "pending", error: undefined });

      const userPromptLine = (params?.userPromptLine ?? localPrompt).trim();

      // ✅ 统一从 processPredecessorData 获取数据（与图片节点保持一致）
      const { texts, audios, inputAssetIds } = processPredecessorData(
        completedInputs,
        {
          collectImages: false,
          collectVideos: false,
          collectAudios: true,
          getNodes, // 传入 getNodes 函数以便检查 uploadedFileType
          audioNodeOrder: params?.predecessorAudioNodeIds,
          audioOrder: data?.predecessorAudioOrder as string[] | undefined,
        },
      );

      // 📝 拼接所有前置文本节点的结果 + 当前节点输入（用换行符连接）
      const textParts = [...texts];
      if (userPromptLine) {
        textParts.push(userPromptLine);
      }

      // 如果没有文本输入，prompt 为空字符串（后端会验证）
      const finalPrompt = textParts.length > 0 ? textParts.join("\n") : "";
      if (audios.length > 0) {
        toast.error("本地版还不能用参考音频做声音复刻。去掉音频连线后，可以按文字转语音生成。");
        return { status: "skipped" };
      }
      if (!finalPrompt.trim()) {
        toast.error("请先填写要朗读的文字");
        return { status: "skipped" };
      }
      if (hasUnfilledPromptArgument(finalPrompt)) {
        toast.error("提示词里还有没填的参数，请先改完再生成");
        return { status: "skipped" };
      }

      if (userPromptLine !== localPrompt.trim()) {
        setLocalPrompt(userPromptLine);
      }

      // ✅ 生成开始时：保存用户的编辑数据（与图片节点一致，模式由前置节点派生）
      const actualAudioMode = autoAudioMode;
      writeNode(id, {
        prompt:
          userPromptLine ||
          (textParts.length > 0 ? textParts.join("\n") : ""),
        provider: localProvider,
        audioMode: actualAudioMode,
        voice: localVoice,
        ...(hasAudioGenres ? { genre: localGenre } : {}),
        ...(hasAudioGenres ? { lipVoiceExt: localLipVoiceExt } : {}),
        ...buildPredecessorNodeOrderData({
          audioNodeIds: params?.predecessorAudioNodeIds,
        }),
      });

      // 记忆本次有效生成配置，供新建同类型节点继承（仅生成相关字段）
      saveLastNodeConfig("audioNode", {
        provider: localProvider,
        voice: localVoice || undefined,
        ...(hasAudioGenres
          ? { genre: localGenre, lipVoiceExt: localLipVoiceExt }
          : {}),
      });

      const referenceAudioUrl =
        actualAudioMode === "voice-clone" && audios.length > 0
          ? audios[0]
          : undefined;

      // 调用生成 API（传递拼接后的数据和音频文件）
      // 参考图片节点的逻辑：直接使用过滤后的音频数组
      // indextts2.4 + 参考音频：后端先 /reference/upload 换 audioId，无需再传预设 voice
      const taskId = `local-${crypto.randomUUID()}`;
      writeNode(id, { status: "pending", task_id: taskId, error: undefined });
      const flushed = await requireFlushBeforeBind(flushCommands);
      if (!flushed) {
        throw new Error(t("textNode.saveFailed"));
      }
      const result = await generateAudioMutation.mutateAsync({
        provider: localProvider,
        prompt: formatPromptForAI(finalPrompt),
        audioMode: actualAudioMode,
        voice:
          localProvider === "indextts2.4" && referenceAudioUrl
            ? undefined
            : localProvider === "indextts2.4" ||
                actualAudioMode === "text-to-audio"
              ? localVoice || undefined
              : undefined,
        ...(hasAudioGenres ? { genre: localGenre } : {}),
        ...(hasAudioGenres && localGenre === "1"
          ? { ext: localLipVoiceExt }
          : {}),
        referenceAudio: referenceAudioUrl,
        inputAssetIds: inputAssetIds.length > 0 ? inputAssetIds : undefined,
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: id,
        taskId,
      });

      dispatchGenerationTaskBind(dispatchCommand, projectId, id, result.taskId);
      return { status: "submitted" };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t("textNode.generateFailed");
      const currentResult = getNodes().find((node) => node.id === id)?.data?.result;
      writeNode(id, failedGenerationNodePatch(currentResult, errorMessage));
      return outcomeFromGenerateError(err);
    }
  };

  const { data: audioPricingRules } = usePricing();
  const groupRunLocked = Boolean(groupRuns?.some((run) => run.blockedNodeIds.includes(id)));
  useRegisterGroupRunDraft(id, {
    toolBusy: audioTools.isToolMode,
    canSubmit: !isReadOnly && Boolean(generationState.canGenerate),
    estimate: estimateNodeFromSnapshot(
      {
        type: "audioNode",
        data: {
          provider: localProvider,
          prompt: localPrompt,
          audioMode: autoAudioMode,
        },
      },
      audioPricingRules,
      providers,
    ),
    submit: () => {
      groupSkipHistoryRef.current = true;
      return handleGenerate({
        predecessorAudioNodeIds: generationState.mediaData.audioNodeIds,
      });
    },
  });

  const detachingExpandedResultRef = useRef(new Set<string>());
  const handleCreateExpandedAudioAsNewNode = useCallback(
    (expandedIndex: number) => {
      const targetIndex = expandedIndex + 1;
      const targetObject = audioObjects[targetIndex];
      if (!targetObject) return;
      const detachKey = expandedMediaIdentity(targetObject);
      if (detachingExpandedResultRef.current.has(detachKey)) return;
      detachingExpandedResultRef.current.add(detachKey);

      void (async () => {
        try {
          const generatedPrompt = await loadDetachedResultPrompt(
            targetObject.assetId,
            "audio",
          );
          const nodes = getNodes();
          const currentNode = nodes.find((node) => node.id === id);
          if (!currentNode) return;
          const currentObjects = parseMediaObjects(
            typeof currentNode.data?.result === "string"
              ? currentNode.data.result
              : undefined,
          );
          const nextObjects = withoutExpandedMediaObject(
            currentObjects,
            targetObject,
          );
          if (!nextObjects) return;

          const nodeMap = new Map(nodes.map((node) => [node.id, node]));
          const visitedParents = new Set<string>();
          let absoluteX = currentNode.position.x;
          let absoluteY = currentNode.position.y;
          let parentId = currentNode.parentId;
          while (parentId && !visitedParents.has(parentId)) {
            visitedParents.add(parentId);
            const parentNode = nodeMap.get(parentId);
            if (!parentNode) break;
            absoluteX += parentNode.position.x;
            absoluteY += parentNode.position.y;
            parentId = parentNode.parentId;
          }

          const currentWidth =
            typeof currentNode.width === "number"
              ? currentNode.width
              : NODE_DEFAULT_WIDTH;
          const newPosition = {
            x: absoluteX + currentWidth + 240,
            y: absoluteY,
          };

          addNode("audioNode", newPosition, {
            data: {
              result: serializeMediaResult([targetObject]),
              status: "completed",
              ...generatedPrompt,
            },
          });

          updateNode(id, {
            result:
              nextObjects.length > 0
                ? serializeMediaResult(nextObjects)
                : undefined,
            isExpanded:
              nextObjects.length > 1
                ? currentNode.data?.isExpanded === true
                : false,
          });
        } finally {
          detachingExpandedResultRef.current.delete(detachKey);
        }
      })();
    },
    [addNode, audioObjects, getNodes, id, updateNode],
  );

  return (
    <div
      className={`relative flex flex-col gap-3 overflow-visible ${
        !selected || audioTools.isToolMode ? "nopan" : ""
      }`}
      style={{
        width: width || NODE_DEFAULT_WIDTH,
        minWidth: width || NODE_DEFAULT_WIDTH,
        height: height || NODE_DEFAULT_HEIGHT,
        minHeight: height || NODE_DEFAULT_HEIGHT,
        transition: "width 0.3s ease, height 0.3s ease",
        ...expandedBottomClearanceStyle(
          audioObjects.length,
          height || NODE_DEFAULT_HEIGHT,
          extrasMounted,
        ),
      }}
    >
      {/* NodeResizer - 仅在选中时显示 */}
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT}
        minHeight={NODE_DEFAULT_HEIGHT}
        isVisible={selected && !isReadOnly && !audioTools.isToolMode}
        lineClassName="border-2"
      />

      {/* 节点工具栏 */}
      {showSingle && !isReadOnly && audioCount > 0 && !audioTools.isToolMode && (
        <NodeToolbar
          selected={showSingle}
          items={audioToolbar.items}
          loadingItems={[
            ...(isDownloadLoading ? ["download"] : []),
            ...(audioTools.clip.isBusy ? ["audioClip"] : []),
            ...(audioTools.adjust.isBusy ? ["audioAdjust"] : []),
          ]}
          onItemClick={(itemId) => {
            switch (itemId) {
              case "audioClip":
                audioTools.openClip();
                break;
              case "audioAdjust":
                audioTools.openAdjust();
                break;
              case "download":
                handleDownloadTool();
                break;
              case "fullscreen":
                handleFullscreenTool();
                break;
            }
          }}
        />
      )}

      {/* 节点标题栏 - 未选中时显示只读文本，选中时可编辑 */}
      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("audioNode")}
        status={status as NodeStatus}
        onChange={setLocalName}
        onFocusStart={() => setIsEditingName(true)}
        onBlurCommit={(name) => updateNode(id, { name })}
        onBlurEnd={() => setIsEditingName(false)}
        readOnly={isReadOnly}
      />

      {/* 节点主体区域（连接点在此） - 占据剩余空间 */}
      <div className="relative flex-1 min-h-0">
        <Card
          className={`node-surface h-full flex flex-col border-2 transition-shadow overflow-hidden p-0 relative z-1 ${
            selected ? "shadow-lg border-white/40" : "border-white/20"
          }`}
        >
          {/* 内容区域 */}
          <div className="relative flex-1 min-h-0 overflow-hidden">
            <NodeTopProgressLine
              status={
                status as "pending" | "processing" | "completed" | "failed"
              }
            />
            {/* 音频结果展示 */}
            {audioUrl && (
              <div className="relative w-full h-full bg-background">
                <CanvasMedia
                  nodeId={id}
                  type="audio"
                  src={audioUrl}
                  alt={t("audioNode.resultAlt")}
                  selected={selected}
                  className="w-full h-full object-cover"
                />
                {/* 如果有多个结果，显示展开/收起按钮 */}
                {audioCount > 1 && audioObjects.length > 0 && (
                  <NodeResultCountBadge
                    count={audioCount}
                    expanded={isExpanded}
                    onToggleExpanded={() =>
                      updateNode(id, { isExpanded: !isExpanded })
                    }
                  />
                )}
              </div>
            )}

            {/* 等待结果时显示占位动画 */}
            {!audioUrl && (status === "pending" || status === "processing") && (
              <GenerationPlaceholder type="audio" />
            )}

            {!audioUrl &&
              status !== "pending" &&
              status !== "processing" && <NodeEmptyIcon icon={AudioLines} />}
          </div>
        </Card>

        {/* 收起后卸载其余音频；展开时先挂在原点再移到目标位置，保留动画 */}
        {extrasMounted && audioObjects.length > 1 && (
          <ViewportMediaGate nodeId={id} selected={selected}>
            {audioObjects.slice(1).map((obj, index) => {
              const nodeWidth = width || NODE_DEFAULT_WIDTH;
              const nodeHeight = height || NODE_DEFAULT_HEIGHT;
              const resultNumber = index + 2;

              return (
                <div
                  key={`expanded-audio-${index}`}
                  className="absolute pointer-events-auto"
                  style={{
                    width: `${nodeWidth}px`,
                    height: `${nodeHeight}px`,
                    ...getExpandedResultFrameStyle(resultNumber, extrasPlaced),
                  }}
                >
                  <Card
                    className="relative w-full h-full overflow-hidden cursor-pointer border-2 hover:border-white/40 transition-all group shadow-lg rounded-lg"
                    onClick={() => {
                      const reorderedObjects = [
                        obj,
                        ...audioObjects.filter((o) => o.url !== obj.url),
                      ];
                      updateNode(id, {
                        result: serializeMediaResult(reorderedObjects),
                        isExpanded: false,
                      });
                    }}
                  >
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      title={t("audioNode.newNode")}
                      className="absolute top-2 right-2 z-30 h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleCreateExpandedAudioAsNewNode(index);
                      }}
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </Button>
                    <CanvasMedia
                      nodeId={id}
                      type="audio"
                      src={obj.url}
                      alt={t("audioNode.resultN", { index: resultNumber })}
                      selected={false}
                      className="w-full h-full object-cover rounded-lg"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors rounded-lg" />
                    <div className="absolute bottom-1 right-1 bg-background/80 px-1.5 py-0.5 rounded text-[10px]">
                      {resultNumber}
                    </div>
                  </Card>
                </div>
              );
            })}
          </ViewportMediaGate>
        )}

        {/* 输出 Handle - 右侧连接点 */}
        <CustomHandle
          type="source"
          position={Position.Right}
          id="out"
          menuOptions={getHandleMenuOptions("audioNode", "source")}
        />
        {/* 输入 Handle - 左侧连接点 */}
        <CustomHandle
          type="target"
          position={Position.Left}
          id="in"
          menuOptions={getHandleMenuOptions("audioNode", "target")}
        />
      </div>

      {showSingle && !isReadOnly && audioTools.clip.isAudioClipMode && (
        <AudioClipPanel
          open
          duration={audioTools.clip.duration}
          range={audioTools.clip.range}
          playhead={audioTools.clip.playhead}
          isPlaying={audioTools.clip.isPlaying}
          isSubmitting={audioTools.clip.isSubmitting}
          confirmDisabled={
            !isAudioClipRangeValid(audioTools.clip.duration, audioTools.clip.range)
          }
          peaks={audioTools.clip.peaks}
          onRangeChange={(start, end) => audioTools.clip.setRange(start, end)}
          onPlayheadChange={audioTools.clip.scrubTo}
          onTogglePlay={audioTools.clip.togglePlay}
          onSubmit={() => void audioTools.clip.submit()}
          onClose={audioTools.clip.close}
        />
      )}

      {showSingle && !isReadOnly && audioTools.adjust.isAudioAdjustMode && (
        <AudioAdjustPanel
          open
          duration={audioTools.adjust.duration}
          params={audioTools.adjust.params}
          isPreviewing={audioTools.adjust.isPreviewing}
          isSubmitting={audioTools.adjust.isSubmitting}
          confirmDisabled={audioTools.adjust.confirmDisabled}
          onParamsChange={audioTools.adjust.setParams}
          onPreview={() => void audioTools.adjust.preview()}
          onReset={audioTools.adjust.reset}
          onSubmit={() => void audioTools.adjust.submit()}
          onClose={audioTools.adjust.close}
        />
      )}

      {/* 输入/操作区 */}
      {showSingle && !audioTools.isToolMode && (
        <NodeOperationPanel
          selected={showSingle}
          prompt={localPrompt}
          promptSyncToken={promptRevision}
          onPromptChange={setLocalPrompt}
          onPromptBlur={(value) => {
            const trimmed = value.trim();
            setLocalPrompt(trimmed);
            updateNode(id, { prompt: trimmed });
          }}
          provider={localProvider}
          onProviderChange={handleProviderChange}
          providers={providers}
          loading={isGenerateLoading}
          error={(data?.error as string) || null}
          generateDisabled={groupRunLocked}
          status={status}
          onGenerate={(params) => {
            void handleGenerate(params);
          }}
          placeholder={t("audioNode.prompt")}
          audioMode={autoAudioMode}
          voice={localVoice}
          onVoiceChange={hasAudioUploadPredecessor ? undefined : handleVoiceChange}
          audioGenre={localGenre}
          onAudioGenreChange={hasAudioGenres ? handleAudioGenreChange : undefined}
          audioEmotionExt={localLipVoiceExt}
          onAudioEmotionExtChange={
            hasAudioGenres ? handleAudioEmotionExtChange : undefined
          }
          audioPredecessorInfo={{
            hasTextPredecessor,
            hasAudioUploadPredecessor,
            hasAnyPredecessor: hasInputs,
          }}
          audioPromptPrefixChars={predecessorTextChars}
          predecessorInfo={
            hasInputs
              ? {
                  total: allInputs.length,
                  completed: completedInputs.length,
                  hasUnfinished: hasUnfinishedInputs,
                }
              : undefined
          }
          predecessorMedia={predecessorMedia}
          showAudioPredecessors
          enableAtMenu
          onPredecessorMediaOrderChange={(mediaOrder) =>
            updateNode(id, buildPredecessorNodeOrderData(mediaOrder))
          }
          onDeletePredecessorUrl={
            isReadOnly
              ? undefined
              : (url) => {
                  const sourceInput = completedInputs.find((inp) => {
                    const items = parseMediaObjects(inp.result as string);
                    return items.some((obj) => obj.url === url);
                  });
                  if (!sourceInput) return;
                  requestDeleteIncomingEdges({
                    deleteElements,
                    edges: getEdges(),
                    sourceNodeId: sourceInput.nodeId,
                    targetNodeId: id,
                  });
                }
          }
          canGenerate={canGenerate}
        />
      )}

      {/* 音频预览 Lightbox */}
      <MediaPreviewLightbox
        open={isLightboxOpen}
        onClose={handleLightboxClose}
        type="audio"
        urls={audioUrls}
        nodeName={displayName}
      />
    </div>
  );
});
