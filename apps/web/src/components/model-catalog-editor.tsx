"use client";

import { automaticProtocol, modelRoute } from "@/lib/model-routing";

import { VideoPolicyManager } from "./video-policy-manager";
import { reviseVideo } from "@/lib/video-policy";
import { cleanLimits, type VideoLimits } from "@/lib/video-limits";
import { VideoLimitsEditor } from "./video-limits-editor";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MODEL_CAPABILITIES,
  mergeFetchedModels,
  protocolsFor,
  setModelCapability,
  setModelProtocol,
  upsertManualModel,
  type CatalogModel,
  type ModelCapability,
  type ModelProtocol,
  type ModelSource,
} from "@/lib/model-catalog";
import { IconChevron, IconPlus, IconRefresh, IconSearch, IconTrash } from "./icons";
import { Button, FeedbackText, Section, Switch, TextInput, type Feedback } from "./settings-ui";

const SOURCE_LABEL: Record<ModelSource, string> = {
  fetched: "拉取",
  manual: "手填",
};

const CAPABILITY_TONE: Record<ModelCapability, string> = {
  chat: "bg-sky-500/10 text-sky-200/80 hover:bg-sky-500/20",
  image: "bg-emerald-500/10 text-emerald-200/80 hover:bg-emerald-500/20",
  video: "bg-amber-500/10 text-amber-200/80 hover:bg-amber-500/20",
  audio: "bg-violet-500/10 text-violet-200/80 hover:bg-violet-500/20",
  unknown: "bg-white/6 text-zinc-400 hover:bg-white/12",
};

const SELECT_CLASS =
  "h-7 cursor-pointer rounded-md border-0 px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-white/30";

/** 用途下拉：自绘箭头，配色更安静，箭头右侧留出喘气的空间。 */
const CAPABILITY_SELECT_CLASS =
  "h-7 w-[4.5rem] cursor-pointer appearance-none rounded-md border-0 pl-2 pr-6 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/25";

/**
 * 渠道的模型清单：拉取 /models 或手填，再按需启用、改用途和调用协议。
 * 首页和工具只按用途读取启用的模型。切换渠道时请用 key 重新挂载。
 */
