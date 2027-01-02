"use client";

import { CanvasBackup } from "./canvas-backup";
import { StoragePanel } from "./storage-panel";

import { useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { CHANNELS, CLOUD_CHANNEL_IDS, isCloudChannel, type Channel } from "@/lib/channels";
import { formatOllamaSize, type OllamaLocalModel } from "@/lib/ollama";
import {
  comfyuiReady as hasComfyuiLink,
  loadChannelSettings,
  markComfyuiConnected,
  markOllamaConnected,
  ollamaReady as hasOllamaLink,
  saveChannelSettings,
  type ChannelSettingsState,
  type CloudChannelId,
  type CloudChannelSettings,
} from "@/lib/settings-store";
import { createCustomChannel, customChannelReady, type CustomChannel } from "@/lib/custom-channels";
import {
  catalogChannels,
  clearCatalogModels,
  removeCatalogModel,
  requireCredentials,
  mapChannelModels,
  updateCatalogModel,
  type CatalogModel,
} from "@/lib/model-catalog";
import { useWorkspace } from "@/lib/workspace-context";
import { AllModelsPanel } from "./all-models-panel";
import { ChannelMark } from "./channel-logos";
import { ComfyuiChannelPanel } from "./comfyui-channel-panel";
import { CustomChannelPanel } from "./custom-channel-panel";
import { IconExternal, IconLayout, IconPlus, IconRestore, IconTrash } from "./icons";
import { ModelCatalogEditor, setMatchingEnabled } from "./model-catalog-editor";
import {
  ApiNotes,
  Button,
  FeedbackText,
  Field,
  PanelHeader,
  SecretInput,
  Section,
  Switch,
  TextInput,
  type Feedback,
} from "./settings-ui";

type SettingsTab = "channels" | "archive" | "backup" | "storage";

/** 左侧渠道列表的第一项：跨渠道的已添加模型总览。 */
const MODELS_ID = "__models__";

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "channels", label: "渠道" },
  { id: "archive", label: "归档" },
  { id: "backup", label: "画布备份" },
  { id: "storage", label: "存储" },
];

