"use client";

import { useEffect, useState } from "react";
import { exportCanvasLibrary, inspectArchive, restoreCanvasLibrary } from "@canvas/lib/idb/archive";

const button = "rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-50";
const mb = (bytes = 0) => (bytes / 1048576).toFixed(1);

export function CanvasBackup() {
  const [space, setSpace] = useState<StorageEstimate>();
  const [pending, setPending] = useState<Awaited<ReturnType<typeof inspectArchive>>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { void navigator.storage?.estimate().then(setSpace).catch(() => undefined); }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await work(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "操作失败，请检查文件和剩余空间"); }
    finally { setBusy(false); }
  }
  return (
    <section className="space-y-5 text-sm leading-6 text-zinc-400">
      <h2 className="text-xl font-semibold text-white">画布备份</h2>
      {space && <p>本站已使用 {mb(space.usage)} MB · 浏览器配额 {mb(space.quota)} MB</p>}
      <p>备份包含全部画布、文件夹、主体、素材和工作流片段。不会导出渠道设置、对话和任务队列。远程链接不会自动下载。请在生成和上传完成后备份。</p>
      <p>文件包含作品原文和本地媒体，请妥善保管。仅恢复自己信任的备份。遇到重复项目或素材时会取消整次导入。</p>
      <div className="flex flex-wrap gap-3 text-white">
        <button disabled={busy} className={button} onClick={() => run(async () => {
          const blob = await exportCanvasLibrary();
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "TakeFlow-" + new Date().toISOString().slice(0,10) + ".takeflow";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          setMessage("已创建备份，请检查浏览器下载记录");
        })}>导出全部画布</button>
        <label className={button + " cursor-pointer focus-within:ring-2"}>导入备份
          <input className="sr-only" type="file" accept=".takeflow" disabled={busy} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            setPending(undefined);
            if (file) void run(async () => setPending(await inspectArchive(file)));
          }} />
        </label>
      </div>
      {pending && <div className="space-y-3 rounded-xl bg-white/5 p-4">
        <p>将导入 {pending.data.snapshot.projects.length} 个画布、{pending.data.snapshot.nodes.length} 个节点和 {pending.blobs.length} 个媒体文件</p>
        <button className={button} disabled={busy} onClick={() => run(async () => {
          await restoreCanvasLibrary(pending);
          setPending(undefined);
          setMessage("恢复成功，请打开画布列表查看");
          void navigator.storage?.estimate().then(setSpace).catch(() => undefined);
        })}>确认恢复</button>
        <button className="ml-4" disabled={busy} onClick={() => setPending(undefined)}>取消</button>
      </div>}
      <p role="status" className="text-zinc-200">{busy ? "正在处理…" : message}</p>
    </section>
  );
}
