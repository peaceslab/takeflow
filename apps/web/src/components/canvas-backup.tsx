"use client";

import { useEffect, useRef, useState } from "react";
import { exportCanvasLibrary, inspectArchive, restoreCanvasLibrary } from "@canvas/lib/idb/archive";
import { Button, Section } from "./settings-ui";

const mb = (bytes = 0) => (bytes / 1048576).toFixed(1);

export function CanvasBackup() {
  const [space, setSpace] = useState<StorageEstimate>();
  const [pending, setPending] = useState<Awaited<ReturnType<typeof inspectArchive>>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void navigator.storage?.estimate().then(setSpace).catch(() => undefined);
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "操作失败，请检查文件和剩余空间");
    } finally {
      setBusy(false);
    }
  }

  function exportAll() {
    void run(async () => {
      const blob = await exportCanvasLibrary();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `TakeFlow-${new Date().toISOString().slice(0, 10)}.takeflow`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      setMessage("已创建备份，请检查浏览器下载记录");
    });
  }

  function pickFile(file?: File) {
    setPending(undefined);
    if (file) void run(async () => setPending(await inspectArchive(file)));
  }

  return (
    <div className="space-y-5">
      <Section title="存储占用" description="浏览器的本地空间">
        <p className="px-5 py-4 text-sm text-zinc-400">
          {space ? `已使用 ${mb(space.usage)} MB · 配额 ${mb(space.quota)} MB` : "正在读取…"}
        </p>
      </Section>

      <Section title="备份与恢复" description="导出或导入全部画布数据">
        <div className="space-y-4 px-5 py-4">
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" onClick={exportAll} disabled={busy}>
              导出全部画布
            </Button>
            <Button onClick={() => fileRef.current?.click()} disabled={busy}>
              导入备份
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".takeflow"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                pickFile(file);
              }}
            />
          </div>

          {pending ? (
            <div className="space-y-3 rounded-xl bg-white/5 p-4 text-sm text-zinc-300">
              <p>
                将导入 {pending.data.snapshot.projects.length} 个画布、{pending.data.snapshot.nodes.length} 个节点和{" "}
                {pending.blobs.length} 个媒体文件
              </p>
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await restoreCanvasLibrary(pending);
                      setPending(undefined);
                      setMessage("恢复成功，请打开画布列表查看");
                      void navigator.storage?.estimate().then(setSpace).catch(() => undefined);
                    })
                  }
                >
                  确认恢复
                </Button>
                <Button onClick={() => setPending(undefined)} disabled={busy}>
                  取消
                </Button>
              </div>
            </div>
          ) : null}

          <p className="text-xs leading-5 text-zinc-500">
            备份包含全部画布、文件夹、素材和工作流片段，不含渠道设置、对话和任务队列。
          </p>

          <details className="group text-xs leading-5 text-zinc-500">
            <summary className="cursor-pointer select-none list-none hover:text-zinc-300">
              <span className="inline-block transition-transform group-open:rotate-90">›</span> 注意事项
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>远程链接不会自动下载，备份前请先完成生成和上传。</li>
              <li>文件含作品原文和本地媒体，请妥善保管，仅恢复自己信任的备份。</li>
              <li>遇到重复项目或素材时会取消整次导入。</li>
            </ul>
          </details>

          <p role="status" className="text-sm text-zinc-300">
            {busy ? "正在处理…" : message}
          </p>
        </div>
      </Section>
    </div>
  );
}