export function ModelCatalogEditor({
  channelId,
  models,
  credentials,
  fetchPath = "/api/openai/models",
  onChange,
}: {
  channelId: string;
  models: CatalogModel[];
  /** 渠道不能拉取模型列表时传 null，只能手动添加。 */
  credentials: { baseUrl: string; apiKey: string } | null;
  /** 拉取模型走的本地代理路由。fal / Replicate 用各自的专用路由。 */
  fetchPath?: string;
  onChange: (models: CatalogModel[]) => void;
}) {
  const [fetching, setFetching] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [query, setQuery] = useState("");
  const [capability, setCapability] = useState<"all" | ModelCapability>("all");
  const [adding, setAdding] = useState(false);
  const [manualId, setManualId] = useState("");
  const [manualName, setManualName] = useState("");

  // Only inspect enabled fal endpoints, never issue requests for the entire market.
  const inspected=useRef(new Set<string>());
  useEffect(()=>{
    if(channelId!=="fal")return;
    const next=models.find(model=>model.enabled && model.capability==="video" && !inspected.current.has(model.id));
    if(!next)return;
    const abort=new AbortController();
    fetch("/api/fal/models",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({videoId:next.id}),signal:abort.signal})
     .then(r=>r.ok?r.json():null).catch(()=>null).then(data=>{
       if(abort.signal.aborted)return;
       inspected.current.add(next.id);
       if(!data?.limits)setFeedback({ok:false,text:next.id+" 规格同步失败，提交时会再次校验"});
       onChange(models.map(model=>model===next && data?.limits?reviseVideo(model,undefined,data.limits):model));
     });
    return ()=>abort.abort();
  },[channelId,models,onChange]);
  const counts = useMemo(() => {
    const result: Record<"all" | ModelCapability, number> = {
      all: models.length,
      chat: 0,
      image: 0,
      video: 0,
      audio: 0,
      unknown: 0,
    };
    for (const model of models) result[model.capability] += 1;
    return result;
  }, [models]);
  const groups = useMemo(() => groupModels(models, capability, query), [models, capability, query]);
  const canFetch = Boolean(credentials?.baseUrl.trim() && credentials.apiKey.trim());

  function updateModel(id: string, patch: (model: CatalogModel) => CatalogModel) {
    onChange(models.map((model) => (model.id === id ? patch(model) : model)));
  }

  async function fetchModels() {
    setFetching(true);
    setFeedback(null);
    try {
      const response = await fetch(fetchPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });
      const result = (await response.json()) as {
        ok: boolean;
        error?: string;
        note?:string;
        models?: import("@/lib/custom-channels").FetchedChannelModel[];
      };
      if (!result.ok) {
        setFeedback({ ok: false, text: result.error || "拉取失败" });
        return;
      }
      const fetched = result.models || [];
      if (!fetched.length) {
        setFeedback({ ok: false, text: result.note || "未读取到模型，已保留原有配置。请核对地址或手动添加模型 ID。" });
        return;
      }
      const merged = mergeFetchedModels(models, fetched, channelId);
      if (result.note) {
        const seen = new Set(merged.models.map(model => model.id));
        merged.models.push(...models.filter(model => !seen.has(model.id)));
      }
      let sync = result.note??"";
      if (channelId === "token75") {
        const catalog: Record<string, VideoLimits> | null = await fetch("/api/token75/video-limits")
          .then(r=>r.ok ? r.json() : null).catch(()=>null);
        if (catalog) {
          let matched=0;
          for (const model of merged.models) {
            if (!Object.hasOwn(catalog,model.id)) continue;
            model.videoCatalog=cleanLimits(catalog[model.id]);
            model.fetchedCapability="video";
            if (!model.capabilityPinned && model.source === "fetched") {
              if (model.capability !== "video") model.protocolPinned = undefined;
              model.capability = "video";
              model.protocol = modelRoute(channelId, model).protocol;
            }
            matched++;
          }
          sync = ` 已同步 ${matched} 个视频模型的规格。`;
        } else sync = " 规格同步失败，继续使用已保存或内置的规格。";
      }
      const before=new Map(models.map(model=>[model.id,model]));
      const metadata=new Map(fetched.map(model=>[model.id,model.videoCatalog]));
      onChange(merged.models.map(item=>{
        const prior=before.get(item.id);
        const next={...item.videoCatalog,...metadata.get(item.id)};
        return reviseVideo({...item,videoCatalog:prior?.videoCatalog},undefined,next);
      }));
      setFeedback({
        ok: true,
        text: `拉到 ${fetched.length} 个模型${merged.added ? `，新加入 ${merged.added} 个（默认未启用）` : ""}。` + sync,
      });
    } catch {
      setFeedback({ ok: false, text: "无法请求本地代理" });
    } finally {
      setFetching(false);
    }
  }

  function addManual() {
    const id = manualId.trim();
    if (!id) {
      setFeedback({ ok: false, text: "请填写模型 ID" });
      return;
    }
    onChange(upsertManualModel(models, id, manualName, channelId));
    setManualId("");
    setManualName("");
    setAdding(false);
    setFeedback({ ok: true, text: `已添加 ${manualName.trim() || id}，请确认用途后手动启用。` });
  }

  return (
    <Section
      title="模型"
      description="首页和工具只显示已启用的模型。"
      actions={
        <>
          <Button onClick={() => setAdding((current) => !current)}>
            <IconPlus className="size-3.5" />
            手动添加
          </Button>
          {credentials ? (
            <Button onClick={fetchModels} disabled={fetching || !canFetch}>
              <IconRefresh className={`size-3.5 ${fetching ? "animate-spin" : ""}`} />
              {fetching ? "拉取中…" : "拉取模型列表"}
            </Button>
          ) : null}
        </>
      }
    >
      {adding ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-white/6 bg-white/[0.02] px-5 py-3">
          <div className="min-w-48 flex-[2]">
            <TextInput value={manualId} onChange={setManualId} onEnter={addManual} placeholder="模型 ID，与渠道文档或控制台里的一致" />
          </div>
          <div className="min-w-32 flex-1">
            <TextInput value={manualName} onChange={setManualName} onEnter={addManual} placeholder="显示名（可空）" />
          </div>
          <Button variant="primary" onClick={addManual}>
            添加
          </Button>
          <Button onClick={() => setAdding(false)}>取消</Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <div className="flex rounded-lg bg-black/30 p-0.5">
          <FilterTab active={capability === "all"} label="全部" count={counts.all} onClick={() => setCapability("all")} />
          {MODEL_CAPABILITIES.map((item) => (
            <FilterTab
              key={item.id}
              active={capability === item.id}
              label={item.label}
              count={counts[item.id]}
              onClick={() => setCapability(item.id)}
            />
          ))}
        </div>
        <ModelSelection
          total={groups.matched.length}
          enabled={groups.enabled.length}
          busy={fetching}
          onSelect={(enabled) => onChange(setMatchingEnabled(models, groups.matched, enabled))}
        />
        <div className="relative w-56">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索模型名称或 ID"
            className="h-8 w-full rounded-lg border border-white/8 bg-black/30 pl-8 pr-3 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-white/25"
          />
        </div>
      </div>
      {feedback ? (
        <div className="px-5 pt-3">
          <FeedbackText feedback={feedback} />
        </div>
      ) : null}

      <VideoPolicyManager channelId={channelId} models={models} onChange={onChange}/>
      <div className="px-2 pb-2 pt-3">
        {models.length === 0 ? (
          <EmptyHint
            text={
              credentials
                ? "还没有模型。点「拉取模型列表」一次拉取全部，或手动添加模型 ID。"
                : "还没有模型。这个渠道不能拉取列表，请手动添加模型 ID。"
            }
          />
        ) : groups.enabled.length === 0 && groups.disabled.length === 0 ? (
          <EmptyHint text="没有匹配的模型。" />
        ) : (
          <div>
            {groups.enabled.length > 0 ? (
              <>
                <GroupLabel label={`已启用 ${groups.enabled.length}`} tone="on" />
                {groups.enabled.map((model) => (
                  <ModelRow
                    key={model.id}
                    model={model}
                    channelId={channelId}
                    onLimits={(limits,catalog) => updateModel(model.id,item=>reviseVideo(item,limits,catalog))}
                    onToggle={() => updateModel(model.id, (item) => ({ ...item, enabled: !item.enabled }))}
                    onCapability={(next) => updateModel(model.id, (item) => setModelCapability(item, next, channelId))}
                    onProtocol={(next) => updateModel(model.id, (item) => next ? setModelProtocol(item, next) : automaticProtocol(item, channelId))}
                    onRemove={() => onChange(models.filter((item) => item.id !== model.id))}
                  />
                ))}
              </>
            ) : null}
            {groups.disabled.length > 0 ? (
              <>
                <GroupLabel label={`未启用 ${groups.disabledTotal}`} tone="off" />
                {groups.disabled.map((model) => (
                  <ModelRow
                    key={model.id}
                    model={model}
                    channelId={channelId}
                    onLimits={(limits,catalog) => updateModel(model.id,item=>reviseVideo(item,limits,catalog))}
                    onToggle={() => updateModel(model.id, (item) => ({ ...item, enabled: !item.enabled }))}
                    onCapability={(next) => updateModel(model.id, (item) => setModelCapability(item, next, channelId))}
                    onProtocol={(next) => updateModel(model.id, (item) => next ? setModelProtocol(item, next) : automaticProtocol(item, channelId))}
                    onRemove={() => onChange(models.filter((item) => item.id !== model.id))}
                  />
                ))}
              </>
            ) : null}
          </div>
        )}
        {groups.disabledTotal > groups.disabled.length ? (
          <p className="px-3 pb-1 pt-2 text-[11px] text-zinc-600">未启用的模型只显示前 {groups.limit} 个，可以用搜索或分类找到其余模型。</p>
        ) : null}
      </div>
    </Section>
  );
}

