"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { useSearchParams } from "next/navigation";
import { useFlowProjectTitle } from "@canvas/hooks/flow/useFlowProjectTitle";
import { useCreateFlowProject, isFlowFolderUuid } from "@canvas/hooks/api/useFlow";

export type FlowProjectLifecycleParams = {
  projectId: string;
  routerReplace: (href: string) => void;

  isExistingProjectLoading: boolean;

  projectName: string;
};

export function useFlowProjectLifecycle({
  projectId,
  routerReplace,
  isExistingProjectLoading,
  projectName,
}: FlowProjectLifecycleParams) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const searchParams = useSearchParams();

  // ============ 创建项目逻辑 ============
  const createProjectMutation = useCreateFlowProject();
  const hasCreatedRef = useRef(false);

  const resolveNewProjectFolderId = (): string | undefined => {
    const raw = (
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("folderId")
        : searchParams.get("folderId")
    )
      ?.trim() ?? "";
    if (raw.length === 0) return undefined;
    return isFlowFolderUuid(raw) ? raw : undefined;
  };

  useLayoutEffect(() => {
    if (projectId !== "new") {
      hasCreatedRef.current = false;
      return;
    }

    if (hasCreatedRef.current || createProjectMutation.isPending) return;
    if (createProjectMutation.isSuccess && createProjectMutation.data) return;

    hasCreatedRef.current = true;

    const folderId = resolveNewProjectFolderId();

    void createProjectMutation
      .mutateAsync({
        name: tTools("names.untitledProject"),
        ...(folderId ? { folder_id: folderId } : {}),
      })
      .then((project) => {
        if (project?.id) {
          routerReplace(`/flow/${project.id}`);
        } else {
          hasCreatedRef.current = false;
        }
      })
      .catch(() => {
        hasCreatedRef.current = false;
      });
    // 故意仅依赖 projectId：创建时机在 layout 阶段同步读 URL，避免依赖数组遗漏 folderId 导致未归入文件夹
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolveNewProjectFolderId() reads location at commit time
  }, [projectId, tTools]);

  // ============ 项目标题管理 ============
  const {
    titleValue,
    titleInputRef,
    handleTitleChange,
    handleTitleBlur,
    handleTitleKeyDown,
  } = useFlowProjectTitle({
    projectId,
    projectName,
  });

  const isCreatingProject = useMemo(() => {
    return (
      projectId === "new" && (createProjectMutation.isPending || Boolean(createProjectMutation.data?.id))
    );
  }, [projectId, createProjectMutation.isPending, createProjectMutation.data?.id]);

  const isAnyLoading = isCreatingProject || isExistingProjectLoading;

  const shouldShowLoadingVideo = isAnyLoading;

  return {
    // creation
    isCreatingProject,

    // title
    titleValue,
    titleInputRef,
    handleTitleChange,
    handleTitleBlur,
    handleTitleKeyDown,

    // loading guard
    shouldShowLoadingVideo,
  };
}

