"use client";

import { useTranslations } from "next-intl";

import * as React from "react";
import { useRouter } from "@canvas/i18n/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Button } from "@canvas/components/ui/button";
import { Input } from "@canvas/components/ui/input";
import { Label } from "@canvas/components/ui/label";
import type { FlowProject } from "@canvas/lib/api/flow";
import { useCopyFlowProject } from "@canvas/hooks/api/useFlowCanvasJobs";
import { flowProjectToRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";

/**
 * 个人：仅 owner（与后端 createCopyJob 一致，edit grant 不可复制）。
 * 团队：owner / admin / edit grant 可复制；view grant 不可。
 * 团队 admin 在列表 RPC 上常显示 permission=view（无点名 grant），须优先看 canAdminFlow。
 */
export function canCopyFlowProject(
  project: FlowProject,
  workspace: "personal" | "team",
  canAdminFlow: boolean,
  currentUserId?: string | null,
): boolean {
  if (workspace === "team") {
    if (canAdminFlow) return true;
    if (project.permission === "view") return false;
    return project.permission === "edit" || project.permission == null;
  }

  const userId = currentUserId?.trim();
  if (!userId) return false;
  if (project.permission === "view") return false;
  return project.owner_type === "user" && project.owner_id === userId;
}

export function defaultCopyProjectName(sourceName: string, copyWord: string): string {
  const trimmed = sourceName.trim();
  if (!trimmed) return copyWord;
  return `${trimmed} ${copyWord}`;
}

export type CopyFlowProjectDialogProps = {
  project: FlowProject;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CopyFlowProjectDialog(props: Parameters<typeof CopyFlowProjectDialogForm>[0]) {
  return props.open ? <CopyFlowProjectDialogForm key={props.project?.id} {...props} /> : null;
}

function CopyFlowProjectDialogForm({
  project,
  open,
  onOpenChange,
}: CopyFlowProjectDialogProps) {
  const t = useTranslations("flow");
  const router = useRouter();
  const copyMutation = useCopyFlowProject();
  const [copyName, setCopyName] = React.useState(() =>
    defaultCopyProjectName(project.name, t("copy.word")),
  );

  const handleOpenChange = (next: boolean) => {
    if (!next && copyMutation.isPending) return;
    onOpenChange(next);
  };

  const handleConfirm = async () => {
    const trimmed = copyName.trim();
    if (!trimmed) {
      toast.error(t("copy.empty"));
      return;
    }

    try {
      await copyMutation.mutateAsync({
        projectId: project.id,
        name: trimmed,
        requestScope: flowProjectToRequestScope(project),
      });
      toast.success(t("copy.created"), {
        action: {
          label: t("copy.view"),
          onClick: () => router.push("/flow/canvas-jobs"),
        },
      });
      handleOpenChange(false);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("copy.createFailed");
      toast.error(message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="gap-0 border-white/10 bg-background p-6 sm:max-w-md">
        <DialogHeader className="pb-4">
          <DialogTitle>{t("copy.title")}</DialogTitle>
          <DialogDescription>
            {t("copy.body", { name: project.name })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 pb-4">
          <Label htmlFor="copy-project-name">{t("copy.nameLabel")}</Label>
          <Input
            id="copy-project-name"
            value={copyName}
            onChange={(e) => setCopyName(e.target.value)}
            disabled={copyMutation.isPending}
            maxLength={200}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleConfirm();
              }
            }}
          />
        </div>

        <DialogFooter className="flex w-full flex-row gap-3 pt-2 sm:flex-row sm:justify-stretch sm:space-x-0">
          <Button
            type="button"
            variant="outline"
            className="min-w-0 flex-1"
            disabled={copyMutation.isPending}
            onClick={() => handleOpenChange(false)}
          >
            {t("copy.cancel")}
          </Button>
          <Button
            type="button"
            className="min-w-0 flex-1"
            disabled={copyMutation.isPending}
            onClick={() => void handleConfirm()}
          >
            {copyMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("copy.submitting")}
              </>
            ) : (
              t("copy.confirm")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
