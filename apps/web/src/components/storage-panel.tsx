"use client";

import { useEffect, useState } from "react";
import { createS3StorageAdapter } from "@takeflow/react/storage";
import { buildS3Config } from "@canvas/lib/api/storage-backend";
import { pendingUploads, retryUploads } from "@canvas/lib/idb/generation-history";
import { generatedCacheUsage, pruneGeneratedCache } from "@canvas/lib/idb/browser-flow-store";
import {
  loadStorageSettings,
  saveStorageSettings,
  storageBackendReady,
  type S3StorageSettings,
  type StorageSettings,
} from "@/lib/storage-settings";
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

const mb = (bytes: number | undefined) => ((bytes ?? 0) / 1048576).toFixed(1);

async function readEstimate(): Promise<StorageEstimate | undefined> {
  try {
    return await navigator.storage?.estimate();
  } catch {
    return undefined;
  }
}

async function readPersisted(): Promise<boolean | undefined> {
  try {
    return await navigator.storage?.persisted();
  } catch {
    return undefined;
  }
}

/** 百分数文本转比例；超出合理范围时不改动设置。 */
function ratioFromText(text: string): number | null {
  const percent = Number(text);
  if (!Number.isFinite(percent) || percent < 10 || percent > 95) return null;
  return percent / 100;
}

function readBrowserState() {
  return Promise.all([
    readEstimate(),
    readPersisted(),
    generatedCacheUsage().catch(() => ({ bytes: 0, count: 0 })),
  ]);
}

