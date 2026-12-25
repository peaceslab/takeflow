"use client";

import { useEffect, useState } from "react";
import { IconChevron, IconPlus } from "./icons";
import { McpServerPanel } from "./mcp-server-panel";
import {
  MCP_SERVER_LIMIT,
  MCP_SERVERS_CHANGED_EVENT,
  createMcpServer,
  hydrateMcpServers,
  listMcpServers,
  mcpPresetLogin,
  mcpServerStatus,
  saveMcpServers,
  type McpServer,
} from "@/lib/mcp-servers";

export function McpPage() {
  const [servers, setServers] = useState<McpServer[]>(listMcpServers);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const selected = servers.find((item) => item.id === selectedId) || null;
  const atLimit = servers.length >= MCP_SERVER_LIMIT;

  useEffect(() => {
    let cancelled = false;
    void hydrateMcpServers().then(() => {
      if (!cancelled) setServers(listMcpServers());
    });
    const refresh = () => setServers(listMcpServers());
    window.addEventListener(MCP_SERVERS_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener(MCP_SERVERS_CHANGED_EVENT, refresh);
    };
  }, []);

  function flashSaved() {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  }

  function commitServers(next: McpServer[]) {
    setServers(next);
    saveMcpServers(next);
    flashSaved();
  }

  function addServer() {
    if (atLimit) return;
    const server = createMcpServer();
    commitServers([...servers, server]);
    setSelectedId(server.id);
  }

  function commitServer(server: McpServer, persist = true) {
    setServers((prev) => {
      const next = prev.map((item) => (item.id === server.id ? server : item));
      if (persist) saveMcpServers(next);
      return next;
    });
    if (persist) flashSaved();
  }

  function deleteServer(id: string) {
    commitServers(servers.filter((item) => item.id !== id));
    setSelectedId(null);
  }

  if (selected) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 py-10">
        <div className="mx-auto w-full max-w-[800px]">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="mb-6 flex items-center gap-1 self-start text-sm text-zinc-500 hover:text-zinc-200"
          >
            <IconChevron className="size-4 rotate-90" />
            返回 MCP
          </button>
          <McpServerPanel
            key={selected.id}
            server={selected}
            onCommit={commitServer}
            onDelete={deleteServer}
            saved={saved}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 py-10">
      <div className="mx-auto w-full max-w-[800px]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium text-zinc-100">MCP</h1>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              已预置常用远程 MCP。需要登录的先填 Token 或请求头，再打开开关；免登录的可以直接启用。启用后，对话和画布助手就能调用它的工具。
            </p>
          </div>
          <button
            type="button"
            onClick={addServer}
            disabled={atLimit}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-zinc-100 px-3.5 text-sm font-medium text-black disabled:opacity-40"
          >
            <IconPlus className="size-4" />
            添加 MCP
          </button>
        </div>

        <div className="mt-8 space-y-3">
          {servers.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-white/10 px-5 py-8 text-sm text-zinc-500">
              还没有远程 MCP。添加后填写地址，测试连接就能看到可用工具。
            </div>
          ) : (
            servers.map((server) => {
              const status = mcpServerStatus(server);
              const login = mcpPresetLogin(server.url);
              return (
                <button
                  key={server.id}
                  type="button"
                  onClick={() => setSelectedId(server.id)}
                  className="w-full rounded-3xl border border-white/8 bg-white/4 p-5 text-left transition-colors hover:bg-white/8"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[17px] font-medium text-zinc-100">{server.name || "远程 MCP"}</h2>
                        <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-400">
                          {status.label}
                        </span>
                        {login ? (
                          <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-500">
                            {login === "none" ? "免登录" : "需要登录"}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 truncate font-mono text-[12px] text-zinc-600">
                        {server.url || "填写远程地址"}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
        {atLimit ? (
          <p className="mt-4 text-sm text-zinc-500">最多添加 {MCP_SERVER_LIMIT} 个远程 MCP。</p>
        ) : null}
      </div>
    </div>
  );
}
