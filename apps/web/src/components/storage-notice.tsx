"use client";
import { useEffect, useState } from "react";
import { hydrateStorageSettings } from "@/lib/storage-settings";

export function StorageNotice() {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    void hydrateStorageSettings().catch(() => setNotice("存储配置加载失败，请刷新后重试。"));
    const show = (event: Event) => setNotice((event as CustomEvent<string>).detail);
    window.addEventListener("takeflow:storage-warning", show);
    return () => window.removeEventListener("takeflow:storage-warning", show);
  }, []);
  return notice ? (
    <div role="alert" className="fixed bottom-6 left-1/2 z-[99999] w-max max-w-[90vw] -translate-x-1/2 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-950 shadow-lg">
      {notice}
      <button type="button" className="ml-3 underline" onClick={() => setNotice("")}>知道了</button>
    </div>
  ) : null;
}