export function setMatchingEnabled(models: CatalogModel[], matched: CatalogModel[], enabled: boolean) {
  const ids = new Set(matched.map((model) => model.id));
  return models.map((model) =>
    ids.has(model.id) && model.enabled !== enabled ? { ...model, enabled } : model,
  );
}

export function ModelSelection({
  total, enabled, onSelect, busy = false,
}: {
  total: number;
  enabled: number;
  onSelect: (enabled: boolean) => void;
  busy?: boolean;
}) {
  const all = total > 0 && enabled === total;
  return (
    <div className="flex items-center gap-2">
      <Button disabled={busy || !total} onClick={() => onSelect(!all)}>
        {all ? "取消全选" : "一键全选"}
      </Button>
      <span aria-live="polite" className="text-xs text-zinc-400">
        匹配范围已启用 {enabled}/{total}
      </span>
    </div>
  );
}

export function GroupLabel({ label, tone }: { label: string; tone: "on" | "off" }) {
  return (
    <div className="flex items-center gap-2 px-3 pb-1 pt-3">
      <span className={`text-[11px] ${tone === "on" ? "text-emerald-300/80" : "text-zinc-500"}`}>{label}</span>
      <span className="h-px flex-1 bg-white/6" />
    </div>
  );
}

export function ModelRow({
  model,
  channelId,
  onLimits,
  onToggle,
  onCapability,
  onProtocol,
  onRemove,
}: {
  model: CatalogModel;
  channelId?: string;
  onLimits?: (next:VideoLimits,catalog?:VideoLimits)=>void;
  /** 不传时不显示启用开关。 */
  onToggle?: () => void;
  onCapability: (capability: ModelCapability) => void;
  onProtocol: (protocol?: ModelProtocol) => void;
  /** 不传时不显示移除按钮，用于跨渠道总览。 */
  onRemove?: () => void;
}) {
  const protocols = protocolsFor(model.capability);
  const route = modelRoute(channelId ?? "", model);
  const detail = [model.name !== model.id ? model.id : "", model.note].filter(Boolean).join(" · ");
  return (
    <div className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/[0.03]">
      {onToggle ? <Switch checked={model.enabled} onChange={onToggle} label={`启用 ${model.name}`} /> : null}
      <div className="min-w-0 flex-1">
        <div className={`truncate text-sm ${model.enabled ? "text-zinc-100" : "text-zinc-400"}`}>{model.name}</div>
        {model.capability === "video" && channelId && onLimits && <VideoLimitsEditor model={model} channelId={channelId} onChange={onLimits} />}
        {protocols.length > 1 && (
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <span>{route.source}</span>
            <button type="button" className="text-zinc-400 underline hover:text-white"
              aria-label={model.name + (model.protocolPinned ? " 恢复自动协议" : " 锁定当前协议")}
              onClick={() => onProtocol(model.protocolPinned ? undefined : model.protocol)}>
              {model.protocolPinned ? "恢复自动" : "锁定"}
            </button>
          </div>
        )}
        {detail ? <div className="mt-0.5 truncate text-xs text-zinc-600">{detail}</div> : null}
      </div>
      <div className="w-32 shrink-0">
        {protocols.length > 1 ? (
          <select
            value={model.protocol}
            onChange={(event) => onProtocol(event.target.value as ModelProtocol)}
            aria-label={`${model.name} 的协议`}
            title={protocols.find((item) => item.id === model.protocol)?.path}
            className={`${SELECT_CLASS} w-full bg-transparent text-zinc-400 hover:bg-white/6 hover:text-zinc-200`}
          >
            {protocols.map((item) => (
              <option key={item.id} value={item.id} className="bg-zinc-900 text-zinc-100">
                {item.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <span className="relative shrink-0">
        <select
          value={model.capability}
          onChange={(event) => onCapability(event.target.value as ModelCapability)}
          aria-label={`${model.name} 的用途`}
          className={`${CAPABILITY_SELECT_CLASS} ${CAPABILITY_TONE[model.capability]}`}
        >
          {MODEL_CAPABILITIES.map((item) => (
            <option key={item.id} value={item.id} className="bg-zinc-900 text-zinc-100">
              {item.label}
            </option>
          ))}
        </select>
        <IconChevron className="pointer-events-none absolute right-1.5 top-1/2 size-3 -translate-y-1/2 text-zinc-400" />
      </span>
      <span className="w-8 shrink-0 text-center text-[11px] text-zinc-600">{SOURCE_LABEL[model.source]}</span>
      {!onRemove ? null : (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`移除 ${model.name}`}
          className="grid size-7 shrink-0 place-items-center rounded-md text-zinc-600 opacity-0 hover:bg-white/8 hover:text-rose-300 focus-visible:opacity-100 group-hover:opacity-100"
        >
          <IconTrash className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function FilterTab({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-7 items-center gap-1.5 rounded-md px-3 text-xs transition-colors ${
        active ? "bg-white/12 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
      }`}
    >
      {label}
      <span className={active ? "text-zinc-400" : "text-zinc-600"}>{count}</span>
    </button>
  );
}

function EmptyHint({ text }: { text: string }) {
  return <p className="px-3 py-8 text-center text-sm text-zinc-600">{text}</p>;
}

function groupModels(models: CatalogModel[], capability: "all" | ModelCapability, query: string) {
  const needle = query.trim().toLowerCase();
  const matched = models.filter(
    (model) =>
      (capability === "all" || model.capability === capability) &&
      (!needle || model.id.toLowerCase().includes(needle) || model.name.toLowerCase().includes(needle)),
  );
  const enabled = matched.filter((model) => model.enabled);
  const disabledAll = matched.filter((model) => !model.enabled);
  const limit = needle || capability !== "all" ? 200 : 80;
  return { matched, enabled, disabled: disabledAll.slice(0, limit), disabledTotal: disabledAll.length, limit };
}
