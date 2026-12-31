"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { hasUnfilledPromptArgument } from "@canvas/lib/flow/promptSubmitGuard";
import { useEffect, useState, useMemo, useRef, memo, useCallback } from "react";
import type { NodeProps } from "@xyflow/react";
import { Position, NodeResizer, useReactFlow } from "@xyflow/react";
import type { Editor } from "@tiptap/react";
import { Card } from "@canvas/components/ui/card";
import {
  NodeOperationPanel,
  type NodeOperationGenerateParams,
} from "@canvas/components/flow/NodeOperationPanel";
import { NodeTitleBar, type NodeStatus } from "@canvas/components/flow/NodeTitleBar";
import { useProvidersByType } from "@canvas/hooks/api/useProviders";
import { useCanvasGenerateText } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { usePricing } from "@canvas/hooks/api/useCredits";
import { useRegisterGroupRunDraft } from "@canvas/hooks/flow/useRegisterGroupRunDraft";
import { outcomeFromGenerateError } from "@canvas/lib/flow/groupRunLiveDraft";
import { estimateNodeFromSnapshot } from "@canvas/lib/flow/groupRunSubmit";
import { requireFlushBeforeBind } from "@canvas/lib/flow/flushCreatedNodesBeforeTask";
import { dispatchGenerationTaskBind } from "@canvas/lib/flow/toCanvasCommands";
import { requestDeleteIncomingEdges } from "@canvas/lib/flow/flowStructuralCommands";
import { buildPredecessorNodeOrderData, processPredecessorData } from "@canvas/lib/predecessor.utils";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { CustomHandle } from "@canvas/components/flow/CustomHandle";
import { NODE_DEFAULT_HEIGHT, getNodeTypeDefaultName } from "@canvas/lib/flow/constants";
import { getHandleMenuOptions } from "@canvas/lib/flow/handleMenuOptions";
import {
  TEXT_NODE_MAX_COMPLETION_TOKENS,
  resolveTextNodeBillingCharCount,
  resolveTextNodeSubmitPrompt,
} from "@canvas/lib/flow/textNodeCredits";
import { useNodeGenerationState } from "@canvas/hooks/flow/node/useNodeGenerationState";
import { useNodeGenerateLoading } from "@canvas/hooks/flow/node/useNodeGenerateLoading";
import {
  getLastNodeConfig,
  pickInheritedProviderId,
  saveLastNodeConfig,
} from "@canvas/lib/flow/nodeConfigDefaults";
import { useTaskItems } from "@canvas/hooks/api/useFlow";
import { useSelectedNodeCount } from "@canvas/hooks/flow/useSelectedNodeCount";
import { usePersistNodeOperationDraft } from "@canvas/hooks/flow/node/usePersistNodeOperationDraft";
import { NodeTopProgressLine } from "@canvas/components/flow/NodeTopProgressLine";
import {
  TextNodeRichTextEditor,
  TextNodeRichTextToolbar,
  type TextNodeRichTextEditorHandle,
  type TextNodeRichTextSavePayload,
} from "@canvas/components/flow/TextNodeRichTextEditor";
import { isTextNodeContentEmpty } from "@canvas/lib/flow/textNodeRichText";
import {
  GROUP_BG_SURFACE_RGBA,
  resolveGroupBgToken,
} from "@canvas/lib/flow/groupColors";

const TEXT_NODE_MIN_HEIGHT = 90;

