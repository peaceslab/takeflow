"use client";

import { useState } from "react";
import { customChannelReady, type CustomChannel } from "@/lib/custom-channels";
import { IconTrash } from "./icons";
import { ModelCatalogEditor } from "./model-catalog-editor";
import { ApiNotes, Button, FeedbackText, Field, PanelHeader, SecretInput, Section, TextInput, type Feedback } from "./settings-ui";

export function CustomChannelPanel({
  channel,
  onCommit,
  onDelete,
  saved = false,
}: {
  channel: CustomChannel;
  onCommit: (channel: CustomChannel, persist?: boolean) => void;
  onDelete: (id: string) => void;
  saved?: boolean;
}) {
  const draft = channel;
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const title = draft.name.trim() || "自定义渠道";
  const ready = customChannelReady(draft);

  function commit(next: CustomChannel, persist = true) {
    const cleaned = persist ? { ...next, name: next.name.trim() || "自定义渠道" } : next;
    onCommit(cleaned, persist);
  }

  async function testConnection() {
    setTesting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/openai/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: draft.baseUrl, apiKey: draft.apiKey }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; note?: string; models?: Array<{ id: string }>; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setFeedback({ ok: false, text: data?.error || "无法连接这个渠道" });
        return;
      }
      const count = data.models?.length ?? 0;
      setFeedback({ ok: true, text: data.note || (count ? `已读取 ${count} 个模型，未验证生成权限` : "未返回模型，无法验证生成权限") });
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : "无法连接这个渠道" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PanelHeader
        title={title}
        summary="OpenAI 兼容接口，填地址和密钥后拉取模型。"
        status={{ ready: ready && draft.enabled, label: !ready ? "未配置" : draft.enabled ? "已配置" : "已关闭" }}
        actions={
          <Button
            variant="danger"
            onClick={() => {
              if (window.confirm(`确定删除「${title}」？`)) onDelete(draft.id);
            }}
          >
            <IconTrash className="size-3.5" />
            删除渠道
          </Button>
        }
      />

      <Section title="连接" description="修改后点保存生效。">
        <div className="space-y-4 px-5 py-4">
          <Field label="名称">
            <TextInput value={draft.name} onChange={(name) => commit({ ...draft, name }, false)} placeholder="例如 OpenAI 官方" />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Base URL" hint="只填域名时会自动补上 /v1">
              <TextInput
                value={draft.baseUrl}
                onChange={(baseUrl) => commit({ ...draft, baseUrl }, false)}
                placeholder="https://api.openai.com/v1"
              />
            </Field>
            <Field label="API Key">
              <SecretInput value={draft.apiKey} onChange={(apiKey) => commit({ ...draft, apiKey }, false)} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => commit(draft)}>
              {saved ? "已保存" : "保存"}
            </Button>
            <Button onClick={() => void testConnection()} disabled={testing || !draft.apiKey.trim() || !draft.baseUrl.trim()}>
              {testing ? "测试中…" : "测试连接"}
            </Button>
            <FeedbackText feedback={feedback} />
          </div>
        </div>
        <ApiNotes>
          模型列表走 <code>GET /models</code>。对话走 <code>POST /chat/completions</code>，图片走{" "}
          <code>POST /images/generations</code>，视频默认走 <code>POST /videos</code>，语音默认走{" "}
          <code>POST /audio/speech</code>
          。每个模型都可以改协议。名称带 official、guanfang、官转、官方的 Seedance / Seedream 会预填火山方舟协议；别的平台命名不同时，按该平台文档改。Google
          Gemini 官方兼容地址填 <code>https://generativelanguage.googleapis.com/v1beta/openai</code>。
        </ApiNotes>
      </Section>

      <ModelCatalogEditor
        key={draft.id}
        channelId={draft.id}
        models={draft.models}
        credentials={{ baseUrl: draft.baseUrl, apiKey: draft.apiKey }}
        onChange={(models) => commit({ ...draft, models })}
      />
    </div>
  );
}