export function SettingsPage() {
  const { conversations, restoreConversation, deleteConversation } = useWorkspace();
  // 设置页只在客户端切换视图后挂载，可以直接读本地存储。
  const [settings, setSettings] = useState<ChannelSettingsState>(loadChannelSettings);
  const [tab, setTab] = useState<SettingsTab>("channels");
  const [selectedId, setSelectedId] = useState<string>(CLOUD_CHANNEL_IDS[0]);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const latestSave = useRef(0);
  const [testing, setTesting] = useState(false);
  const [warning, setWarning] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const customSelected = selectedId.startsWith("custom:")
    ? settings.custom.find((item) => item.id === selectedId.slice("custom:".length)) || null
    : null;
  const selected = CHANNELS.find((item) => item.id === selectedId) ?? CHANNELS[0];
  const archived = conversations
    .filter((item) => item.archivedAt)
    .sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));

  const ollamaReady = hasOllamaLink(settings);
  const comfyuiReady = hasComfyuiLink(settings);
  const addedModelCount = catalogChannels(settings).reduce(
    (sum, channel) => sum + channel.models.length,
    0,
  );

  function channelReady(channel: Channel) {
    if (isCloudChannel(channel.id)) return Boolean(settings[channel.id].apiKey.trim() && settings[channel.id].baseUrl.trim());
    if (channel.id === "ollama") return ollamaReady;
    if (channel.id === "comfyui") return comfyuiReady;
    return false;
  }

  function channelEnabled(channel: Channel) {
    const id = channel.id;
    return (isCloudChannel(id) || id === "ollama" || id === "comfyui") && settings[id].enabled;
  }

  function setChannelEnabled(id: string, enabled: boolean) {
    if (id.startsWith("custom:")) {
      const customId = id.slice("custom:".length);
      commitSettings({
        ...settings,
        custom: settings.custom.map((item) => (item.id === customId ? { ...item, enabled } : item)),
      });
      return;
    }
    if (id === "ollama" || id === "comfyui") {
      if (enabled && !settings[id].lastOkAt) {
        select(id);
        setWarning("请先测试本地服务连接，成功后再启用渠道。");
        return;
      }
    } else if (!isCloudChannel(id)) return;
    commitSettings({ ...settings, [id]: { ...settings[id], enabled } });
  }

  function statusLabel(channel: Channel) {
    if (channelReady(channel) && !channelEnabled(channel)) return "已关闭";
    if (channelReady(channel)) return channel.id === "ollama" ? "已连接" : "已配置";
    if (channel.status === "soon") return "即将接入";
    return "未配置";
  }

  function flashSaved() {
    setSaved(true);
    const revision = latestSave.current;
    window.setTimeout(() => { if (revision === latestSave.current) setSaved(false); }, 1600);
  }

  function commitSettings(next: ChannelSettingsState) {
    setWarning("");
    const before = new Map(catalogChannels(settings).map(channel => [channel.id, channel]));
    for (const channel of catalogChannels(next)) {
      if (channel.ready) continue;
      const previous = before.get(channel.id);
      const active = new Set(previous?.models.filter(model => model.enabled).map(model => model.id));
      if ((channel.enabled && !previous?.enabled) || channel.models.some(model => model.enabled && !active.has(model.id))) {
        setWarning(`请先填写 ${channel.name} 的服务地址和 API Key，再启用渠道或模型。`);
        return;
      }
      const id = channel.id;
      if (isCloudChannel(id)) next = { ...next, [id]: requireCredentials(next[id]) };
      else next = { ...next, custom: next.custom.map(item => item.id === id ? requireCredentials(item) : item) };
    }
    setSettings(next);
    const revision = ++latestSave.current;
    setSaving(true);
    setSaved(false);
    void saveChannelSettings(next).then((ok) => {
      if (revision !== latestSave.current) return;
      setSaving(false);
      if (ok) flashSaved();
    });
  }

  function select(id: string) {
    setTab("channels");
    setWarning("");
    setSelectedId(id);
    setFeedback(null);
  }

  function addCustomChannel() {
    const channel = createCustomChannel();
    commitSettings({ ...settings, custom: [...settings.custom, channel] });
    select(`custom:${channel.id}`);
  }

  function commitCustomChannel(channel: CustomChannel, persist = true) {
    const next = {
      ...settings,
      custom: settings.custom.map((item) => (item.id === channel.id ? channel : item)),
    };
    if (persist) commitSettings(next);
    else setSettings(next);
  }

  function commitCatalog(channelId: CloudChannelId, models: CatalogModel[]) {
    commitSettings({ ...settings, [channelId]: { ...settings[channelId], models } });
  }

  function deleteCustomChannel(id: string) {
    commitSettings({
      ...settings,
      custom: settings.custom.filter((item) => item.id !== id),
    });
    select(CLOUD_CHANNEL_IDS[0]);
  }

  function saveCurrent() {
    commitSettings(settings);
  }

  async function testCurrent() {
    setTesting(true);
    setFeedback(null);
    try {
      if (selectedId === "ollama") {
        const response = await fetch("/api/ollama/models", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ baseUrl: settings.ollama.baseUrl }),
        });
        const result = (await response.json()) as {
          ok: boolean;
          error?: string;
          models?: OllamaLocalModel[];
        };
        if (!result.ok) {
          setFeedback({ ok: false, text: result.error || "连接失败" });
          return;
        }
        const models = result.models || [];
        commitSettings(markOllamaConnected(settings, models));
        setFeedback({
          ok: true,
          text:
            models.length > 0
              ? `连接成功，读到 ${models.length} 个本地模型。`
              : "连接成功，但还没有安装本地模型，请先在终端执行 ollama pull。",
        });
        return;
      }

      if (selectedId === "comfyui") {
        const response = await fetch("/api/comfyui/models", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ baseUrl: settings.comfyui.baseUrl }),
        });
        const result = (await response.json()) as {
          ok: boolean;
          error?: string;
          version?: string;
          checkpoints?: string[];
        };
        if (!result.ok) {
          setFeedback({ ok: false, text: result.error || "连接失败" });
          return;
        }
        commitSettings(markComfyuiConnected(settings, result.version));
        const checkpoints = result.checkpoints || [];
        const version = result.version ? `ComfyUI ${result.version}` : "ComfyUI";
        setFeedback({
          ok: true,
          text:
            checkpoints.length > 0
              ? `${version} 连接成功，本机有 ${checkpoints.length} 个 checkpoint。`
              : `${version} 连接成功，但没有读到 checkpoint，请确认模型已放进 models/checkpoints。`,
        });
        return;
      }

      if (!isCloudChannel(selectedId)) return;
      const { baseUrl, apiKey } = settings[selectedId];
      const url =
        selectedId === "manju" ? "/api/manju/test" : selected.listModels ? "/api/openai/models" : "/api/channels/test";
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: selectedId, baseUrl, apiKey }),
      });
      const result = (await response.json()) as {
        ok: boolean;
        error?: string;
        message?: string;
        note?: string;
        models?: Array<{ id: string }>;
      };
      if (!result.ok) {
        setFeedback({ ok: false, text: result.error || "连接失败" });
        return;
      }
      setFeedback({
        ok: true,
        text: result.note || (result.models ? `已读取 ${result.models.length} 个模型，未验证生成权限。` : result.message || "连接成功。"),
      });
    } catch {
      setFeedback({ ok: false, text: "无法请求本地代理" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-8 pt-6">
        <div className="inline-flex rounded-full bg-white/10 p-1" role="tablist" aria-label="设置分类">
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(item.id);
                  setFeedback(null);
                }}
                className={`h-8 min-w-[72px] rounded-full px-4 text-[13px] transition-colors ${
                  active ? "tf-tab-spectrum" : "text-zinc-300 hover:text-zinc-100"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 py-10">
        <div className={`mx-auto w-full ${tab === "channels" ? "max-w-[1080px]" : "max-w-[880px]"}`}>
          {tab === "channels" ? (
            <div className="grid gap-5 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-7">
              <aside className="flex flex-col gap-1 lg:sticky lg:top-0 lg:self-start">
                <ChannelNavItem
                  channelId={MODELS_ID}
                  name="已添加模型"
                  active={selectedId === MODELS_ID}
                  ready
                  icon={<IconLayout className="size-4" />}
                  trailing={<span className="shrink-0 text-[11px] text-zinc-500">{addedModelCount}</span>}
                  onClick={() => select(MODELS_ID)}
                />
                <div className="my-1 h-px bg-white/6" />
                {CHANNELS.map((channel) => (
                  <ChannelNavItem
                    key={channel.id}
                    channelId={channel.id}
                    name={channel.name}
                    active={channel.id === selectedId}
                    ready={channelReady(channel)}
                    enabled={channelEnabled(channel)}
                    switchable={channel.status === "ready"}
                    soon={channel.status === "soon"}
                    onClick={() => select(channel.id)}
                    onToggle={(next) => setChannelEnabled(channel.id, next)}
                  />
                ))}
                {settings.custom.map((channel) => (
                  <ChannelNavItem
                    key={channel.id}
                    channelId={channel.id}
                    name={channel.name || "自定义渠道"}
                    active={selectedId === `custom:${channel.id}`}
                    ready={customChannelReady(channel)}
                    enabled={channel.enabled !== false}
                    switchable
                    onClick={() => select(`custom:${channel.id}`)}
                    onToggle={(next) => setChannelEnabled(`custom:${channel.id}`, next)}
                  />
                ))}
                <button
                  type="button"
                  onClick={addCustomChannel}
                  className="mt-1 flex w-full items-center gap-3 rounded-xl border border-dashed border-white/12 px-2.5 py-2 text-sm text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-100"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06]">
                    <IconPlus className="size-4" />
                  </span>
                  添加渠道
                </button>
              </aside>

              <div className="min-w-0">
                {warning && <p role="alert" className="mb-3 rounded-xl bg-amber-400/10 px-4 py-3 text-sm text-amber-200">{warning}</p>}
                {selectedId === MODELS_ID ? (
                  <AllModelsPanel
                    saveStatus={saving ? "正在保存…" : saved ? "已保存" : ""}
                    settings={settings}
                    onSelectModels={(matches, enabled) => {
                      let next = settings;
                      for (const [channelId, matched] of matches) {
                        next = mapChannelModels(next, channelId, (models) => setMatchingEnabled(models, matched, enabled));
                      }
                      commitSettings(next);
                    }}
                    onPatchModel={(channelId, modelId, patch) =>
                      commitSettings(updateCatalogModel(settings, channelId, modelId, patch))
                    }
                    onRemoveModel={(channelId, modelId) =>
                      commitSettings(removeCatalogModel(settings, channelId, modelId))
                    }
                    onClearModels={() => commitSettings(clearCatalogModels(settings))}
                  />
                ) : customSelected ? (
                  <CustomChannelPanel
                    key={customSelected.id}
                    channel={customSelected}
                    onCommit={commitCustomChannel}
                    onDelete={deleteCustomChannel}
                    saved={saved}
                  />
                ) : (
                  <ChannelPanel
                    selected={selected}
                    status={{ ready: channelReady(selected) && channelEnabled(selected), label: statusLabel(selected) }}
                    settings={settings}
                    setSettings={setSettings}
                    saved={saved}
                    testing={testing}
                    feedback={feedback}
                    onSave={saveCurrent}
                    onTest={testCurrent}
                    onCommit={commitSettings}
                    onCatalog={commitCatalog}
                  />
                )}
              </div>
            </div>
          ) : tab === "archive" ? (
            <ArchivePanel items={archived} onRestore={restoreConversation} onDelete={deleteConversation} />
          ) : tab === "backup" ? (
            <CanvasBackup />
          ) : (
            <StoragePanel />
          )}
        </div>
      </div>
    </div>
  );
}

function ChannelNavItem({
  channelId,
  name,
  active,
  ready,
  enabled = true,
  switchable = false,
  soon = false,
  icon,
  trailing,
  onClick,
  onToggle,
}: {
  channelId: string;
  name: string;
  active: boolean;
  ready: boolean;
  enabled?: boolean;
  switchable?: boolean;
  soon?: boolean;
  /** 覆盖默认的渠道图标。 */
  icon?: ReactNode;
  /** 覆盖右侧的开关 / 状态点。 */
  trailing?: ReactNode;
  onClick: () => void;
  onToggle?: (enabled: boolean) => void;
}) {
  return (
    <div
      aria-current={active ? "page" : undefined}
      className={`tf-channel-tile relative flex w-full items-center gap-2 rounded-xl border border-transparent py-1 pl-1 pr-2 ${
        switchable && !enabled ? "opacity-60" : ""
      } ${active ? "" : "hover:bg-white/[0.06]"}`}
    >
      <button
        type="button"
        onClick={onClick}
        className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 py-1 text-left text-sm ${
          active ? "text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
        }`}
      >
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-lg border transition-colors ${
            active ? "border-white/12 bg-white/12" : "border-white/6 bg-white/[0.04]"
          }`}
        >
          {icon ?? <ChannelMark channelId={channelId} name={name} className="size-4" />}
        </span>
        <span className="min-w-0 flex-1 truncate">{name}</span>
      </button>
      {trailing ??
        (soon ? (
          <span className="shrink-0 rounded-full bg-white/6 px-1.5 py-0.5 text-[10px] text-zinc-500">即将</span>
        ) : switchable ? (
          <Switch checked={enabled} onChange={() => onToggle?.(!enabled)} label={`启用 ${name}`} />
        ) : (
          <span className={`size-1.5 shrink-0 rounded-full ${ready ? "bg-emerald-400" : "bg-zinc-600"}`} />
        ))}
    </div>
  );
}

function ChannelPanel({
  selected,
  status,
  settings,
  setSettings,
  saved,
  testing,
  feedback,
  onSave,
  onTest,
  onCommit,
  onCatalog,
}: {
  selected: Channel;
  status: { ready: boolean; label: string };
  settings: ChannelSettingsState;
  setSettings: Dispatch<SetStateAction<ChannelSettingsState>>;
  saved: boolean;
  testing: boolean;
  feedback: Feedback;
  onSave: () => void;
  onTest: () => void;
  onCommit: (settings: ChannelSettingsState) => void;
  onCatalog: (channelId: CloudChannelId, models: CatalogModel[]) => void;
}) {
  const consoleLink = selected.console;
  return (
    <div className="space-y-5">
      <PanelHeader
        title={selected.name}
        summary={selected.summary}
        status={status}
        actions={
          consoleLink ? (
            <a
              href={consoleLink.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] text-zinc-400 hover:bg-white/6 hover:text-zinc-200"
            >
              {consoleLink.label}
              <IconExternal className="size-3.5" />
            </a>
          ) : null
        }
      />

      <p className="rounded-xl bg-blue-200/5 px-4 py-2.5 text-sm text-blue-100/90">
        {selected.kind === "local" ? "测试连接成功后，打开左侧渠道开关，再启用需要的模型或工作流。" : "填写 API Key 后打开左侧渠道开关，拉取或手动添加模型，再勾选需要的模型。"}
      </p>
      {isCloudChannel(selected.id) ? (
        <>
          <CloudChannelForm
            channelId={selected.id}
            settings={settings}
            setSettings={setSettings}
            saved={saved}
            testing={testing}
            feedback={feedback}
            onSave={onSave}
            onTest={onTest}
          />
          <ModelCatalogEditor
            key={selected.id}
            channelId={selected.id}
            models={settings[selected.id].models}
            credentials={
              selected.listModels || selected.listModelsPath
                ? { baseUrl: settings[selected.id].baseUrl, apiKey: settings[selected.id].apiKey }
                : null
            }
            fetchPath={selected.listModelsPath}
            onChange={(models) => onCatalog(selected.id as CloudChannelId, models)}
          />
        </>
      ) : selected.id === "ollama" ? (
        <>
          <Section title="连接" description="无需 API Key，先在本机启动 Ollama。">
            <div className="px-5 py-4">
              <Field label="服务地址">
                <TextInput
                  value={settings.ollama.baseUrl}
                  onChange={(baseUrl) =>
                    setSettings((prev) => ({ ...prev, ollama: { ...prev.ollama, baseUrl, enabled: false, lastOkAt: undefined, models: [] } }))
                  }
                  placeholder="http://127.0.0.1:11434"
                />
              </Field>
              <ConnectionActions
                saved={saved}
                testing={testing}
                canTest={Boolean(settings.ollama.baseUrl.trim())}
                feedback={feedback}
                onSave={onSave}
                onTest={onTest}
              />
            </div>
            <ApiNotes>
              测试时请求 <code>GET /api/tags</code> 读取本地模型，对话走 <code>POST /v1/chat/completions</code>。
            </ApiNotes>
          </Section>
          <Section
            title="本地模型"
            description={`${settings.ollama.models.length} 个 · 测试连接时自动刷新`}
          >
            {settings.ollama.models.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-zinc-600">还没有本地模型，点「测试连接」后会从 Ollama 读取。</p>
            ) : (
              <div className="p-2">
                {settings.ollama.models.map((model) => (
                  <div key={model.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.03]">
                    <Switch label={`启用 ${model.name}`} checked={Boolean(model.enabled)} onChange={() =>
                      onCommit({ ...settings, ollama: { ...settings.ollama, models: settings.ollama.models.map(item =>
                        item.id === model.id ? { ...item, enabled: !item.enabled } : item) } })
                    } />
                    <div className="min-w-0 flex-1 truncate text-sm text-zinc-100">{model.name}</div>
                    <div className="shrink-0 text-xs text-zinc-500">
                      {[model.family, model.parameterSize, formatOllamaSize(model.size)].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>
        </>
      ) : selected.id === "comfyui" ? (
        <ComfyuiChannelPanel
          onCommit={onCommit}
          settings={settings}
          setSettings={setSettings}
          saved={saved}
          testing={testing}
          feedback={feedback}
          onSave={onSave}
          onTest={onTest}
        />
      ) : (
        <div className="rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center text-sm leading-7 text-zinc-500">
          {selected.name} 还在开发中，暂时不能配置。
        </div>
      )}
    </div>
  );
}

function ConnectionActions({
  saved,
  testing,
  canTest,
  feedback,
  onSave,
  onTest,
}: {
  saved: boolean;
  testing: boolean;
  canTest: boolean;
  feedback: Feedback;
  onSave: () => void;
  onTest: () => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <Button variant="primary" onClick={onSave}>
        {saved ? "已保存" : "保存"}
      </Button>
      <Button onClick={onTest} disabled={testing || !canTest}>
        {testing ? "测试中…" : "测试连接"}
      </Button>
      <span className="ml-1">
        <FeedbackText feedback={feedback} />
      </span>
    </div>
  );
}

function CloudChannelForm({
  channelId,
  settings,
  setSettings,
  saved,
  testing,
  feedback,
  onSave,
  onTest,
}: {
  channelId: CloudChannelId;
  settings: ChannelSettingsState;
  setSettings: Dispatch<SetStateAction<ChannelSettingsState>>;
  saved: boolean;
  testing: boolean;
  feedback: Feedback;
  onSave: () => void;
  onTest: () => void;
}) {
  const current = settings[channelId];
  const update = (patch: Partial<CloudChannelSettings>) =>
    setSettings((prev) => ({ ...prev, [channelId]: { ...prev[channelId], ...patch } }));

  return (
    <Section title="连接">
      <div className="px-5 py-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Base URL">
            <TextInput value={current.baseUrl} onChange={(baseUrl) => update({ baseUrl })} />
          </Field>
          <Field label="API Key">
            <SecretInput value={current.apiKey} onChange={(apiKey) => update({ apiKey })} />
          </Field>
        </div>
        <ConnectionActions
          saved={saved}
          testing={testing}
          canTest={Boolean(current.apiKey.trim())}
          feedback={feedback}
          onSave={onSave}
          onTest={onTest}
        />
      </div>
      <ApiNotes>{CHANNEL_NOTES[channelId]}</ApiNotes>
    </Section>
  );
}

const CHANNEL_NOTES: Record<CloudChannelId, ReactNode> = {
  token75: (
    <>
      NewAPI 中转。在控制台创建 API Key（<code>sk-</code> 开头），Base URL 填站点根地址即可，本地代理会自动补上{" "}
      <code>/v1</code>。对话走 <code>POST /v1/chat/completions</code>，GPT-Image-2 默认使用「对话接口生图」。其他图片模型默认走{" "}
      <code>POST /v1/images/generations</code>，Gemini 生图走{" "}
      <code>POST /v1beta/models/{"{model}"}:generateContent</code>，seed-tts-3 走 <code>POST /v1/audio/generations</code>，其他语音默认走 <code>POST /v1/audio/speech</code>
      。视频和图片按每个模型自己的协议提交。名称带 official、guanfang、官转、官方的
      Seedance / Seedream 会预填火山方舟协议。别的平台命名可能不同，生成失败时到模型列表里改协议。保存密钥后拉取模型列表，再打开要用的模型。
    </>
  ),
  manju: (
    <>
      对话走 <code>POST /v1/chat/completions</code>。图片、视频和语音默认走媒体接口 <code>POST /v1/media/generate</code>，
      再用 <code>GET /v1/media/status?task_id=</code> 轮询。视频也可以改成火山方舟格式{" "}
      <code>POST /api/v3/contents/generations/tasks</code>。语音音色从 <code>GET /v1/skills/voices</code> 读取。
      线路由密钥自己的智能路由决定，请求里不传线路。
    </>
  ),
  ark: (
    <>
      在火山方舟控制台创建 API Key，并在「开通管理」里开通要用的模型。对话走{" "}
      <code>POST /api/v3/chat/completions</code>，生图走 <code>POST /api/v3/images/generations</code>
      （同步返回），视频走 <code>POST /api/v3/contents/generations/tasks</code> 再轮询任务。
      模型 ID 会随版本更新，以控制台为准；自建的推理接入点可以直接添加 <code>ep-</code> 开头的 ID。
    </>
  ),
  dashscope: (
    <>
      在百炼控制台创建 API Key（<code>sk-</code> 开头）。生图和视频都是异步任务，提交时带{" "}
      <code>X-DashScope-Async: enable</code>，再轮询 <code>GET /api/v1/tasks/{"{task_id}"}</code>。万相的文生视频（
      <code>t2v</code>）只用文字，带参考图请选图生视频（<code>i2v</code>）模型。新加坡等地域或业务空间请改 Base URL。
      这个渠道暂不接对话，千问对话可以用自定义渠道接{" "}
      <code>https://dashscope.aliyuncs.com/compatible-mode/v1</code>。
    </>
  ),
  kling: (
    <>
      在可灵开放平台创建 API Key 直接填写；老账号的 AccessKey / SecretKey 可以填成{" "}
      <code>AccessKey:SecretKey</code>，会在本地代理签 JWT。视频走{" "}
      <code>POST /v1/videos/text2video</code>（带图时走 <code>image2video</code>，第二张图作尾帧），720p 对应标准模式、1080p
      对应专家模式。海外账号请把 Base URL 改成 <code>https://api-singapore.klingai.com</code>。
    </>
  ),
  gemini: (
    <>
      在 Google AI Studio 创建 API Key。生图走 <code>generateContent</code> 同步返回；视频走 Gemini Omni 的{" "}
      <code>POST /v1beta/interactions</code> 后台任务，完成后由本地代理取回视频再交给页面，密钥不会出现在链接里。
      本地代理在服务端直连 Google，国内网络需要给 Node 配置代理。
    </>
  ),
  openai: (
    <>
      使用 OpenAI 平台的 API Key，默认地址为 <code>https://api.openai.com/v1</code>。
      拉取账户可见的模型或手动添加模型 ID，确认用途和协议后按需启用。
    </>
  ),
  openrouter: (
    <>
      OpenRouter 聚合了各个厂商的大模型。在控制台创建 API Key（<code>sk-or-</code> 开头），Base URL 默认{" "}
      <code>https://openrouter.ai/api/v1</code> 即可，走 OpenAI 兼容接口。对话、脚本、分镜和提示词优化走{" "}
      <code>POST /v1/chat/completions</code>。保存密钥后拉取模型列表，再打开要用的对话模型。
    </>
  ),
  fal: (
    <>
      fal.ai 提供大量生成式模型端点。在控制台创建 API Key，Base URL 默认{" "}
      <code>https://queue.fal.run</code>。生图、视频和语音都走队列接口：提交任务后轮询状态，完成后取回结果。
      调用参数按模型自己的 schema 自动映射，模型 ID 填端点名（如 <code>fal-ai/flux/schnell</code>）。保存密钥后拉取模型列表，再打开要用的模型。
    </>
  ),
  replicate: (
    <>
      Replicate 上有很多开源模型。在控制台创建 API Token（<code>r8_</code> 开头），Base URL 默认{" "}
      <code>https://api.replicate.com/v1</code>。生图、视频和语音都走 <code>POST /models/{"{owner}/{name}"}/predictions</code>{" "}
      提交，再轮询 <code>GET /predictions/{"{id}"}</code>。调用参数按模型自己的 schema 自动映射，模型 ID 填{" "}
      <code>owner/name</code>。保存密钥后拉取模型列表，再打开要用的模型。
    </>
  ),
};

function ArchivePanel({
  items,
  onRestore,
  onDelete,
}: {
  items: Array<{ id: string; title: string; archivedAt?: number | null; messages: unknown[] }>;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="space-y-5">
      <Section title="已归档" description={`${items.length} 个对话`}>
        {items.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-zinc-600">还没有归档对话。</p>
        ) : (
          <div className="p-2">
            {items.map((item) => (
              <div key={item.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.03]">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-zinc-100">{item.title}</div>
                  <div className="mt-0.5 text-xs text-zinc-500">
                    {item.messages.length} 条消息
                    {item.archivedAt ? ` · ${new Date(item.archivedAt).toLocaleString()}` : ""}
                  </div>
                </div>
                <Button onClick={() => onRestore(item.id)}>
                  <IconRestore className="size-3.5" />
                  恢复
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    if (window.confirm(`确定删除「${item.title}」？此操作不可恢复。`)) onDelete(item.id);
                  }}
                >
                  <IconTrash className="size-3.5" />
                  删除
                </Button>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
