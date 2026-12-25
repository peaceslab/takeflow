/**
 * Flow 项目标题管理 Hook
 */
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { useMemo, 
  useState,
  useRef,
  useCallback,
  type RefObject,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { useUpdateFlowProject } from "@canvas/hooks/api/useFlow";

interface UseFlowProjectTitleOptions {
  projectId: string;
  projectName: string;
}

export interface UseFlowProjectTitleReturn {
  titleValue: string;
  titleInputRef: RefObject<HTMLInputElement | null>;
  handleTitleChange: (e: ChangeEvent<HTMLInputElement>) => void;
  handleTitleBlur: () => void;
  handleTitleKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
}

export function useFlowProjectTitle({
  projectId,
  projectName,
}: UseFlowProjectTitleOptions): UseFlowProjectTitleReturn {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const [titleValue, setTitleValue] = useState<string>(projectName);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const updateProjectMutation = useUpdateFlowProject();
  const isSavingRef = useRef(false);

  const [savedTitle, setSavedTitle] = useState(projectName);
  if (savedTitle !== projectName) {
    setSavedTitle(projectName);
    setTitleValue(projectName);
  }

  const saveTitle = useCallback(() => {
    if (projectId === "new" || isSavingRef.current) return;

    const trimmedTitle = titleValue.trim();

    // 如果为空，还原为原名称
    if (!trimmedTitle) {
      setTitleValue(projectName || tTools("names.untitledProject"));
      return;
    }

    // 如果没有变化，不保存
    if (trimmedTitle === projectName) {
      return;
    }

    isSavingRef.current = true;
    updateProjectMutation.mutate(
      { projectId, name: trimmedTitle },
      {
        onSettled: () => {
          isSavingRef.current = false;
        },
      }
    );
  }, [projectId, titleValue, projectName, updateProjectMutation, tTools]);

  const handleTitleChange = (e: ChangeEvent<HTMLInputElement>) => {
    // 允许用户输入任何内容，包括空字符串
    setTitleValue(e.target.value);
  };

  const handleTitleBlur = () => {
    // 失去焦点时判断是否为空，如果为空则还原名称
    saveTitle();
  };

  const handleTitleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      titleInputRef.current?.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setTitleValue(projectName || tTools("names.untitledProject"));
      titleInputRef.current?.blur();
    }
  };

  return {
    titleValue,
    titleInputRef,
    handleTitleChange,
    handleTitleBlur,
    handleTitleKeyDown,
  };
}

