"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";
import { IconInbox, IconMusic, IconPlus, IconVideo } from "@/components/icons";
import { Skeleton } from "@canvas/components/ui/skeleton";
import { Empty, EmptyDescription, EmptyMedia } from "@canvas/components/ui/empty";
import { AssetGridCover } from "@canvas/components/assets/AssetGridCover";
import { SubjectEditorDialog } from "@canvas/components/subjects/SubjectEditorDialog";
import { useSubjects } from "@canvas/hooks/api/useSubjects";
import { cn } from "@canvas/lib/utils";
import { SUBJECT_CATEGORIES, type SubjectAsset, type SubjectCategory } from "@canvas/types/subject";

const GRID_CLASS = "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6";

export function SubjectLibrary() {
  const t = useTranslations("flow.subjects");
  const [category, setCategory] = useState<SubjectCategory | "all">("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<SubjectAsset | null>(null);
  const { data: allSubjects = [], isPending } = useSubjects();

  const subjects = useMemo(
    () => (category === "all" ? allSubjects : allSubjects.filter((subject) => subject.category === category)),
    [allSubjects, category],
  );
  const counts = useMemo(() => {
    const next = { all: allSubjects.length } as Record<SubjectCategory | "all", number>;
    for (const value of SUBJECT_CATEGORIES) next[value] = 0;
    for (const subject of allSubjects) next[subject.category] += 1;
    return next;
  }, [allSubjects]);

  const openCreate = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (subject: SubjectAsset) => {
    setEditing(subject);
    setEditorOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-full bg-muted/45 p-1">
          <CategoryChip active={category === "all"} count={counts.all} onClick={() => setCategory("all")}>
            {t("all")}
          </CategoryChip>
          {SUBJECT_CATEGORIES.map((value) => (
            <CategoryChip
              key={value}
              active={category === value}
              count={counts[value]}
              onClick={() => setCategory(value)}
            >
              {t(`category.${value}`)}
            </CategoryChip>
          ))}
        </div>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-sm text-zinc-950 hover:bg-zinc-200"
          onClick={openCreate}
        >
          <IconPlus className="size-4" />
          {t("add")}
        </button>
      </div>

      {isPending ? (
        <div className={cn("grid gap-3", GRID_CLASS)}>
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="aspect-square w-full rounded-xl" />
          ))}
        </div>
      ) : subjects.length === 0 ? (
        <Empty className="h-full min-h-48 border-none">
          <EmptyMedia variant="icon">
            <IconInbox className="size-5 text-muted-foreground" />
          </EmptyMedia>
          <EmptyDescription>{category === "all" ? t("empty") : t("emptyCategory")}</EmptyDescription>
        </Empty>
      ) : (
        <div className={cn("grid gap-3", GRID_CLASS)}>
          {subjects.map((subject) => (
            <SubjectCard key={subject.id} subject={subject} onOpen={() => openEdit(subject)} />
          ))}
        </div>
      )}

      <SubjectEditorDialog open={editorOpen} onOpenChange={setEditorOpen} subject={editing} />
    </div>
  );
}

function SubjectCard({ subject, onOpen }: { subject: SubjectAsset; onOpen: () => void }) {
  const t = useTranslations("flow.subjects");
  const cover = subject.images[0];
  const chips = [
    { key: "category", label: t(`category.${subject.category}`) },
    subject.images.length > 1
      ? { key: "images", label: t("imageCount", { count: subject.images.length }) }
      : null,
    subject.audio ? { key: "audio", label: t("hasAudio") } : null,
    subject.video ? { key: "video", label: t("hasVideo") } : null,
  ].filter((chip): chip is { key: string; label: string } => Boolean(chip));

  return (
    <button
      type="button"
      title={t("edit")}
      className="group/card relative aspect-square w-full overflow-hidden rounded-xl border border-border/60 bg-muted/30 text-left"
      onClick={onOpen}
    >
      <div className="pointer-events-none absolute inset-0">
        <AssetGridCover
          ossUrl={cover?.url || subject.video?.url || subject.audio?.url}
          fileType={cover ? "image" : subject.video ? "video" : subject.audio ? "audio" : "image"}
          alt={subject.name}
          sizes="200px"
        />
      </div>
      <span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
        {t(`category.${subject.category}`)}
      </span>
      {subject.video ? (
        <span className="absolute right-2 top-2 flex items-center rounded-md bg-black/60 px-1.5 py-0.5 text-white">
          <IconVideo className="size-3" />
        </span>
      ) : subject.audio ? (
        <span className="absolute right-2 top-2 flex items-center rounded-md bg-black/60 px-1.5 py-0.5 text-white">
          <IconMusic className="size-3" />
        </span>
      ) : null}
      <div className="absolute inset-x-0 bottom-0 translate-y-1 bg-linear-to-t from-black/85 via-black/55 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition-all group-hover/card:translate-y-0 group-hover/card:opacity-100 group-focus-visible/card:opacity-100">
        <p className="line-clamp-2 text-[11px] leading-snug text-white/90">{subject.name}</p>
        {subject.description ? (
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-white/70">{subject.description}</p>
        ) : null}
        {chips.length ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {chips.map((chip) => (
              <span key={chip.key} className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-white/80">
                {chip.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </button>
  );
}

function CategoryChip({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn(
        "rounded-full px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground",
        active && "bg-accent text-accent-foreground",
      )}
      onClick={onClick}
    >
      {children}
      <span className="ml-1 opacity-60">{count}</span>
    </button>
  );
}
