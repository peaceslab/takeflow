"use client";

import { useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { createComfyWorkflow, parseComfyWorkflow, type ComfyuiWorkflow } from "@/lib/comfyui";
import type { ChannelSettingsState, ComfyuiSettings } from "@/lib/settings-store";
import { IconChevron, IconPlus, IconTrash, IconUpload } from "./icons";
import {
  Switch,
  ApiNotes,
  Button,
  FeedbackText,
  Field,
  Section,
  TextInput,
  type Feedback,
} from "./settings-ui";

/**
 * ComfyUI 渠道的面板：填本机地址，再把自己在 ComfyUI 里用「Save (API Format)」
 * 导出的工作流贴进来，并标记它是出图还是出视频。每条工作流就是一个模型条目。
 */
export function ComfyuiChannelPanel({
  settings,
  setSettings,
  saved,
  testing,
  feedback,
  onCommit,
  onSave,
  onTest,
}: {
  settings: ChannelSettingsState;
  setSettings: Dispatch<SetStateAction<ChannelSettingsState>>;
  saved: boolean;
  testing: boolean;
  feedback: Feedback;
  onCommit: (settings: ChannelSettingsState) => void;
  onSave: () => void;
  onTest: () => void;
}) {
  const [warning, setWarning] = useState("");
  const workflows = settings.comfyui.workflows;

  function patchComfyui(patch: Partial<ComfyuiSettings>) {
    setSettings((prev) => ({ ...prev, comfyui: { ...prev.comfyui, ...patch } }));
  }

  function updateWorkflow(id: string, patch: Partial<ComfyuiWorkflow>) {
    setWarning("");
    if (patch.enabled) {
      const workflow = workflows.find(item => item.id === id);
      if (!settings.comfyui.lastOkAt || !workflow?.name.trim() || !parseComfyWorkflow(workflow.json).ok) {
        setWarning("启用前请先测试连接，并填写工作流名称和有效的 JSON。");
        return;
      }
    }
    const updated = workflows.map(item => item.id === id ? { ...item, ...patch } : item);
    if (patch.enabled !== undefined) {
      onCommit({ ...settings, comfyui: { ...settings.comfyui, workflows: updated } });
    } else patchComfyui({ workflows: updated });
  }

  function addWorkflow() {
    patchComfyui({ workflows: [...workflows, createComfyWorkflow()] });
  }

  function removeWorkflow(workflow: ComfyuiWorkflow) {
    if (!window.confirm(`确定删除工作流「${workflow.name.trim() || "未命名"}」？`)) return;
    patchComfyui({ workflows: workflows.filter((item) => item.id !== workflow.id) });
  }

  return (
    <div className="space-y-5">
      <Section title="连接" description="无需 API Key，先在本机启动 ComfyUI。">
        <div className="px-5 py-4">
          <Field label="服务地址">
            <TextInput
              value={settings.comfyui.baseUrl}
              onChange={(baseUrl) => patchComfyui({ baseUrl, enabled: false, lastOkAt: undefined, version: undefined })}
              placeholder="http://127.0.0.1:8188"
            />
          </Field>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={onSave}>
              {saved ? "已保存" : "保存"}
            </Button>
            <Button onClick={onTest} disabled={testing || !settings.comfyui.baseUrl.trim()}>
              {testing ? "测试中…" : "测试连接"}
            </Button>
            <span className="ml-1">
              <FeedbackText feedback={feedback} />
            </span>
          </div>
        </div>
        <ApiNotes>
          测试连接请求 <code>GET /system_stats</code> 与 <code>GET /object_info</code>（顺带列出本机
          checkpoint）。出图时提交 <code>POST /prompt</code>，再用 <code>GET /history/{"{prompt_id}"}</code>{" "}
          轮询、<code>GET /view</code> 取回文件。
        </ApiNotes>
      </Section>

      <Section
        title="本机工作流"
        description={`${workflows.length} 个 · 每个工作流就是一个模型，类型由你标记`}
        actions={
          <Button onClick={addWorkflow}>
            <IconPlus className="size-3.5" />
            添加工作流
          </Button>
        }
      >
        {workflows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm leading-6 text-zinc-600">
            还没有工作流。在 ComfyUI 里搭好图，用菜单里的「Save (API Format)」导出 JSON，
            再点「添加工作流」贴进来。
          </p>
        ) : (
          <div className="space-y-3 p-2">
            {warning && <p role="alert" className="px-3 text-sm text-amber-200">{warning}</p>}
            {workflows.map((workflow) => (
              <WorkflowEditor
                key={workflow.id}
                workflow={workflow}
                onPatch={(patch) => updateWorkflow(workflow.id, patch)}
                onRemove={() => removeWorkflow(workflow)}
              />
            ))}
          </div>
        )}
        <ApiNotes>
          工作流里可以把提示词写成占位符：<code>{"{{prompt}}"}</code>（正向提示词）、
          <code>{"{{negative_prompt}}"}</code>（反向，会被清空）、<code>{"{{seed}}"}</code>（随机种子）。
          没写占位符就原样提交；出图请留一个 <code>SaveImage</code> 节点，出视频留保存视频的节点。
        </ApiNotes>
      </Section>
    </div>
  );
}

