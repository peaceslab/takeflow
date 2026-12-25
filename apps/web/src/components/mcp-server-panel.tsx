"use client";

import { useState } from "react";
import { MCP_PRESETS, mcpPresetLogin, mcpServerReady, mcpServerStatus, type McpServer } from "@/lib/mcp-servers";
import { IconTrash } from "./icons";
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

export function McpServerPanel({
  server,
  onCommit,
  onDelete,
  saved = false,
}: {
  server: McpServer;
  onCommit: (server: McpServer, persist?: boolean) => void;
  onDelete: (id: string) => void;
  saved?: boolean;
}) {
  const [draft, setDraft] = useState(server);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [tools, setTools] = useState<Array<{ name: string; description: string; readOnly: boolean }>>([]);
  const title = draft.name.trim() || "远程 MCP";
  const ready = mcpServerReady(draft);
  const status = mcpServerStatus(draft);
  const login = mcpPresetLogin(draft.url);

  function commit(next: McpServer, persist = true) {
    const cleaned = persist
      ? { ...next, name: next.name.trim() || "远程 MCP", url: next.url.trim(), updatedAt: Date.now() }
      : next;
    setDraft(cleaned);
    onCommit(cleaned, persist);
  }

  async function testConnection() {
    setTesting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/mcp/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          url: draft.url,
          token: draft.token,
          headers: draft.headers,
        }),
      });
      const result = (await response.json()) as {
        ok: boolean;
        error?: string;
        serverName?: string;
        tools?: Array<{ name: string; description: string; readOnly: boolean }>;
      };
      if (!result.ok) {
        setTools([]);
        setFeedback({ ok: false, text: result.error || "连接失败" });
        return;
      }
      const nextTools = result.tools || [];
      setTools(nextTools);
      setFeedback({
        ok: true,
        text:
          nextTools.length > 0
            ? `连接成功，读到 ${nextTools.length} 个工具。`
            : "连接成功，但这个服务没有返回工具。",
      });
    } catch {
      setTools([]);
      setFeedback({ ok: false, text: "无法请求本地代理" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PanelHeader
        title={title}
        summary={
          login === "none"
            ? "这个服务可以免登录使用。打开开关后，对话和画布助手就能调用它的工具。"
            : "保存远程 MCP 的地址和登录信息。启用后，对话和画布助手就能调用它的工具。"
        }
        status={status}
        actions={
          <Button
            variant="danger"
            onClick={() => {
              if (window.confirm(`确定删除「${title}」？`)) onDelete(draft.id);
            }}
          >
            <IconTrash className="size-3.5" />
            删除
          </Button>
        }
      />

      <Section
        title="连接"
        description="修改后点保存生效。Token 会作为 Bearer 发送；飞书这类服务也可以把专用请求头写在下面。"
        actions={
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            启用
            <Switch
              checked={draft.enabled}
              label={draft.enabled ? "停用这个 MCP" : "启用这个 MCP"}
              onChange={() => commit({ ...draft, enabled: !draft.enabled })}
            />
          </div>
        }
      >
        <div className="space-y-4 px-5 py-4">
          <div className="flex flex-wrap gap-2">
            {MCP_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => commit({ ...draft, name: preset.name, url: preset.url }, false)}
                className="h-7 rounded-full bg-white/8 px-2.5 text-[12px] text-zinc-200 hover:bg-white/12"
              >
                {preset.name}
              </button>
            ))}
          </div>
          <Field label="名称">
            <TextInput
              value={draft.name}
              onChange={(name) => commit({ ...draft, name }, false)}
              placeholder="例如 飞书"
            />
          </Field>
          <Field label="MCP 地址" hint="填写服务商提供的远程地址，例如 https://mcp.feishu.cn/mcp">
            <TextInput
              value={draft.url}
              onChange={(url) => commit({ ...draft, url }, false)}
              placeholder="https://mcp.example.com/mcp"
            />
          </Field>
          <Field label="Token" hint="可选。没有 Token 的服务可以留空。">
            <SecretInput
              value={draft.token}
              onChange={(token) => commit({ ...draft, token }, false)}
              placeholder="可选"
            />
          </Field>
          <Field label="额外请求头" hint="一行一个，格式为 名称: 值。飞书可用 X-Lark-MCP-UAT 或 X-Lark-MCP-TAT。">
            <textarea
              value={draft.headers}
              onChange={(event) => commit({ ...draft, headers: event.target.value }, false)}
              placeholder={"X-Lark-MCP-UAT: u-xxx\nX-Lark-MCP-Allowed-Tools: search-doc,fetch-doc"}
              spellCheck={false}
              rows={4}
              className="w-full rounded-lg border border-white/8 bg-black/30 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-white/25"
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => commit(draft)}>
              {saved ? "已保存" : "保存"}
            </Button>
            <Button onClick={() => void testConnection()} disabled={testing || !ready}>
              {testing ? "正在连接…" : "测试连接"}
            </Button>
            <FeedbackText feedback={feedback} />
          </div>
        </div>
        <ApiNotes>
          远程 MCP 走 Streamable HTTP。TakeFlow 会在本机服务端连接该地址，读取工具列表，再交给智能体调用。会改数据、发消息或发邮件的工具，执行前会先请你确认。
        </ApiNotes>
      </Section>

      {tools.length > 0 ? (
        <Section title="可用工具" description={`${tools.length} 个`}>
          <div className="divide-y divide-white/6">
            {tools.map((tool) => (
              <div key={tool.name} className="px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-zinc-100">{tool.name}</span>
                  <span className="text-[11px] text-zinc-500">{tool.readOnly ? "只读" : "需确认"}</span>
                </div>
                {tool.description ? <p className="mt-1 text-xs leading-5 text-zinc-500">{tool.description}</p> : null}
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}
