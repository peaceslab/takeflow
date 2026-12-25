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
import { Label } from "@canvas/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@canvas/components/ui/select";
import type { FlowProject } from "@canvas/lib/api/flow";
import type { TeamInfo } from "@canvas/lib/api/teams";
import { useMigrateFlowProject } from "@canvas/hooks/api/useFlowCanvasJobs";
import { flowProjectToRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";

/** 仅个人空间、且为个人 owner 时可迁入团队 */
export function canMigrateFlowProject(
  project: FlowProject,
  workspace: "personal" | "team",
  currentUserId?: string | null,
): boolean {
  if (workspace !== "personal") return false;
  if (!currentUserId) return false;
  return project.owner_type === "user" && project.owner_id === currentUserId;
}

export type MigrateFlowProjectDialogProps = {
  project: FlowProject;
  teams: TeamInfo[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function MigrateFlowProjectDialog(props: Parameters<typeof MigrateFlowProjectDialogForm>[0]) {
  return props.open ? <MigrateFlowProjectDialogForm key={props.project?.id} {...props} /> : null;
}

function MigrateFlowProjectDialogForm({
  project,
  teams,
  open,
  onOpenChange,
}: MigrateFlowProjectDialogProps) {
  const t = useTranslations("flow");
  const router = useRouter();
  const migrateMutation = useMigrateFlowProject();
  const [teamChoice, setTargetTeamId] = React.useState("");
  const targetTeamId = teams.some(team => team.id === teamChoice) ? teamChoice : teams[0]?.id ?? "";

  const handleOpenChange = (next: boolean) => {
    if (!next && migrateMutation.isPending) return;
    onOpenChange(next);
  };

  const canSubmit = Boolean(targetTeamId) && !migrateMutation.isPending;

  const handleConfirm = async () => {
    if (!targetTeamId) {
      toast.error(t("migrate.pickTeam"));
      return;
    }

    try {
      await migrateMutation.mutateAsync({
        projectId: project.id,
        targetTeamId,
        requestScope: flowProjectToRequestScope(project),
      });
      toast.success(t("migrate.created"), {
        action: {
          label: t("migrate.view"),
          onClick: () => router.push("/flow/canvas-jobs"),
        },
      });
      handleOpenChange(false);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("migrate.createFailed");
      toast.error(message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="gap-0 border-white/10 bg-background p-6 sm:max-w-md">
        <DialogHeader className="pb-4">
          <DialogTitle>{t("migrate.title")}</DialogTitle>
          <DialogDescription>
            {t("migrate.body", { name: project.name })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 pb-4">
          <Label htmlFor="migrate-target-team">{t("migrate.teamLabel")}</Label>
          <Select
            value={targetTeamId}
            onValueChange={setTargetTeamId}
            disabled={migrateMutation.isPending || teams.length === 0}
          >
            <SelectTrigger id="migrate-target-team">
              <SelectValue placeholder={t("migrate.placeholder")} />
            </SelectTrigger>
            <SelectContent>
              {teams.map((team) => (
                <SelectItem key={team.id} value={team.id}>
                  {team.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <DialogFooter className="flex w-full flex-row gap-3 pt-2 sm:flex-row sm:justify-stretch sm:space-x-0">
          <Button
            type="button"
            variant="outline"
            className="min-w-0 flex-1"
            disabled={migrateMutation.isPending}
            onClick={() => handleOpenChange(false)}
          >
            {t("migrate.cancel")}
          </Button>
          <Button
            type="button"
            className="min-w-0 flex-1"
            disabled={!canSubmit}
            onClick={() => void handleConfirm()}
          >
            {migrateMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("migrate.submitting")}
              </>
            ) : (
              t("migrate.confirm")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