export const TextNode = memo(function TextNode({
  data,
  id,
  selected,
  width,
  height,
}: NodeProps) {
  const t = useTranslations("flow");
  const { updateNode, projectId, isReadOnly, dispatchCommand, flushCommands, groupRuns } =
    useFlowContext();
  const { getEdges, getNodes, deleteElements } = useReactFlow();
  const { providers } = useProvidersByType("text");
  const generateTextMutation = useCanvasGenerateText();

  // ✅ 使用本地状态存储编辑中的数据（不自动保存）
  const [localPrompt, setLocalPrompt] = useState(
    (data?.prompt as string) || "",
  );
  const richTextEditorRef = useRef<TextNodeRichTextEditorHandle>(null);
  const richTextToolbarRef = useRef<HTMLDivElement>(null);
  const [richTextEditor, setRichTextEditor] = useState<Editor | null>(null);
  const [localProvider, setLocalProvider] = useState(
    (data?.provider as string) || "",
  );

  // 「上一次有效配置」候选（仅对新建空节点生效；providers 加载后再校验应用）
  const [inheritedConfig] = useState(() => getLastNodeConfig("textNode"));
  const [isFreshNode] = useState(
    () =>
      data?.inheritLastNodeConfig === true &&
      !data?.provider &&
      !data?.result &&
      ((data?.status as string) ?? "idle") === "idle",
  );

  const generationState = useNodeGenerationState({
    kind: "text",
    nodeId: id,
    prompt: localPrompt,
    data,
    getNodes,
  });

  const allInputs = generationState.allInputs;
  const completedInputs = generationState.completedInputs;
  const hasInputs = generationState.hasInputs;
  const hasUnfinishedInputs = generationState.hasUnfinished;
  const predecessorMedia = generationState.mediaData;
  const canGenerate = generationState.canGenerate;
  const textBillingCharCount = useMemo(() => {
    const { texts } = processPredecessorData(completedInputs, {
      collectImages: false,
      collectVideos: false,
      collectAudios: false,
      getNodes,
    });
    return resolveTextNodeBillingCharCount(texts, localPrompt);
  }, [completedInputs, localPrompt, getNodes]);
  const selectedCount = useSelectedNodeCount();
  const showOperationPanel = selected && selectedCount === 1;
  const bgToken = resolveGroupBgToken(
    (data?.bgColor as string | null | undefined) ?? null,
  );

  // ✅ localName: 优先使用 data.name（从数据库加载），如果用户正在编辑则使用本地状态
  const [localName, setLocalName] = useState((data?.name as string) || getNodeTypeDefaultName("textNode"));
  const [isEditingName, setIsEditingName] = useState(false);

  // 当数据从数据库加载时，如果用户没有正在编辑，则更新 localName
  const displayName = isEditingName
    ? localName
    : (data?.name as string) || localName;

  // ✅ 从 data 读取生成相关的状态（这些由后端更新）
  const status = (data?.status as string) || "idle";
  const isGenerateLoading = useNodeGenerateLoading(
    generateTextMutation.isPending,
    status,
  );

  const rawResult =
    typeof data?.result === "string" ? (data.result as string) : undefined;
  const taskId = data?.task_id as string | undefined;
  const { data: taskItemsData } = useTaskItems(taskId, !rawResult && !!taskId);
  const result = useMemo(() => {
    if (rawResult !== undefined) return rawResult;
    const first = taskItemsData?.data?.[0];
    const content = first?.metadata?.content;
    return typeof content === "string" ? content : undefined;
  }, [rawResult, taskItemsData?.data]);

  const [isEditingResult, setIsEditingResult] = useState(false);
  const nodeRichText = data?.richText;

  const handleRichTextSave = useCallback(
    (
      payload: TextNodeRichTextSavePayload,
      options?: { fromEditBlur?: boolean },
    ) => {
      if (options?.fromEditBlur) {
        setIsEditingResult(false);
        if (isTextNodeContentEmpty(payload.result, payload.richText)) {
          updateNode(id, {
            result: payload.result,
            richText: payload.richText,
            ...(status === "idle" ||
            status === "failed" ||
            status === "completed"
              ? { status: "idle" }
              : {}),
          });
          return;
        }
        if (status === "idle" || status === "failed") {
          updateNode(id, {
            result: payload.result,
            richText: payload.richText,
            status: "completed",
          });
          return;
        }
        updateNode(id, {
          result: payload.result,
          richText: payload.richText,
        });
        return;
      }
      updateNode(id, {
        result: payload.result,
        richText: payload.richText,
      });
    },
    [id, status, updateNode],
  );

  const handleRichTextCancel = useCallback(() => {
    setIsEditingResult(false);
  }, []);

  // ✅ 初始化本地状态：仅在 providers 首次加载时设置默认值
  // 使用函数式更新确保不会产生级联渲染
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
    if (
      !isFreshNode ||
      inheritFlagClearedRef.current ||
      providers.length === 0
    ) {
      return;
    }
    inheritFlagClearedRef.current = true;
    updateNode(id, { inheritLastNodeConfig: false });
  }, [isFreshNode, providers.length, id, updateNode]);

  // 用户主动切换 provider：更新 local state 并立即记忆，不必等点击生成
  const handleProviderChange = useCallback((value: string) => {
    setLocalProvider(value);
    saveLastNodeConfig("textNode", { provider: value });
  }, []);

  // 写回 node.data：虚拟化卸载后重挂载才能还原用户选择，而不是再跑一遍默认值/自动修正
  usePersistNodeOperationDraft(
    id,
    updateNode,
    data,
    {
      provider: localProvider,
      prompt: localPrompt,
      config: {},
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
    const orderedPredecessorImages = params?.predecessorImages;
    if (isReadOnly) {
      return { status: "skipped" };
    }
    if (!localProvider) {
      toast.error("请先在设置里启用一个模型");
      return { status: "skipped" };
    }
    if (!canGenerate) {
      return { status: "skipped" };
    }

    if (generateTextMutation.isPending) {
      return { status: "skipped" };
    }

    try {
      writeNode(id, { status: "pending", error: undefined });

      const userPromptLine = (params?.userPromptLine ?? localPrompt).trim();

      const { texts, images, videos, audios } = processPredecessorData(completedInputs, {
        collectImages: true,
        collectVideos: true,
        collectAudios: true,
        getNodes,
        imageOrder: orderedPredecessorImages,
        imageNodeOrder: params?.predecessorImageNodeIds,
        videoOrder: params?.predecessorVideos,
        videoNodeOrder: params?.predecessorVideoNodeIds,
        audioOrder: params?.predecessorAudios,
        audioNodeOrder: params?.predecessorAudioNodeIds,
      });

      const hasMedia = images.length > 0 || videos.length > 0 || (audios?.length ?? 0) > 0;

      const finalPrompt = resolveTextNodeSubmitPrompt(
        texts,
        userPromptLine,
        hasMedia,
      );
      if (hasUnfilledPromptArgument(finalPrompt)) {
        toast.error("提示词里还有没填的参数，请先改完再生成");
        return { status: "skipped" };
      }

      if (userPromptLine !== localPrompt.trim()) {
        setLocalPrompt(userPromptLine);
      }

      writeNode(id, {
        prompt: userPromptLine,
        provider: localProvider,
        ...buildPredecessorNodeOrderData({
          imageNodeIds: params?.predecessorImageNodeIds,
          videoNodeIds: params?.predecessorVideoNodeIds,
          audioNodeIds: params?.predecessorAudioNodeIds,
        }),
      });

      saveLastNodeConfig("textNode", { provider: localProvider });

      const taskId = `local-${crypto.randomUUID()}`;
      writeNode(id, { status: "pending", task_id: taskId, error: undefined });
      const flushed = await requireFlushBeforeBind(flushCommands);
      if (!flushed) {
        throw new Error(t("textNode.saveFailed"));
      }

      const result = await generateTextMutation.mutateAsync({
        provider: localProvider,
        prompt: finalPrompt,
        inputImages: images.length > 0 ? images : undefined,
        projectId: projectId !== "new" ? projectId : undefined,
        nodeId: id,
        taskId,
        maxTokens: TEXT_NODE_MAX_COMPLETION_TOKENS,
      });

      dispatchGenerationTaskBind(dispatchCommand, projectId, id, result.taskId);
      return { status: "submitted" };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t("textNode.generateFailed");
      writeNode(id, {
        status: "failed",
        error: errorMessage,
      });
      return outcomeFromGenerateError(err);
    }
  };

  const { data: textPricingRules } = usePricing();
  const groupRunLocked = Boolean(groupRuns?.some((run) => run.blockedNodeIds.includes(id)));
  useRegisterGroupRunDraft(id, {
    toolBusy: false,
    canSubmit: !isReadOnly && canGenerate,
    estimate: estimateNodeFromSnapshot(
      {
        type: "textNode",
        data: {
          provider: localProvider,
          prompt: localPrompt,
          billingCharCount: textBillingCharCount,
          imageCount: predecessorMedia.images?.length ?? 0,
        },
      },
      textPricingRules,
      providers,
    ),
    submit: () => {
      groupSkipHistoryRef.current = true;
      return handleGenerate({
        predecessorImages: predecessorMedia.images,
        predecessorVideos: predecessorMedia.videos,
        predecessorAudios: predecessorMedia.audios,
        predecessorImageNodeIds: predecessorMedia.imageNodeIds,
        predecessorVideoNodeIds: predecessorMedia.videoNodeIds,
        predecessorAudioNodeIds: predecessorMedia.audioNodeIds,
      });
    },
  });

  return (
    <div
      className={`relative flex flex-col gap-3 overflow-visible ${
        !selected ? "nopan" : ""
      }`}
      style={{
        width: width || NODE_DEFAULT_HEIGHT, // 使用默认高度作为宽度，形成正方形
        minWidth: NODE_DEFAULT_HEIGHT,
        height: height || NODE_DEFAULT_HEIGHT,
        minHeight: TEXT_NODE_MIN_HEIGHT,
      }}
    >
      {/* NodeResizer - 支持手动调整大小 */}
      <NodeResizer
        minWidth={NODE_DEFAULT_HEIGHT} // 使用默认高度作为最小宽度，形成正方形
        minHeight={TEXT_NODE_MIN_HEIGHT}
        isVisible={selected && !isReadOnly}
      />

      <TextNodeRichTextToolbar
        editor={richTextEditor}
        selected={showOperationPanel}
        readOnly={isReadOnly}
        backgroundColor={(data?.bgColor as string | null | undefined) ?? null}
        toolbarRef={richTextToolbarRef}
        onRunCommand={(run) =>
          richTextEditorRef.current?.runToolbarCommand(run)
        }
        onBackgroundColorChange={(value) => updateNode(id, { bgColor: value })}
      />

      {/* 节点标题栏 - 未选中时显示只读文本，选中时可编辑 */}
      <NodeTitleBar
        selected={selected}
        displayName={displayName}
        localName={localName}
        placeholder={getNodeTypeDefaultName("textNode")}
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
          className={`node-surface h-full flex flex-col border-2 p-3 transition-shadow relative overflow-hidden ${
            selected ? "shadow-lg border-white/40" : "border-white/20"
          }`}
          style={
            bgToken
              ? { backgroundColor: GROUP_BG_SURFACE_RGBA[bgToken] }
              : undefined
          }
        >
          <NodeTopProgressLine
            status={status as "pending" | "processing" | "completed" | "failed"}
          />
          {/* 内容区域 - 选中时可滚动，未选中时滚轮事件穿透到画布 */}
          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            <TextNodeRichTextEditor
              ref={richTextEditorRef}
              result={result ?? ""}
              richText={nodeRichText}
              isEditing={isEditingResult}
              readOnly={isReadOnly}
              selected={selected}
              toolbarContainerRef={richTextToolbarRef}
              onEditorChange={setRichTextEditor}
              placeholder={t("textNode.emptyOutput")}
              onRequestEdit={() => setIsEditingResult(true)}
              onSave={handleRichTextSave}
              onCancelEdit={handleRichTextCancel}
            />
          </div>
        </Card>
        {/* 输出 Handle - 右侧连接点 */}
        <CustomHandle
          type="source"
          position={Position.Right}
          id="out"
          menuOptions={getHandleMenuOptions("textNode", "source")}
        />
        {/* 输入 Handle - 左侧连接点 */}
        <CustomHandle
          type="target"
          position={Position.Left}
          id="in"
          menuOptions={getHandleMenuOptions("textNode", "target")}
        />
      </div>

      {/* 输入/操作区 */}
      {showOperationPanel && (
        <NodeOperationPanel
          selected={showOperationPanel}
          prompt={localPrompt}
          textBillingCharCount={textBillingCharCount}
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
          placeholder={t("textNode.promptPlaceholder")}
          textareaMinHeight="100px"
          predecessorInfo={
            hasInputs
              ? {
                  total: allInputs.length,
                  completed: completedInputs.length,
                  hasUnfinished: hasUnfinishedInputs,
                }
              : undefined
          }
          canGenerate={canGenerate}
          predecessorMedia={predecessorMedia}
          showVideoPredecessors
          showAudioPredecessors
          onPredecessorMediaOrderChange={(mediaOrder) =>
            updateNode(id, buildPredecessorNodeOrderData(mediaOrder))
          }
          enableAtMenu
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
        />
      )}
    </div>
  );
});
