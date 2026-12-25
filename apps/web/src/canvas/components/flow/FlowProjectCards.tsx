"use client";

import Image from "next/image";
import { Link } from "@canvas/i18n/navigation";
import {
  IconCanvas,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconFolderInput,
  IconFolderPlus,
  IconGlobe,
  IconLock,
  IconMore,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUpload,
} from "@/components/icons";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { extractFileExtension } from "@canvas/lib/utils";
import { getOssImageResizeUrl, getOssVideoPosterUrl } from "@canvas/lib/api/oss";
import { AudioWaveform } from "./AudioWaveform";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@canvas/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import { Button } from "@canvas/components/ui/button";
import { Badge } from "@canvas/components/ui/badge";
import {
  useDeleteFlowProject,
  useUpdateFlowProject,
  useCreateFlowFolder,
  useUpdateFlowFolder,
  useDeleteFlowFolder,
} from "@canvas/hooks/api/useFlow";
import { cn } from "@canvas/lib/utils";
import type { FlowFolder, FlowProject } from "@canvas/lib/api/flow";
import { useContextStore } from "@canvas/stores/contextStore";
import { buildScopedListUrl } from "@canvas/hooks/useWorkspaceScopeFromUrl";
import { CopyFlowProjectDialog } from "@canvas/components/flow/CopyFlowProjectDialog";
import { MigrateFlowProjectDialog } from "@canvas/components/flow/MigrateFlowProjectDialog";
import type { TeamInfo } from "@canvas/lib/api/teams";
import { UserAvatar } from "@canvas/app/components/UserAvatar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";

/** 没有封面，或封面加载失败时显示的默认缩略图。 */
function CanvasCoverPlaceholder() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#2b2b2b] text-white/80">
      <IconCanvas className="size-4" />
    </div>
  );
}

function formatCanvasCardDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}月${day}日修改`;
}

function CoverImage({
  src,
  fallbackSrc,
  alt,
}: {
  src: string;
  fallbackSrc: string;
  alt: string;
}) {
  const [current, setCurrent] = useState(src);
  const [failed, setFailed] = useState(false);


  if (failed) return <CanvasCoverPlaceholder />;

  return (
    <Image
      src={current}
      alt={alt}
      fill
      className="object-cover"
      unoptimized
      onError={() => {
        if (fallbackSrc && current !== fallbackSrc) {
          setCurrent(fallbackSrc);
          return;
        }
        setFailed(true);
      }}
    />
  );
}

/** 画布列表卡片：封面铺满，名称叠在底部 */
const FLOW_CARD_SHELL_CLASS =
  "group relative h-[140px] w-[250px] overflow-hidden rounded-xl bg-[#2b2b2b] p-0";
const FLOW_CARD_MEDIA_CLASS = "absolute inset-0 z-0";
const FLOW_CARD_FOOTER_CLASS =
  "pointer-events-none absolute inset-x-0 bottom-0 z-2 bg-linear-to-t from-black/75 via-black/30 to-transparent px-3 pb-2.5 pt-10";
const FLOW_CARD_META_SLOT_CLASS =
  "grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out group-hover:grid-rows-[1fr] group-has-data-[state=open]:grid-rows-[1fr]";
const FLOW_CARD_META_CLIP_CLASS = "min-h-0 overflow-hidden";
const FLOW_CARD_META_CLASS =
  "truncate pt-0.5 text-[11px] leading-4 text-white/55 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-100 group-has-data-[state=open]:opacity-100 group-has-data-[state=open]:delay-0";
const FLOW_CARD_MENU_CLASS =
  "absolute right-1.5 top-1.5 z-20 opacity-0 transition-opacity group-hover:opacity-100 has-data-[state=open]:opacity-100";

/** 卡片内联标题：无边框/无内边距，避免与标题文案切换时布局错位 */
const FLOW_CARD_TITLE_INPUT_CLASS =
  "min-h-5 w-full min-w-0 border-0 bg-transparent p-0 text-[13px] font-medium leading-snug text-white shadow-none outline-none ring-0 ring-offset-0 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0";

/** 下拉关闭后 Radix 会把焦点还给触发按钮，需延后多次尝试才能把光标送进标题 input */
function useRenameTitleFocus(
  editingTitle: boolean,
  inputRef: React.RefObject<HTMLInputElement | null>,
) {
  useLayoutEffect(() => {
    if (!editingTitle) return;
    const focusTitle = () => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.select();
    };
    focusTitle();
    const ids = [
      window.setTimeout(focusTitle, 0),
      window.setTimeout(focusTitle, 50),
      window.setTimeout(focusTitle, 120),
      window.setTimeout(focusTitle, 280),
    ];
    return () => ids.forEach(clearTimeout);
  }, [editingTitle, inputRef]);
}

/** 须挂在 Dropdown 外：菜单关闭会卸载 Content，曾放在内的 Dialog 会随子树卸掉导致无法打开 */
function FlowProjectMoveDialog({
  open,
  onOpenChange,
  project,
  foldersForMove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: FlowProject;
  foldersForMove: FlowFolder[];
}) {
  const t = useTranslations("flow");
  const [selection, setSelection] = useState<"root" | "new" | string | null>(
    null,
  );

  const updateMutation = useUpdateFlowProject();
  const createFolderMutation = useCreateFlowFolder();

  const siblingFolders = useMemo(
    () => foldersForMove.filter((f) => f.id !== project.folder_id),
    [foldersForMove, project.folder_id],
  );

  /** 列表 API 返回的 folder_id：团队为共享列，个人可能含 positions 语义 */
  const projectInFolder = project.folder_id != null;

  const hasFolderList = !projectInFolder && siblingFolders.length > 0;

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
    if (!next) setSelection(null);
  };

  const isBusy = updateMutation.isPending || createFolderMutation.isPending;

  const handleContinue = async () => {
    if (!selection) {
      toast.error(t("projectCards.pickTarget"));
      return;
    }
    try {
      if (selection === "new") {
        const folder = await createFolderMutation.mutateAsync({
          name: t("projectCards.untitledFolder"),
        });
        await updateMutation.mutateAsync({
          projectId: project.id,
          folder_id: folder.id,
        });
      } else if (selection === "root") {
        await updateMutation.mutateAsync({
          projectId: project.id,
          folder_id: "root",
        });
      } else {
        await updateMutation.mutateAsync({
          projectId: project.id,
          folder_id: selection,
        });
      }
      toast.success(t("projectCards.moved"));
      handleOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("projectCards.failed"));
    }
  };

  /** 未选中：虚线边框；选中：实线边框 + 浅底 */
  const rowClass = (active: boolean) =>
    cn(
      "flex w-full rounded-lg border border-border p-3 text-left text-sm transition-colors",
      "outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0",
      active
        ? "border-solid bg-muted/40 text-foreground"
        : "border-dashed bg-transparent hover:bg-muted/40",
    );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="gap-0 border-white/10 bg-background p-6 w-full max-w-[350px] sm:max-w-[350px] [&>button.absolute>svg]:size-[18px]">
          <DialogHeader className="pb-4">
            <DialogTitle>{t("projectCards.moveTo")}</DialogTitle>
            <DialogDescription className="sr-only">
              {t("projectCards.moveHelp")}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-72 space-y-2 overflow-y-auto pb-4">
            {projectInFolder ? (
              <button
                type="button"
                disabled={isBusy}
                className={cn(
                  rowClass(selection === "root"),
                )}
                onClick={() => setSelection("root")}
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="font-medium text-foreground">
                      {t("projectCards.leaveFolder")}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t("projectCards.backToRoot")}
                    </div>
                  </div>
                    <IconUpload className="size-[18px] shrink-0 text-muted-foreground" />
                </div>
              </button>
            ) : hasFolderList ? (
              <>
                {siblingFolders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    disabled={isBusy}
                    className={cn(
                      rowClass(selection === f.id),
                      "flex-col items-start gap-1.5",
                    )}
                    onClick={() => setSelection(f.id)}
                  >
                    <span className="line-clamp-2 w-full break-all font-medium">
                      {f.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t("projectCards.projectCount", { count: f.project_count ?? 0 })}
                    </span>
                  </button>
                ))}
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  className={cn(
                    rowClass(selection === "new"),
                  )}
                  onClick={() => setSelection("new")}
                >
                  <div className="flex w-full items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="font-medium text-foreground">
                        {t("projectCards.newFolder")}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t("projectCards.createAndMove")}
                      </div>
                    </div>
                    <IconFolderPlus className="size-[18px] shrink-0 text-muted-foreground" />
                  </div>
                </button>
              </>
            )}
          </div>

          <DialogFooter className="flex w-full flex-row gap-3 pt-4 sm:flex-row sm:justify-stretch sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              className="min-w-0 flex-1"
              disabled={isBusy}
              onClick={() => handleOpenChange(false)}
            >
              {t("projectCards.cancel")}
            </Button>
            <Button
              type="button"
              className="min-w-0 flex-1 border-0 bg-white! text-neutral-950! shadow-xs hover:bg-neutral-100! focus-visible:ring-neutral-400/40 dark:bg-white! dark:text-neutral-950! dark:hover:bg-neutral-100!"
              disabled={isBusy || selection === null}
              onClick={() => void handleContinue()}
            >
              {isBusy ? (
                <>
                  <IconRefresh className="mr-2 size-[18px] animate-spin" />
                  {t("projectCards.working")}
                </>
              ) : (
                t("projectCards.continue")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
    </Dialog>
  );
}

function FlowProjectCardMenu({
  project,
  enableDelete,
  enableRename,
  enableCopy,
  enableMigrate,
  teamsForMigrate = [],
  enableAdminHiddenToggle,
  enablePrivateToggle,
  enablePublicToggle,
  onRequestRename,
  renameTitleInputRef,
  foldersForMove,
}: {
  project: FlowProject;
  enableDelete: boolean;
  enableRename?: boolean;
  enableCopy?: boolean;
  enableMigrate?: boolean;
  teamsForMigrate?: TeamInfo[];
  /** 团队 admin+：「隐藏」→ is_admin_hidden */
  enableAdminHiddenToggle?: boolean;
  /** 团队 super_admin：「仅自己可见」→ is_hidden */
  enablePrivateToggle?: boolean;
  enablePublicToggle?: boolean;
  onRequestRename?: () => void;
  /** 重命名时用于菜单关闭后把焦点交给标题 input（与父组件 `titleInputRef` 同源） */
  renameTitleInputRef?: React.RefObject<HTMLInputElement | null>;
  foldersForMove: FlowFolder[];
}) {
  const t = useTranslations("flow");
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [migrateDialogOpen, setMigrateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const pendingRenameFocusRef = useRef(false);
  const deleteProjectMutation = useDeleteFlowProject();
  const updateProjectMutation = useUpdateFlowProject();

  const moveDestinationCount = useMemo(() => {
    if (project.folder_id != null) return 1;
    const siblings = foldersForMove.filter((f) => f.id !== project.folder_id);
    let n = siblings.length;
    if (siblings.length === 0) n += 1;
    return n;
  }, [project.folder_id, foldersForMove]);

  const handleConfirmDelete = async () => {
    try {
      await deleteProjectMutation.mutateAsync(project.id);
      toast.success(t("projectCards.projectDeleted"));
      setDeleteDialogOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : t("projectCards.deleteFailed");
      toast.error(message);
    }
  };

  const showMenu =
    enableDelete ||
    enableCopy ||
    enableMigrate ||
    enableAdminHiddenToggle ||
    enablePrivateToggle ||
    enablePublicToggle ||
    Boolean(enableRename && onRequestRename) ||
    moveDestinationCount > 0;

  const migrateMenuDisabled = teamsForMigrate.length === 0;

  if (!showMenu) return null;

  const handleToggleAdminHidden = async () => {
    const nextHidden = !project.is_admin_hidden;
    try {
      await updateProjectMutation.mutateAsync({
        projectId: project.id,
        is_admin_hidden: nextHidden,
      });
      toast.success(nextHidden ? t("projectCards.hidden") : t("projectCards.unhidden"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("projectCards.failed"));
    }
  };

  const handleTogglePrivate = async () => {
    const nextHidden = !project.is_hidden;
    try {
      await updateProjectMutation.mutateAsync({
        projectId: project.id,
        is_hidden: nextHidden,
      });
      toast.success(
        nextHidden ? t("projectCards.privateOn") : t("projectCards.privateOff"),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("projectCards.failed"));
    }
  };

  const handleSetTeamPublic = async (level: 'view' | 'edit') => {
    try {
      await updateProjectMutation.mutateAsync({
        projectId: project.id,
        is_team_public: true,
        team_public_permission: level,
      });
      toast.success(level === 'edit' ? t("projectCards.teamEdit") : t("projectCards.teamView"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("projectCards.failed"));
    }
  };

  const handleCancelTeamPublic = async () => {
    try {
      await updateProjectMutation.mutateAsync({
        projectId: project.id,
        is_team_public: false,
      });
      toast.success(t("projectCards.teamOff"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("projectCards.failed"));
    }
  };

  return (
    <>
      <div className={FLOW_CARD_MENU_CLASS}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-black/35 hover:text-white"
              aria-label={t("projectCards.more")}
            >
              <IconMore className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            onCloseAutoFocus={(e) => {
              if (pendingRenameFocusRef.current) {
                e.preventDefault();
                pendingRenameFocusRef.current = false;
                const ref = renameTitleInputRef;
                window.setTimeout(() => {
                  const el = ref?.current;
                  if (!el) return;
                  el.focus({ preventScroll: true });
                  el.select();
                }, 0);
              }
            }}
          >
            {enableRename && onRequestRename ? (
              <DropdownMenuItem
                onSelect={() => {
                  pendingRenameFocusRef.current = true;
                  queueMicrotask(() => {
                    onRequestRename();
                  });
                }}
              >
                <IconPencil className="h-4 w-4" />
                {t("projectCards.rename")}
              </DropdownMenuItem>
            ) : null}
            {moveDestinationCount > 0 ? (
              <DropdownMenuItem
                onSelect={() => {
                  setMoveDialogOpen(true);
                }}
              >
                <IconFolderInput className="h-4 w-4" />
                {t("projectCards.moveTo")}
              </DropdownMenuItem>
            ) : null}
            {enableCopy ? (
              <DropdownMenuItem
                onSelect={() => {
                  setCopyDialogOpen(true);
                }}
              >
                <IconCopy className="h-4 w-4" />
                {t("projectCards.copyCanvas")}
              </DropdownMenuItem>
            ) : null}
            {enableMigrate ? (
              <DropdownMenuItem
                disabled={migrateMenuDisabled}
                title={migrateMenuDisabled ? t("projectCards.joinTeam") : undefined}
                onSelect={() => {
                  if (migrateMenuDisabled) return;
                  setMigrateDialogOpen(true);
                }}
              >
                <IconUpload className="h-4 w-4" />
                {migrateMenuDisabled ? t("projectCards.migrateNeedTeam") : t("projectCards.migrate")}
              </DropdownMenuItem>
            ) : null}
            {enableAdminHiddenToggle ? (
              <DropdownMenuItem onSelect={() => void handleToggleAdminHidden()}>
                {project.is_admin_hidden ? (
                  <IconEye className="h-4 w-4" />
                ) : (
                  <IconEyeOff className="h-4 w-4" />
                )}
                {project.is_admin_hidden ? t("projectCards.unhide") : t("projectCards.hide")}
              </DropdownMenuItem>
            ) : null}
            {enablePrivateToggle ? (
              <DropdownMenuItem onSelect={() => void handleTogglePrivate()}>
                {project.is_hidden ? (
                  <IconEye className="h-4 w-4" />
                ) : (
                  <IconLock className="h-4 w-4" />
                )}
                {project.is_hidden ? t("projectCards.unprivate") : t("projectCards.privateOnly")}
              </DropdownMenuItem>
            ) : null}
            {enablePublicToggle ? (
              project.is_team_public ? (
                <DropdownMenuItem onSelect={() => void handleCancelTeamPublic()}>
                  <IconGlobe className="h-4 w-4" />
                  {t("projectCards.cancelPublic")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <IconGlobe className="h-4 w-4" />
                    {t("projectCards.makePublic")}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem onSelect={() => void handleSetTeamPublic('view')}>
                      {t("projectCards.viewOnly")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void handleSetTeamPublic('edit')}>
                      {t("projectCards.canEdit")}
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )
            ) : null}
            {enableDelete ? (
              <DropdownMenuItem
                onSelect={() => {
                  setDeleteDialogOpen(true);
                }}
              >
                <IconTrash className="h-4 w-4" />
                {t("projectCards.delete")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {moveDestinationCount > 0 ? (
        <FlowProjectMoveDialog
          open={moveDialogOpen}
          onOpenChange={setMoveDialogOpen}
          project={project}
          foldersForMove={foldersForMove}
        />
      ) : null}

      {enableCopy ? (
        <CopyFlowProjectDialog
          open={copyDialogOpen}
          onOpenChange={setCopyDialogOpen}
          project={project}
        />
      ) : null}

      {enableMigrate && !migrateMenuDisabled ? (
        <MigrateFlowProjectDialog
          open={migrateDialogOpen}
          onOpenChange={setMigrateDialogOpen}
          project={project}
          teams={teamsForMigrate}
        />
      ) : null}

      {enableDelete ? (
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("projectCards.confirmDeleteProject")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("projectCards.deleteProjectBody", { name: project.name })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleteProjectMutation.isPending}>
                {t("projectCards.cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmDelete}
                disabled={deleteProjectMutation.isPending}
              >
                {deleteProjectMutation.isPending ? (
                  <>
                    <IconRefresh className="mr-2 h-4 w-4 animate-spin" />
                    {t("projectCards.deleting")}
                  </>
                ) : (
                  t("projectCards.delete")
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </>
  );
}

export function CreateFlowProjectCard({
  href = "/flow/new",
  label = "新建画布",
  className,
}: {
  href?: string;
  label?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        FLOW_CARD_SHELL_CLASS,
        "flex items-center justify-center transition-colors hover:bg-[#333333]",
        className,
      )}
    >
      <div className="flex flex-col items-center gap-1.5 text-white/80">
        <IconPlus className="size-4" />
        {label ? <p className="text-[12px] text-white/70">{label}</p> : null}
      </div>
    </Link>
  );
}

/** 列表工具栏：一键新建文件夹（默认名称「未命名文件夹」） */
export function CreateFolderToolbarButton({
  className,
  /** 团队根列表 H3 开启时，新建空夹需确认并关闭「隐藏空文件夹」 */
  hideEmptyFoldersActive = false,
  onTurnOffHideEmptyFolders,
}: {
  className?: string;
  hideEmptyFoldersActive?: boolean;
  onTurnOffHideEmptyFolders?: () => void;
}) {
  const t = useTranslations("flow");
  const createMutation = useCreateFlowFolder();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const createFolder = async () => {
    try {
      await createMutation.mutateAsync({
        name: t("projectCards.untitledFolder"),
      });
      toast.success(t("projectCards.folderCreated"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projectCards.createFailed"));
    }
  };

  const handleClick = () => {
    if (hideEmptyFoldersActive) {
      setConfirmOpen(true);
      return;
    }
    void createFolder();
  };

  const handleConfirmCreate = () => {
    onTurnOffHideEmptyFolders?.();
    setConfirmOpen(false);
    void createFolder();
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className={cn(
          "h-9 w-9 shrink-0 rounded-lg border-0 bg-input/80 text-foreground shadow-none hover:bg-input",
          className,
        )}
        aria-label={t("projectCards.newFolder")}
        disabled={createMutation.isPending}
        onClick={handleClick}
      >
        {createMutation.isPending ? (
          <IconRefresh className="h-4 w-4 animate-spin" />
        ) : (
          <IconFolderPlus className="h-4 w-4" />
        )}
      </Button>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("projectCards.newFolder")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("projectCards.hideEmptyBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={createMutation.isPending}>
              {t("projectCards.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleConfirmCreate();
              }}
              disabled={createMutation.isPending}
            >
              {t("projectCards.turnOffAndCreate")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function FlowFolderCard({
  folder,
  /** 团队：仅 admin+ 可删；个人：owner 可删 */
  enableDelete = false,
  /** 团队 admin+：「隐藏」→ is_admin_hidden */
  enableAdminHiddenToggle = false,
  /** 团队 super_admin：「仅自己可见」→ is_hidden */
  enablePrivateToggle = false,
  className,
}: {
  folder: FlowFolder;
  enableDelete?: boolean;
  enableAdminHiddenToggle?: boolean;
  enablePrivateToggle?: boolean;
  className?: string;
}) {
  const t = useTranslations("flow");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(folder.name);
  /** 重命名成功后列表缓存尚未更新时，用该值展示标题，避免闪回旧名 */
  const [renameTitleHold, setRenameTitleHold] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const pendingRenameFocusRef = useRef(false);
  const renameBusyRef = useRef(false);
  const updateMutation = useUpdateFlowFolder();
  const deleteMutation = useDeleteFlowFolder();
  const workspace = useContextStore((s) => s.workspace);
  const folderHref = buildScopedListUrl("/flow", workspace, {
    folderId: folder.id,
  });

  const [titleOwner, setTitleOwner] = useState(folder.id);
  if (titleOwner !== folder.id) {
    setTitleOwner(folder.id);
    setEditingTitle(false);
    setRenameTitleHold(null);
  } else if (renameTitleHold !== null && renameTitleHold === folder.name) {
    setRenameTitleHold(null);
  }

  useRenameTitleFocus(editingTitle, titleInputRef);

  const commitFolderRename = async () => {
    if (renameBusyRef.current) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      toast.error(t("projectCards.nameRequired"));
      setTitleDraft(folder.name);
      setEditingTitle(false);
      return;
    }
    if (trimmed === folder.name) {
      setEditingTitle(false);
      return;
    }
    renameBusyRef.current = true;
    try {
      await updateMutation.mutateAsync({ folderId: folder.id, name: trimmed });
      toast.success(t("projectCards.renamed"));
      setRenameTitleHold(trimmed);
      setEditingTitle(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projectCards.renameFailed"));
      setTitleDraft(folder.name);
      setEditingTitle(false);
    } finally {
      renameBusyRef.current = false;
    }
  };

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(folder.id);
      toast.success(t("projectCards.folderDeleted"));
      setDeleteOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projectCards.deleteFailed"));
    }
  };

  const handleToggleAdminHidden = async () => {
    const nextHidden = !folder.is_admin_hidden;
    try {
      await updateMutation.mutateAsync({
        folderId: folder.id,
        is_admin_hidden: nextHidden,
      });
      toast.success(nextHidden ? t("projectCards.hidden") : t("projectCards.unhidden"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projectCards.failed"));
    }
  };

  const handleTogglePrivate = async () => {
    const nextHidden = !folder.is_hidden;
    try {
      await updateMutation.mutateAsync({
        folderId: folder.id,
        is_hidden: nextHidden,
      });
      toast.success(
        nextHidden ? t("projectCards.privateOn") : t("projectCards.privateOff"),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projectCards.failed"));
    }
  };

  return (
    <div
      className={cn(
        FLOW_CARD_SHELL_CLASS,
        className,
      )}
    >
      {/* 整卡热区；重命名时关闭指针事件以免挡住输入框 */}
      <Link
        href={folderHref}
        className={cn(
          "absolute inset-0 z-1 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-white/20",
          editingTitle && "pointer-events-none",
        )}
        aria-label={t("projectCards.openFolder", { name: renameTitleHold ?? folder.name })}
      />

      <div className={FLOW_CARD_MENU_CLASS}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-black/35 hover:text-white"
              aria-label={t("projectCards.more")}
            >
              <IconMore className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            onCloseAutoFocus={(e) => {
              if (pendingRenameFocusRef.current) {
                e.preventDefault();
                pendingRenameFocusRef.current = false;
                window.setTimeout(() => {
                  const el = titleInputRef.current;
                  if (!el) return;
                  el.focus({ preventScroll: true });
                  el.select();
                }, 0);
              }
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                pendingRenameFocusRef.current = true;
                queueMicrotask(() => {
                  setTitleDraft(renameTitleHold ?? folder.name);
                  setEditingTitle(true);
                });
              }}
            >
              <IconPencil className="h-4 w-4" />
              {t("projectCards.rename")}
            </DropdownMenuItem>
            {enableAdminHiddenToggle ? (
              <DropdownMenuItem onSelect={() => void handleToggleAdminHidden()}>
                {folder.is_admin_hidden ? (
                  <IconEye className="h-4 w-4" />
                ) : (
                  <IconEyeOff className="h-4 w-4" />
                )}
                {folder.is_admin_hidden ? t("projectCards.unhide") : t("projectCards.hide")}
              </DropdownMenuItem>
            ) : null}
            {enablePrivateToggle ? (
              <DropdownMenuItem onSelect={() => void handleTogglePrivate()}>
                {folder.is_hidden ? (
                  <IconEye className="h-4 w-4" />
                ) : (
                  <IconLock className="h-4 w-4" />
                )}
                {folder.is_hidden ? t("projectCards.unprivate") : t("projectCards.privateOnly")}
              </DropdownMenuItem>
            ) : null}
            {enableDelete ? (
              <DropdownMenuItem
                onSelect={() => {
                  setDeleteOpen(true);
                }}
              >
                <IconTrash className="h-4 w-4" />
                {t("projectCards.delete")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className={FLOW_CARD_MEDIA_CLASS}>
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4">
          <Image
            src="/images/flow_card.svg"
            alt=""
            width={220}
            height={220}
            className="pointer-events-none h-12 w-auto max-w-16 shrink-0 object-contain opacity-90"
            draggable={false}
          />
        </div>

        {folder.is_admin_hidden ? (
          <Badge
            variant="secondary"
            className="pointer-events-none absolute left-2 top-2 z-20 border-white/10 bg-black/50 text-white"
          >
            {t("projectCards.hiddenBadge")}
          </Badge>
        ) : folder.is_hidden ? (
          <Badge
            variant="secondary"
            className="pointer-events-none absolute left-2 top-2 z-20 border-white/10 bg-black/50 text-white"
          >
            {t("projectCards.privateOnly")}
          </Badge>
        ) : null}
      </div>

      <div className={FLOW_CARD_FOOTER_CLASS}>
        {editingTitle ? (
          <input
            ref={titleInputRef}
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void commitFolderRename()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setTitleDraft(folder.name);
                setEditingTitle(false);
              }
              if (e.key === "Enter") {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              }
            }}
            disabled={updateMutation.isPending}
            className={cn(FLOW_CARD_TITLE_INPUT_CLASS, "pointer-events-auto")}
            aria-label={t("projectCards.folderName")}
            maxLength={200}
          />
        ) : (
          <p className="truncate text-[13px] font-medium leading-snug text-white">
            {renameTitleHold ?? folder.name}
          </p>
        )}
        <div className={cn(FLOW_CARD_META_SLOT_CLASS, editingTitle && "grid-rows-[1fr]")}>
          <div className={FLOW_CARD_META_CLIP_CLASS}>
            <p className={cn(FLOW_CARD_META_CLASS, editingTitle && "opacity-100 delay-0")}>
              {formatCanvasCardDate(folder.updated_at)}
              {" · "}
              {t("projectCards.projectCount", { count: folder.project_count ?? 0 })}
            </p>
          </div>
        </div>
      </div>

      {enableDelete ? (
        <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("projectCards.deleteFolder")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("projectCards.deleteFolderBody", { name: folder.name })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleteMutation.isPending}>
                {t("projectCards.cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => void handleDelete()}
                disabled={deleteMutation.isPending}
              >
                {t("projectCards.delete")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  );
}

export function FlowProjectCard({
  project,
  hrefBase = "/flow",
  className,
  showHoverOverlay = false,
  dateClassName,
  enableDelete = false,
  enableRename = false,
  enableCopy = false,
  enableMigrate = false,
  teamsForMigrate = [],
  enableAdminHiddenToggle = false,
  enablePrivateToggle = false,
  enablePublicToggle = false,
  foldersForMove = [],
  showCreatorAvatar = false,
}: {
  project: FlowProject;
  hrefBase?: string;
  className?: string;
  showHoverOverlay?: boolean;
  dateClassName?: string;
  enableDelete?: boolean;
  /** 与删除权限一致时可在菜单内联重命名标题 */
  enableRename?: boolean;
  enableCopy?: boolean;
  enableMigrate?: boolean;
  teamsForMigrate?: TeamInfo[];
  enableAdminHiddenToggle?: boolean;
  enablePrivateToggle?: boolean;
  enablePublicToggle?: boolean;
  /** 当前列表层级的文件夹，用于「移动」 */
  foldersForMove?: FlowFolder[];
  /** 团队上下文：底栏右下角展示创建人头像 */
  showCreatorAvatar?: boolean;
}) {
  const t = useTranslations("flow");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.name);
  const [renameTitleHold, setRenameTitleHold] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const renameBusyRef = useRef(false);
  const updateMutation = useUpdateFlowProject();

  const projectHref = `${hrefBase}/${project.id}`;

  const [titleOwner, setTitleOwner] = useState(project.id);
  if (titleOwner !== project.id) {
    setTitleOwner(project.id);
    setEditingTitle(false);
    setRenameTitleHold(null);
  } else if (renameTitleHold !== null && renameTitleHold === project.name) {
    setRenameTitleHold(null);
  }

  useRenameTitleFocus(editingTitle, titleInputRef);

  const commitProjectRename = async () => {
    if (!enableRename || renameBusyRef.current) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      toast.error(t("projectCards.nameRequired"));
      setTitleDraft(project.name);
      setEditingTitle(false);
      return;
    }
    if (trimmed === project.name) {
      setEditingTitle(false);
      return;
    }
    renameBusyRef.current = true;
    try {
      await updateMutation.mutateAsync({
        projectId: project.id,
        name: trimmed,
      });
      toast.success(t("projectCards.renamed"));
      setRenameTitleHold(trimmed);
      setEditingTitle(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projectCards.renameFailed"));
      setTitleDraft(project.name);
      setEditingTitle(false);
    } finally {
      renameBusyRef.current = false;
    }
  };

  return (
    <div
      className={cn(
        FLOW_CARD_SHELL_CLASS,
        className,
      )}
    >
      <FlowProjectCardMenu
        project={project}
        enableDelete={enableDelete}
        enableRename={enableRename}
        enableCopy={enableCopy}
        enableMigrate={enableMigrate}
        teamsForMigrate={teamsForMigrate}
        enableAdminHiddenToggle={enableAdminHiddenToggle}
        enablePrivateToggle={enablePrivateToggle}
        enablePublicToggle={enablePublicToggle}
        onRequestRename={
          enableRename
            ? () => {
                setTitleDraft(renameTitleHold ?? project.name);
                setEditingTitle(true);
              }
            : undefined
        }
        renameTitleInputRef={titleInputRef}
        foldersForMove={foldersForMove}
      />

      <Link
        href={projectHref}
        className={cn(
          "absolute inset-0 z-1 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-white/20",
          editingTitle && enableRename && "pointer-events-none",
        )}
        aria-label={t("projectCards.openProject", { name: renameTitleHold ?? project.name })}
      />

      <div className={FLOW_CARD_MEDIA_CLASS}>
            {project.cover_url ? (
              (() => {
                const ext = extractFileExtension(project.cover_url);
                const imageExts = [
                  "jpg",
                  "jpeg",
                  "png",
                  "gif",
                  "webp",
                  "svg",
                  "bmp",
                ];
                const videoExts = [
                  "mp4",
                  "webm",
                  "mov",
                  "avi",
                  "mkv",
                  "flv",
                  "m4v",
                ];
                const audioExts = ["mp3", "wav", "m4a", "ogg", "aac", "flac"];

                if (imageExts.includes(ext)) {
                  const thumbUrl = getOssImageResizeUrl(project.cover_url, 640);
                  return (
                    <CoverImage
                      key={thumbUrl}
                      src={thumbUrl}
                      fallbackSrc={project.cover_url}
                      alt={project.name}
                    />
                  );
                } else if (videoExts.includes(ext)) {
                  const posterUrl = getOssVideoPosterUrl(
                    project.cover_url,
                    640,
                  );
                  return (
                    <Image
                      src={posterUrl}
                      alt={project.name}
                      fill
                      className="object-cover"
                      unoptimized
                      onError={(e) => {
                        const wrapper = (e.currentTarget as HTMLImageElement)
                          .parentElement;
                        if (!wrapper) return;
                        const video = document.createElement("video");
                        video.src = project.cover_url ?? "";
                        video.className = "h-full w-full object-cover";
                        video.muted = true;
                        video.playsInline = true;
                        wrapper.replaceChildren(video);
                      }}
                    />
                  );
                } else if (audioExts.includes(ext)) {
                  return (
                    <AudioWaveform
                      src={project.cover_url}
                      className="h-full w-full"
                      showPlayerControls={false}
                    />
                  );
                } else {
                  const thumbUrl = getOssImageResizeUrl(project.cover_url, 640);
                  return (
                    <CoverImage
                      key={thumbUrl}
                      src={thumbUrl}
                      fallbackSrc={project.cover_url}
                      alt={project.name}
                    />
                  );
                }
              })()
            ) : (
              <CanvasCoverPlaceholder />
            )}
            {showHoverOverlay ? (
              <div className="pointer-events-none absolute inset-0 z-10 bg-linear-to-t from-black/70 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            ) : null}
            {project.is_admin_hidden ? (
              <Badge
                variant="secondary"
                className="pointer-events-none absolute left-2 top-2 z-20 border-white/10 bg-black/50 text-white"
              >
                {t("projectCards.hiddenBadge")}
              </Badge>
            ) : project.is_hidden ? (
              <Badge
                variant="secondary"
                className="pointer-events-none absolute left-2 top-2 z-20 border-white/10 bg-black/50 text-white"
              >
                {project.owner_type === "team" ? t("projectCards.privateOnly") : t("projectCards.secret")}
              </Badge>
            ) : project.is_team_public ? (
              <Badge
                variant="secondary"
                className="pointer-events-none absolute left-2 top-2 z-20 border-white/10 bg-black/50 text-white"
              >
                {t("projectCards.public")}
              </Badge>
            ) : null}
      </div>
      <div className={cn(FLOW_CARD_FOOTER_CLASS, showCreatorAvatar && "pr-10")}>
        {editingTitle && enableRename ? (
          <input
            ref={titleInputRef}
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void commitProjectRename()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setTitleDraft(project.name);
                setEditingTitle(false);
              }
              if (e.key === "Enter") {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              }
            }}
            disabled={updateMutation.isPending}
            className={cn(FLOW_CARD_TITLE_INPUT_CLASS, "pointer-events-auto")}
            aria-label={t("projectCards.projectName")}
            maxLength={200}
          />
        ) : (
          <p className="truncate text-[13px] font-medium leading-snug text-white">
            {renameTitleHold ?? project.name}
          </p>
        )}
        <div className={cn(FLOW_CARD_META_SLOT_CLASS, editingTitle && "grid-rows-[1fr]")}>
          <div className={FLOW_CARD_META_CLIP_CLASS}>
            <p className={cn(FLOW_CARD_META_CLASS, dateClassName, editingTitle && "opacity-100 delay-0")}>
              {formatCanvasCardDate(project.updated_at)}
            </p>
          </div>
        </div>
        {showCreatorAvatar ? (
          <TooltipProvider delayDuration={300}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="pointer-events-auto absolute bottom-2 right-2">
                  <UserAvatar
                    avatarUrl={project.creator_avatar_url ?? null}
                    name={project.creator_username ?? null}
                    email={null}
                    size="sm"
                    className="h-5 w-5 text-[10px] ring-1 ring-white/10"
                  />
                </div>
              </TooltipTrigger>
              <TooltipContent side="top">
                {project.creator_username?.trim() || t("projectCards.creator")}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : null}
      </div>
    </div>
  );
}