export function StoragePanel() {
  const [settings, setSettings] = useState<StorageSettings>(loadStorageSettings);
  const [ratioText, setRatioText] = useState(() => String(Math.round(loadStorageSettings().softLimitRatio * 100)));
  const [space, setSpace] = useState<StorageEstimate>();
  const [persisted, setPersisted] = useState<boolean>();
  const [generated, setGenerated] = useState<{ bytes: number; count: number }>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<"persist" | "prune" | "retry" | "test" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const s3 = settings.s3;
  const ratio = ratioFromText(ratioText) ?? settings.softLimitRatio;
  const usedPercent = space?.quota ? Math.min(100, ((space.usage ?? 0) / space.quota) * 100) : 0;
  const overThreshold = Boolean(space?.quota && (space.usage ?? 0) > space.quota * ratio);

  const [pending, setPending] = useState(0);
  useEffect(() => {
    const update = () => void pendingUploads().then(keys => setPending(keys.length)).catch(() => undefined);
    update();
    window.addEventListener("takeflow:storage-warning", update);
    return () => window.removeEventListener("takeflow:storage-warning", update);
  }, []);

  async function retry() {
    if (!window.confirm("将待上传文件发送到当前已保存的对象存储。确认目标桶无误后继续。")) return;
    setBusy("retry");
    try {
      await retryUploads();
      await refresh();
      setFeedback({ ok: true, text: "上传已完成，原有素材链接仍可使用。" });
    } catch {
      setFeedback({ ok: false, text: "重试失败，请检查已保存的对象存储配置。本地文件已保留。" });
    } finally {
      void pendingUploads().then(keys => setPending(keys.length)).catch(() => undefined);
      setBusy(null);
    }
  }

  async function refresh() {
    const [estimate, stored, cache] = await readBrowserState();
    setSpace(estimate);
    setPersisted(stored);
    setGenerated(cache);
  }

  useEffect(() => {
    void readBrowserState().then(([estimate, stored, cache]) => {
      setSpace(estimate);
      setPersisted(stored);
      setGenerated(cache);
    });
  }, []);

  function flashSaved() {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  }

  function patchS3(patch: Partial<S3StorageSettings>) {
    setSettings((prev) => ({ ...prev, s3: { ...prev.s3, ...patch } }));
  }

  function persist(next: StorageSettings, notify = false) {
    setSettings(next);
    void saveStorageSettings(next).then((ok) => {
      if (ok) {
        if (notify) flashSaved();
      } else {
        setFeedback({ ok: false, text: "写入本地存储失败，请检查浏览器权限。" });
      }
    });
  }

  function setBackend(useS3: boolean) {
    setFeedback(null);
    persist({ ...settings, backend: useS3 ? "s3" : "local" }, true);
  }

  function save() {
    setFeedback(null);
    persist({ ...settings, softLimitRatio: ratio }, true);
  }

  async function requestPersist() {
    setBusy("persist");
    setFeedback(null);
    try {
      const granted = await navigator.storage?.persist?.();
      await refresh();
      setFeedback(
        granted
          ? { ok: true, text: "已获得持久化存储，浏览器不会自动回收画布数据。" }
          : { ok: false, text: "浏览器没有授予持久化，空间紧张时仍可能自动回收缓存。" },
      );
    } catch {
      setFeedback({ ok: false, text: "申请持久化失败。" });
    } finally {
      setBusy(null);
    }
  }

  async function prune() {
    if (!space?.quota) {
      setFeedback({ ok: false, text: "浏览器还没给出配额，暂时无法按阈值清理。" });
      return;
    }
    if (!window.confirm("将永久删除超出阈值且未被引用的本地生成文件。请先保存所有画布并完成备份。继续清理？")) return;
    setBusy("prune");
    setFeedback(null);
    try {
      const [estimate, cache] = await Promise.all([readEstimate(), generatedCacheUsage()]);
      const quota = estimate?.quota ?? space.quota;
      const used = estimate?.usage ?? space.usage ?? cache.bytes;
      const excess = Math.max(0, used - Math.floor(quota * ratio));
      const result = await pruneGeneratedCache(Math.max(0, cache.bytes - excess));
      await refresh();
      setFeedback(
        result.removed > 0
          ? { ok: true, text: `已清理 ${result.removed} 个生成结果，释放 ${mb(result.freedBytes)} MB。` }
          : { ok: true, text: "缓存已在阈值内，或剩余文件仍有关联，已保留。" },
      );
    } catch {
      setFeedback({ ok: false, text: "清理失败，请稍后再试。" });
    } finally {
      setBusy(null);
    }
  }

  async function testConnection() {
    const config = buildS3Config(settings);
    if (!config) {
      setFeedback({ ok: false, text: "请先补全端点、地域、桶名和密钥。" });
      return;
    }
    setBusy("test");
    setFeedback(null);
    try {
      const adapter = createS3StorageAdapter(config);
      const entries = (await adapter.list?.(s3.prefix || undefined)) ?? [];
      const bytes = entries.reduce((sum, entry) => sum + (entry.size || 0), 0);
      setFeedback({ ok: true, text: `连接成功，桶内可见 ${entries.length} 个对象 · ${mb(bytes)} MB。` });
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : "连接失败，请检查密钥与桶权限。" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <PanelHeader
        title="存储"
        summary="生成产物和上传素材的落盘位置，浏览器本地或自己的对象存储。"
        status={{ ready: storageBackendReady(settings), label: settings.backend === "s3" ? "对象存储" : "浏览器本地" }}
      />

      <Section title="浏览器空间" description="本地媒体与生成缓存共用的配额">
        <div className="space-y-3 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span>
              {space ? `已使用 ${mb(space.usage)} MB · 配额 ${mb(space.quota)} MB` : "正在读取…"}
            </span>
            <span className={persisted ? "text-emerald-300" : "text-zinc-500"}>
              {persisted === undefined ? "" : persisted ? "持久化已开启" : "未申请持久化"}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
            <div className="h-full rounded-full bg-white/40" style={{ width: `${usedPercent}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={requestPersist} disabled={busy !== null || persisted === true}>
              {persisted ? "已持久化" : busy === "persist" ? "申请中…" : "申请持久化存储"}
            </Button>
            <p className="min-w-0 flex-1 text-[11px] leading-5 text-zinc-600">
              持久化后浏览器不会在磁盘紧张时自动清空画布数据；配额内不设硬上限。
            </p>
          </div>
          {overThreshold ? (
            <p className="text-[11px] leading-5 text-amber-300/90">
              本地占用已超过配额的 {Math.round(ratio * 100)}%，可以在下面按阈值清理生成缓存。
            </p>
          ) : null}
        </div>
      </Section>

      <Section
        title="生成缓存"
        description={
          generated
            ? `${generated.count} 个生成结果 · ${mb(generated.bytes)} MB`
            : "正在统计生成结果"
        }
        actions={
          <>
            <Button onClick={save}>{saved ? "已保存" : "保存"}</Button>
            {pending > 0 && <Button onClick={retry} disabled={busy !== null}>重试上传（{pending}）</Button>}
            <Button onClick={prune} disabled={busy !== null || !generated?.count}>
              {busy === "prune" ? "清理中…" : "按阈值清理"}
            </Button>
          </>
        }
      >
        <div className="space-y-4 px-5 py-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="软阈值（占配额比例）" hint="占用超过阈值时提示清理，不会自动删除。">
              <TextInput
                value={ratioText}
                onChange={setRatioText}
                onEnter={save}
                placeholder="80"
              />
            </Field>
            <Field label="当前阈值" hint="清理时按最旧优先删除浏览器本地的生成结果。">
              <p className="flex h-9 items-center text-sm text-zinc-300">
                {space ? `${((space.quota ?? 0) * ratio / 1048576).toFixed(1)} MB（${Math.round(ratio * 100)}%）` : "等待配额"}
              </p>
            </Field>
          </div>
          <p className="text-[11px] leading-5 text-zinc-600">
            仅清理未被引用的本地生成文件。保留关联项目、对话、主体、工作流、任务、共享素材和远端对象。
          </p>
        </div>
      </Section>

      <Section
        title="对象存储"
        description="一套 S3 兼容适配，覆盖 Cloudflare R2、阿里云 OSS、腾讯 COS、MinIO、Backblaze B2"
        actions={
          <Switch
            checked={settings.backend === "s3"}
            onChange={() => setBackend(settings.backend !== "s3")}
            label="使用对象存储"
          />
        }
      >
        {settings.backend === "s3" ? (
          <>
            <div className="space-y-4 px-5 py-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="端点 Endpoint" hint="R2 形如 https://<账号>.r2.cloudflarestorage.com">
                  <TextInput
                    value={s3.endpoint}
                    onChange={(endpoint) => patchS3({ endpoint })}
                    placeholder="https://s3.us-east-1.amazonaws.com"
                  />
                </Field>
                <Field label="地域 Region" hint="R2 固定填 auto；阿里云 OSS 按 bucket 所在地域。">
                  <TextInput value={s3.region} onChange={(region) => patchS3({ region })} placeholder="auto" />
                </Field>
                <Field label="桶 Bucket">
                  <TextInput value={s3.bucket} onChange={(bucket) => patchS3({ bucket })} placeholder="takeflow" />
                </Field>
                <Field label="对象键前缀" hint="可选，同一桶里隔离数据，例如 takeflow/assets。">
                  <TextInput value={s3.prefix} onChange={(prefix) => patchS3({ prefix })} placeholder="takeflow" />
                </Field>
                <Field label="Access Key ID">
                  <TextInput
                    value={s3.accessKeyId}
                    onChange={(accessKeyId) => patchS3({ accessKeyId })}
                    placeholder="AKIA..."
                  />
                </Field>
                <Field label="Secret Access Key">
                  <SecretInput
                    value={s3.secretAccessKey}
                    onChange={(secretAccessKey) => patchS3({ secretAccessKey })}
                    placeholder="••••••••"
                  />
                </Field>
                <Field label="会话令牌 Session Token" hint="STS 临时凭证才需要，长期密钥留空。">
                  <SecretInput
                    value={s3.sessionToken}
                    onChange={(sessionToken) => patchS3({ sessionToken })}
                    placeholder="可选"
                  />
                </Field>
                <Field label="公共访问前缀" hint="绑定自定义域名或 CDN 时填；私有桶留空走签名地址。">
                  <TextInput
                    value={s3.publicBaseUrl}
                    onChange={(publicBaseUrl) => patchS3({ publicBaseUrl })}
                    placeholder="https://cdn.example.com"
                  />
                </Field>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-white/[0.03] px-3.5 py-3">
                <div className="min-w-0">
                  <div className="text-sm text-zinc-200">路径风格寻址</div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">MinIO、自建网关需要开启；S3 / R2 保持关闭。</div>
                </div>
                <Switch
                  checked={s3.forcePathStyle}
                  onChange={() => patchS3({ forcePathStyle: !s3.forcePathStyle })}
                  label="路径风格寻址"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" onClick={save}>
                  {saved ? "已保存" : "保存"}
                </Button>
                <Button onClick={testConnection} disabled={busy !== null}>
                  {busy === "test" ? "测试中…" : "测试连接"}
                </Button>
                <span className="ml-1">
                  <FeedbackText feedback={feedback} />
                </span>
              </div>
            </div>
            <ApiNotes>
              上传用 SDK 里的 SigV4 现签 <code>PUT</code> 直传，私有桶读取时现签 <code>GET</code>，密钥只留在本机浏览器，
              不写进画布文档。测试连接走 <code>GET /?list-type=2</code>，需要桶允许列举；桶还要放开本站的{" "}
              <code>CORS</code>（<code>PUT</code> / <code>GET</code> / <code>HEAD</code>）。
            </ApiNotes>
          </>
        ) : (
          <p className="px-5 py-4 text-sm leading-6 text-zinc-500">
            现在用浏览器本地空间存放媒体文件。开启后，新生成的图片、视频和上传素材会直接写进你自己的桶，
            本地只留元数据。
          </p>
        )}
      </Section>
    </div>
  );
}
