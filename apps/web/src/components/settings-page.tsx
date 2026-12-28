"use client";

import { CanvasBackup } from "./canvas-backup";

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { CHANNELS, CLOUD_CHANNEL_IDS, isCloudChannel, type Channel } from "@/lib/channels";
import { MODEL_CAPABILITIES, type CatalogModel, type ModelCapability } from "@/lib/model-catalog";
import { formatOllamaSize, type OllamaLocalModel } from "@/lib/ollama";
import {
  loadChannelSettings,
  ollamaReady as hasOllamaLink,
  saveChannelSettings,
  type ChannelSettingsState,
  type CloudChannelId,
  type CloudChannelSettings,
} from "@/lib/settings-store";
import { createCustomChannel, customChannelReady, type CustomChannel } from "@/lib/custom-channels";
import { useWorkspace } from "@/lib/workspace-context";
import { CustomChannelPanel } from "./custom-channel-panel";
import { IconArchive, IconExternal, IconPlus, IconRestore, IconTrash } from "./icons";
import { ModelCatalogEditor } from "./model-catalog-editor";
import {
  ApiNotes,
  Button,
  FeedbackText,
  Field,
  PanelHeader,
  SecretInput,
  Section,
  TextInput,
  type Feedback,
} from "./settings-ui";

