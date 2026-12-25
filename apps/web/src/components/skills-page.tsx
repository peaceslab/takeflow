"use client";

import { SkillsIcon } from "./workspace-icons";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconPlus, IconTrash } from "./icons";
import { SkillEditorDialog } from "./skill-editor-dialog";
import { fetchSystemSkills, type ListedSkill } from "@/lib/listed-skills";
import {
  draftFromDocument,
  parseSkillDocument,
  serializeSkillDocument,
  type SkillDraft,
  type SkillDocument,
} from "@/lib/skill-document";
import {
  USER_SKILLS_CHANGED_EVENT,
  deleteUserSkill,
  hydrateUserSkills,
  listUserSkills,
  saveUserSkill,
  type UserSkill,
} from "@/lib/user-skills";

type EditorState =
  | { mode: "create" }
  | { mode: "edit"; skill: UserSkill }
  | null;

export function SkillsPage() {
  const [systemSkills, setSystemSkills] = useState<ListedSkill[]>([]);
  const [catalog, setCatalog] = useState<ListedSkill[]>([]);
  const [userSkills, setUserSkills] = useState<UserSkill[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [editor, setEditor] = useState<EditorState>(null);
  const [editorError, setEditorError] = useState("");
  const [saving, setSaving] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  const reservedNames = useMemo(() => systemSkills.map((item) => item.name), [systemSkills]);
  const installed = useMemo(() => new Set(userSkills.map((item) => item.name)), [userSkills]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await hydrateUserSkills();
        const data = await fetchSystemSkills();
        if (cancelled) return;
        setUserSkills(listUserSkills());
        setSystemSkills(data.skills);
        setCatalog(data.catalog);
        setStatus("ready");
      } catch {
        if (cancelled) return;
        setSystemSkills([]);
        setCatalog([]);
        setStatus("error");
      }
    })();
    const refreshUser = () => setUserSkills(listUserSkills());
    window.addEventListener(USER_SKILLS_CHANGED_EVENT, refreshUser);
    return () => {
      cancelled = true;
      window.removeEventListener(USER_SKILLS_CHANGED_EVENT, refreshUser);
    };
  }, []);

  function remember(skill: UserSkill, message: string) {
    setUserSkills(listUserSkills());
    setNotice(message.replace("{name}", skill.title || skill.name));
  }

  function saveDraft(draft: SkillDraft, origin: UserSkill["origin"], sourceUrl?: string) {
    const saved = saveUserSkill({ ...draft, origin, sourceUrl }, reservedNames);
    remember(saved, origin === "created" ? "已保存「{name}」" : "已获取「{name}」");
    return saved;
  }

  async function onSaveEditor(draft: SkillDraft) {
    setSaving(true);
    setEditorError("");
    try {
      saveDraft(draft, editor?.mode === "edit" ? editor.skill.origin : "created");
      setEditor(null);
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function importDocument(skill: SkillDocument, origin: UserSkill["origin"], sourceUrl?: string) {
    if (reservedNames.includes(skill.name)) throw new Error(`「${skill.name}」是系统技能，不用再获取`);
    saveDraft(draftFromDocument(skill), origin, sourceUrl);
  }

  async function onUploadFiles(fileList: FileList | null, folder: boolean) {
    const files = Array.from(fileList || []);
    const skillFile = folder
      ? files.find((file) => file.name === "SKILL.md" || file.webkitRelativePath.endsWith("/SKILL.md"))
      : files[0];
    if (!skillFile) {
      setNotice(folder ? "文件夹里没有 SKILL.md" : "请选择 SKILL.md");
      return;
    }
    try {
      const parsed = parseSkillDocument(await skillFile.text());
      if (!parsed.ok) throw new Error(parsed.error);
      await importDocument(parsed.skill, "uploaded");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "上传失败");
    }
  }

  async function installCatalog(name: string) {
    try {
      const response = await fetch(`/api/skills?catalog=${encodeURIComponent(name)}`);
      const data = (await response.json()) as { skill?: SkillDocument; error?: string };
      if (!response.ok || !data.skill) throw new Error(data.error || "获取失败");
      await importDocument(data.skill, "catalog");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "获取失败");
    }
  }

  async function fetchFromLink() {
    setLinkBusy(true);
    setLinkError("");
    try {
      const response = await fetch("/api/skills/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: linkUrl }),
      });
      const data = (await response.json()) as { skill?: SkillDocument & { sourceUrl?: string }; error?: string };
      if (!response.ok || !data.skill) throw new Error(data.error || "获取失败");
      await importDocument(data.skill, "link", data.skill.sourceUrl);
      setLinkOpen(false);
      setLinkUrl("");
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "获取失败");
    } finally {
      setLinkBusy(false);
    }
  }

  function downloadSkill(skill: UserSkill) {
    const blob = new Blob([serializeSkillDocument(skill)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "SKILL.md";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 py-10">
      <div className="mx-auto w-full max-w-[800px]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium text-zinc-100">技能</h1>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              技能不会自动启用。在智能体输入框输入 <span className="text-zinc-300">/技能名</span>，或点底部的技能按钮选用。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setEditorError("");
                setEditor({ mode: "create" });
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-zinc-100 px-3.5 text-sm font-medium text-black"
            >
              <IconPlus className="size-4" />
              创建
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="h-9 rounded-full border border-white/10 px-3.5 text-sm text-zinc-200 hover:bg-white/8"
            >
              上传文件
            </button>
            <button
              type="button"
              onClick={() => folderRef.current?.click()}
              className="h-9 rounded-full border border-white/10 px-3.5 text-sm text-zinc-200 hover:bg-white/8"
            >
              上传文件夹
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkError("");
                setLinkOpen(true);
              }}
              className="h-9 rounded-full border border-white/10 px-3.5 text-sm text-zinc-200 hover:bg-white/8"
            >
              从链接获取
            </button>
          </div>
        </div>

        {notice ? <p className="mt-4 text-sm text-sky-300">{notice}</p> : null}

        <section className="mt-8">
          <h2 className="text-[13px] font-medium tracking-wide text-zinc-500">系统自带</h2>
          <div className="mt-3 space-y-3">
            {status === "loading" ? (
              <p className="text-sm text-zinc-500">正在读取技能…</p>
            ) : status === "error" ? (
              <p className="text-sm text-zinc-500">技能列表加载失败，请刷新后再看。</p>
            ) : systemSkills.length === 0 ? (
              <p className="text-sm text-zinc-500">还没有系统技能。</p>
            ) : (
              systemSkills.map((item) => <SkillCard key={item.name} skill={item} />)
            )}
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-[13px] font-medium tracking-wide text-zinc-500">技能库</h2>
          <p className="mt-2 text-sm text-zinc-500">点获取后会装进「我的技能」，之后就能在对话里选用。</p>
          <div className="mt-3 space-y-3">
            {status === "ready" && catalog.length === 0 ? (
              <p className="text-sm text-zinc-500">技能库是空的。</p>
            ) : (
              catalog.map((item) => (
                <SkillCard
                  key={item.name}
                  skill={item}
                  actionLabel={installed.has(item.name) ? "已获取" : "获取"}
                  actionDisabled={installed.has(item.name)}
                  onAction={() => void installCatalog(item.name)}
                />
              ))
            )}
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-[13px] font-medium tracking-wide text-zinc-500">我的技能</h2>
          <div className="mt-3 space-y-3">
            {userSkills.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-white/10 px-5 py-8 text-sm text-zinc-500">
                还没有自己的技能。可以创建、上传 SKILL.md，或从技能库、链接获取。
              </div>
            ) : (
              userSkills.map((item) => (
                <SkillCard
                  key={item.name}
                  skill={item}
                  actionLabel="编辑"
                  onAction={() => {
                    setEditorError("");
                    setEditor({ mode: "edit", skill: item });
                  }}
                  extra={
                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => downloadSkill(item)}
                        className="h-8 rounded-full border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/8"
                      >
                        导出
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm(`删除「${item.title || item.name}」？`)) return;
                          deleteUserSkill(item.name);
                          setUserSkills(listUserSkills());
                          setNotice(`已删除「${item.title || item.name}」`);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/8"
                      >
                        <IconTrash className="size-3.5" />
                        删除
                      </button>
                    </div>
                  }
                />
              ))
            )}
          </div>
        </section>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".md,text/markdown"
        className="hidden"
        onChange={(event) => {
          void onUploadFiles(event.target.files, false);
          event.target.value = "";
        }}
      />
      <input
        ref={folderRef}
        type="file"
        multiple
        className="hidden"
        {...{ webkitdirectory: "", directory: "" }}
        onChange={(event) => {
          void onUploadFiles(event.target.files, true);
          event.target.value = "";
        }}
      />

      <SkillEditorDialog
        open={Boolean(editor)}
        title={editor?.mode === "edit" ? "编辑技能" : "创建技能"}
        initial={editor?.mode === "edit" ? editor.skill : null}
        nameLocked={editor?.mode === "edit"}
        saving={saving}
        error={editorError}
        onClose={() => setEditor(null)}
        onSave={(draft) => void onSaveEditor(draft)}
      />

      {linkOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
          <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-[#161616] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            <h2 className="text-base font-medium text-zinc-100">从链接获取</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              粘贴 GitHub 仓库地址，或 SKILL.md 文件链接。获取后会放进「我的技能」。
            </p>
            <input
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="https://github.com/owner/repo"
              className="mt-4 h-10 w-full rounded-xl border border-white/10 bg-white/4 px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
            />
            {linkError ? <p className="mt-2 text-sm text-amber-300">{linkError}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkOpen(false)}
                className="h-9 rounded-full px-4 text-sm text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
              >
                取消
              </button>
              <button
                type="button"
                disabled={linkBusy || !linkUrl.trim()}
                onClick={() => void fetchFromLink()}
                className="h-9 rounded-full bg-zinc-100 px-4 text-sm font-medium text-black disabled:opacity-40"
              >
                {linkBusy ? "获取中…" : "获取"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SkillCard({
  skill,
  actionLabel,
  actionDisabled,
  onAction,
  extra,
}: {
  skill: { name: string; title?: string; description: string };
  actionLabel?: string;
  actionDisabled?: boolean;
  onAction?: () => void;
  extra?: ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-white/8 bg-white/4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-sky-500/15 text-sky-300">
            <SkillsIcon className="size-5" />
          </span>
          <div>
            <h3 className="text-[15px] font-medium text-zinc-100">{skill.title || skill.name}</h3>
            <p className="mt-1 font-mono text-[12px] text-zinc-500">{skill.name}</p>
          </div>
        </div>
        {actionLabel && onAction ? (
          <button
            type="button"
            disabled={actionDisabled}
            onClick={onAction}
            className="h-8 shrink-0 rounded-full border border-white/10 px-3 text-xs text-zinc-200 hover:bg-white/8 disabled:opacity-40"
          >
            {actionLabel}
          </button>
        ) : null}
      </div>
      <p className="mt-3 text-sm leading-6 text-zinc-400">{skill.description}</p>
      {extra}
    </div>
  );
}