function WorkflowEditor({
  workflow,
  onPatch,
  onRemove,
}: {
  workflow: ComfyuiWorkflow;
  onPatch: (patch: Partial<ComfyuiWorkflow>) => void;
  onRemove: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const parsed = workflow.json.trim() ? parseComfyWorkflow(workflow.json) : null;

  async function importFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    onPatch({ json: text });
  }

  return (
    <div className="rounded-xl border border-white/8 bg-black/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Switch label={`启用 ${workflow.name}`} checked={Boolean(workflow.enabled)}
          onChange={() => onPatch({ enabled: !workflow.enabled })} />
        <div className="min-w-40 flex-1">
          <TextInput
            value={workflow.name}
            onChange={(name) => onPatch({ name })}
            placeholder="工作流名称，例如 Flux 文生图"
          />
        </div>
        <span className="relative shrink-0">
          <select
            value={workflow.capability}
            onChange={(event) => onPatch({ capability: event.target.value === "video" ? "video" : "image" })}
            aria-label={`${workflow.name} 的类型`}
            className={`h-9 cursor-pointer appearance-none rounded-lg border-0 pl-3 pr-8 text-sm outline-none ${
              workflow.capability === "video"
                ? "bg-amber-500/10 text-amber-200/80"
                : "bg-emerald-500/10 text-emerald-200/80"
            }`}
          >
            <option value="image" className="bg-zinc-900 text-zinc-100">
              图片
            </option>
            <option value="video" className="bg-zinc-900 text-zinc-100">
              视频
            </option>
          </select>
          <IconChevron className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
        </span>
        <Button variant="danger" onClick={onRemove}>
          <IconTrash className="size-3.5" />
          删除
        </Button>
      </div>

      <div className="mt-2">
        <TextInput
          value={workflow.note || ""}
          onChange={(note) => onPatch({ note })}
          placeholder="备注（可空），例如 1K / 2K、用了什么 checkpoint"
        />
      </div>

      <div className="mt-2">
        <textarea
          value={workflow.json}
          onChange={(event) => onPatch({ json: event.target.value })}
          placeholder='粘贴 API 格式的工作流 JSON，例如 {"3": {"class_type": "KSampler", ...}}'
          spellCheck={false}
          rows={6}
          className="min-h-32 w-full resize-y rounded-lg border border-white/8 bg-black/30 px-3 py-2 font-mono text-xs leading-5 text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-white/25"
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button onClick={() => fileRef.current?.click()}>
          <IconUpload className="size-3.5" />
          从文件导入
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => {
            void importFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {parsed ? (
          <span className={`text-xs ${parsed.ok ? "text-emerald-300/80" : "text-rose-300/80"}`}>
            {parsed.ok ? "JSON 格式正确" : parsed.error}
          </span>
        ) : (
          <span className="text-xs text-zinc-600">填写名称并贴上工作流 JSON 后手动启用</span>
        )}
      </div>
    </div>
  );
}
