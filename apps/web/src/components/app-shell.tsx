"use client";

import { useEffect, useState } from "react";
import { Sidebar } from "./sidebar";
import { MainViews } from "./main-views";
import { hydrateChannelSettings } from "@/lib/settings-store";
import { hydrateToolSettings } from "@/lib/tool-settings";
import { hydrateUserSkills } from "@/lib/user-skills";
import { hydrateMcpServers } from "@/lib/mcp-servers";
import { hydrateStorageSettings } from "@/lib/storage-settings";
import { WorkspaceProvider } from "@/lib/workspace-context";
import { CrescentSpinner } from "./crescent-spinner";

export function AppShell() {
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      hydrateChannelSettings(),
      hydrateToolSettings(),
      hydrateUserSkills(),
      hydrateMcpServers(),
      hydrateStorageSettings(),
    ])
      .catch((error) => console.error("Failed to load settings from IndexedDB", error))
      .finally(() => {
        if (!cancelled) setSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!settingsLoaded) {
    return (
      <div className="flex h-screen items-center justify-center bg-black">
        <CrescentSpinner size={32} label="正在加载" />
      </div>
    );
  }

  return (
    <WorkspaceProvider>
      <ShellFrame />
    </WorkspaceProvider>
  );
}

function ShellFrame() {
  const [writeFailed, setWriteFailed] = useState(false);
  useEffect(() => {
    const onFailure = () => setWriteFailed(true);
    window.addEventListener("takeflow:save-error", onFailure);
    return () => window.removeEventListener("takeflow:save-error", onFailure);
  }, []);
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const adapt = () => setCollapsed(media.matches);
    media.addEventListener("change", adapt);
    return () => media.removeEventListener("change", adapt);
  }, []);

  return (
    <div className="tf-workspace flex h-screen overflow-hidden bg-black text-zinc-100">
      {!collapsed && <button aria-label="关闭导航" className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setCollapsed(true)} />}
      <Sidebar
        collapsed={collapsed}
        onToggle={() => setCollapsed((value) => !value)}
      />
      <section className="relative max-md:ml-16 flex min-h-0 min-w-0 flex-1 flex-col bg-black">
        {writeFailed && <div role="alert" className="bg-red-950 p-3 text-sm">设置未能保存到本机，请检查空间并重新保存。<button onClick={() => setWriteFailed(false)}>关闭</button></div>}
        <MainViews />
      </section>
    </div>
  );
}