export function SettingsPage() {
  const { conversations, restoreConversation, deleteConversation } = useWorkspace();
  // 设置页只在客户端切换视图后挂载，可以直接读本地存储。
  const [settings, setSettings] = useState<ChannelSettingsState>(loadChannelSettings);
  const [panel, setPanel] = useState<"channels" | "archive" | "backup">("channels");
  const [selectedId, setSelectedId] = useState<string>(CLOUD_CHANNEL_IDS[0]);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const customSelected = selectedId.startsWith("custom:")
    ? settings.custom.find((item) => item.id === selectedId.slice("custom:".length)) || null
    : null;
  const selected = CHANNELS.find((item) => item.id === selectedId) ?? CHANNELS[0];
  const archived = conversations
    .filter((item) => item.archivedAt)
    .sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));

  const ollamaReady = hasOllamaLink(settings);

  function channelReady(channel: Channel) {
    if (isCloudChannel(channel.id)) return Boolean(settings[channel.id].apiKey.trim());
    return channel.id === "ollama" && ollamaReady;
  }

  function statusLabel(channel: Channel) {
    if (channelReady(channel)) return channel.id === "ollama" ? "已连接" : "已配置";
    if (channel.status === "soon") return "即将接入";
    return "未配置";
  }

  function flashSaved() {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  }

  function commitSettings(next: ChannelSettingsState) {
    setSettings(next);
    void saveChannelSettings(next).then(ok => { if (ok) flashSaved(); });
  }

  function select(id: string) {
    setPanel("channels");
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

  function channelCapabilities(channel: Channel): ModelCapability[] {
    if (channel.id === "ollama") return settings.ollama.models.length ? ["chat"] : [];
    if (isCloudChannel(channel.id)) return enabledCapabilities(settings[channel.id].models);
    return [];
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
        commitSettings({
          ...settings,
          ollama: { ...settings.ollama, models, lastOkAt: Date.now() },
        });
        setFeedback({
          ok: true,
          text:
            models.length > 0
              ? `连接成功，读到 ${models.length} 个本地模型。`
              : "连接成功，但还没有安装本地模型，请先在终端执行 ollama pull。",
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
        models?: Array<{ id: string }>;
      };
      if (!result.ok) {
        setFeedback({ ok: false, text: result.error || "连接失败" });
        return;
      }
      setFeedback({
        ok: true,
        text: result.models ? `连接成功，渠道提供 ${result.models.length} 个模型。` : result.message || "连接成功。",
      });
    } catch {
      setFeedback({ ok: false, text: "无法请求本地代理" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      <aside className="tf-scroll flex max-h-[30dvh] w-full md:max-h-none md:w-64 shrink-0 flex-col overflow-y-auto border-r border-white/6 px-3 py-6">
        <div className="px-2">
          <h1 className="text-lg font-medium text-zinc-100">设置</h1>
          <p className="mt-0.5 text-xs text-zinc-500">渠道、备份与归档</p>
        </div>

        <NavGroup title="内置渠道">
          {CHANNELS.map((channel) => (
            <NavItem
              key={channel.id}
              active={panel === "channels" && channel.id === selectedId}
              title={channel.name}
              subtitle={channel.summary}
              status={{ ready: channelReady(channel), label: statusLabel(channel), muted: channel.status === "soon" }}
              capabilities={channelCapabilities(channel)}
              onClick={() => select(channel.id)}
            />
          ))}
        </NavGroup>

        <NavGroup title="自定义渠道">
          {settings.custom.map((channel) => {
            const ready = customChannelReady(channel);
            return (
              <NavItem
                key={channel.id}
                active={panel === "channels" && selectedId === `custom:${channel.id}`}
                title={channel.name || "自定义渠道"}
                subtitle="OpenAI 兼容"
                status={{ ready, label: ready ? "已配置" : "未配置" }}
                capabilities={enabledCapabilities(channel.models)}
                onClick={() => select(`custom:${channel.id}`)}
              />
            );
          })}
          <button
            type="button"
            onClick={addCustomChannel}
            className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/10 text-xs text-zinc-400 hover:border-white/20 hover:text-zinc-200"
          >
            <IconPlus className="size-3.5" />
            添加渠道
          </button>
        </NavGroup>

        <NavGroup title="其他">
          <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10" onClick={() => setPanel("backup")}>画布备份</button>
          <button
            type="button"
            onClick={() => setPanel("archive")}
            className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors ${
              panel === "archive" ? "bg-white/10" : "hover:bg-white/5"
            }`}
          >
            <span className="flex items-center gap-2 text-sm text-zinc-200">
              <IconArchive className="size-3.5" />
              归档对话
            </span>
            <span className="text-xs text-zinc-500">{archived.length}</span>
          </button>
        </NavGroup>
      </aside>

      <section className="tf-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-4 py-6 md:px-8">
          {panel === "backup" ? <CanvasBackup /> : panel === "archive" ? (
            <ArchivePanel items={archived} onRestore={restoreConversation} onDelete={deleteConversation} />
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
              status={{ ready: channelReady(selected), label: statusLabel(selected) }}
              settings={settings}
              setSettings={setSettings}
              saved={saved}
              testing={testing}
              feedback={feedback}
              onSave={saveCurrent}
              onTest={testCurrent}
              onCatalog={commitCatalog}
            />
          )}
        </div>
      </section>
    </div>
  );
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-6">
      <div className="px-2 text-[11px] font-medium tracking-wide text-zinc-600">{title}</div>
      <div className="mt-2 flex flex-col gap-1">{children}</div>
    </div>
  );
}

function NavItem({
  active,
  title,
  subtitle,
  status,
  capabilities,
  onClick,
}: {
  active: boolean;
  title: string;
  subtitle: string;
  status: { ready: boolean; label: string; muted?: boolean };
  capabilities: ModelCapability[];
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-3 py-2.5 text-left transition-colors ${active ? "bg-white/10" : "hover:bg-white/5"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm text-zinc-100">{title}</span>
        <span
          className={`flex shrink-0 items-center gap-1 text-[11px] ${
            status.ready ? "text-emerald-300" : status.muted ? "text-zinc-600" : "text-zinc-500"
          }`}
        >
          <span
            className={`size-1.5 rounded-full ${
              status.ready ? "bg-emerald-400" : status.muted ? "bg-zinc-700" : "bg-zinc-500"
            }`}
          />
          {status.label}
        </span>
      </div>
      <div className="mt-0.5 truncate text-xs text-zinc-500">{subtitle}</div>
      <CapabilityTags items={capabilities} />
    </button>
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
  onCatalog: (channelId: CloudChannelId, models: CatalogModel[]) => void;
}) {
  const consoleLink = selected.console;
  return (
    <div className="space-y-5">
      <PanelHeader
        title={selected.name}
        summary={`${selected.kind === "local" ? "本地" : "云端"} · ${selected.summary}`}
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

      <p className="rounded-xl bg-blue-200/5 px-4 py-3 text-sm leading-6 text-blue-100">选择渠道并保存连接信息 → 测试连接 → 启用所需模型并检查用途。仅体验画布示例无需配置。</p>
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
              selected.listModels
                ? { baseUrl: settings[selected.id].baseUrl, apiKey: settings[selected.id].apiKey }
                : null
            }
            onChange={(models) => onCatalog(selected.id as CloudChannelId, models)}
          />
        </>
      ) : selected.id === "ollama" ? (
        <>
          <Section title="连接" description="无需 API Key，请先在本机启动 Ollama。">
            <div className="px-5 py-4">
              <Field label="服务地址">
                <TextInput
                  value={settings.ollama.baseUrl}
                  onChange={(baseUrl) =>
                    setSettings((prev) => ({ ...prev, ollama: { ...prev.ollama, baseUrl } }))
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
            description={`${settings.ollama.models.length} 个 · 全部用于对话，测试连接时自动刷新`}
          >
            {settings.ollama.models.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-zinc-600">还没有本地模型，点「测试连接」后会从 Ollama 读取。</p>
            ) : (
              <div className="p-2">
                {settings.ollama.models.map((model) => (
                  <div key={model.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.03]">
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
    <Section title="连接" description="填写地址和密钥后保存，再测试连接。">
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
      <code>/v1</code>。对话走 <code>POST /v1/chat/completions</code>，图片走{" "}
      <code>POST /v1/images/generations</code>，Gemini 生图走{" "}
      <code>POST /v1beta/models/{"{model}"}:generateContent</code>，语音走 <code>POST /v1/audio/speech</code>
      。视频和图片按每个模型自己的协议提交，默认先走 OpenAI 兼容接口。名称带 official、guanfang、官转、官方的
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
};

const CAPABILITY_TONE: Record<ModelCapability, string> = {
  chat: "bg-sky-500/12 text-sky-300",
  image: "bg-emerald-500/12 text-emerald-300",
  video: "bg-amber-500/12 text-amber-300",
  audio: "bg-violet-500/12 text-violet-300",
  unknown: "bg-zinc-500/15 text-zinc-400",
};

function enabledCapabilities(models: CatalogModel[]): ModelCapability[] {
  return MODEL_CAPABILITIES.filter((item) =>
    models.some((model) => model.enabled && model.capability === item.id),
  ).map((item) => item.id);
}

function CapabilityTags({ items }: { items: ModelCapability[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {items.map((item) => (
        <span key={item} className={`rounded px-1.5 py-px text-[10px] ${CAPABILITY_TONE[item]}`}>
          {MODEL_CAPABILITIES.find((capability) => capability.id === item)?.label}
        </span>
      ))}
    </div>
  );
}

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
      <PanelHeader title="归档对话" summary="已归档的对话不会出现在左侧列表，可以恢复或彻底删除。" />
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
