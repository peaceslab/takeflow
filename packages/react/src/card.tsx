"use client";
import { useEffect, useState } from "react";
import { Position, Handle, type NodeProps } from "@xyflow/react";
import { TakeFlowError, type ModelDescriptor, type Data } from "./core.js";
import {
  Boundary,
  useTakeFlow,
  useSnapshot,
  run,
  SlotView,
  type NodeExtension,
} from "./runtime.js";
function Preview({ id }: { id: string }) {
  const { api } = useTakeFlow();
  const [attempt, retry] = useState(0);
  const [url, set] = useState(""),
    a = api.snapshot().doc?.assets.find((x) => x.id === id);
  useEffect(() => {
    let live = true,
      blob = "";
    async function load() {
      const { assets, storage } = api.adapters;
      const file = await (assets ? assets.resolve(id) : storage?.get(id));
      if (!live) return;
      if (file instanceof Blob) set((blob = URL.createObjectURL(file)));
      else if (file && /^(https?:|blob:|\/|data:image\/)/.test(file)) set(file);
      else set("missing");
    }
    load().catch(() => {
      if (live) set("missing");
    });
    return () => {
      live = false;
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [api, id, attempt]);
  if (!url || url === "missing")
    return url ? (
      <button onClick={() => retry((x) => x + 1)}>素材不可用，重试</button>
    ) : (
      <span>读取中…</span>
    );
  return a?.kind === "video" ? (
    <video controls onError={() => set("missing")} src={url} />
  ) : a?.kind === "audio" ? (
    <audio controls onError={() => set("missing")} src={url} />
  ) : (
    <img alt={a?.name ?? ""} src={url} onError={() => set("missing")} />
  );
}
function Plugin({ plugin, p }: { plugin: NodeExtension; p: NodeProps }) {
  const { api } = useTakeFlow();
  const data =
    p.data.version === plugin.version
      ? p.data
      : plugin.migrate?.(p.data, String(p.data.version));
  if (!data || !plugin.validate(data)) return <>扩展数据不兼容</>;
  return (
    <>
      <plugin.component {...p} data={data} />
      {plugin.panel && <plugin.panel {...p} data={data} />}
      {plugin.execute && api.can() && (
        <button
          onClick={() =>
            run(api, async () => {
              const result = await plugin.execute!(data);
              if (!plugin.validate({ ...data, ...result }))
                throw new TakeFlowError("INVALID_EXTENSION");
              api.nodes.update(p.id, {
                ...data,
                ...result,
                version: plugin.version,
              });
            })
          }
        >
          执行
        </button>
      )}
    </>
  );
}
function Card(p: NodeProps) {
  const { api, models, config } = useTakeFlow(),
    { id, data: d } = p;
  const s = useSnapshot(api),
    job = s.doc?.jobs.find((j) => j.nodeId === id),
    task = s.tasks.get(id);
  const plugin = config.extensions?.find(
    (x) =>
      x.type === d.nodeType &&
      x.requires?.every((k) => api.adapters[k]) !== false,
  );
  const key = (m: ModelDescriptor) => JSON.stringify([m.providerId, m.id]);
  const model =
    models.find((m) => key(m) === d.model) ??
    (!d.model ? models[0] : undefined);
  const params = { ...model?.defaults, ...(d.parameters as Data) };
  const edit = api.can();
  const change = (patch: Data) => run(api, () => api.nodes.update(id, patch));
  const handles = (ports: string[], type: "source" | "target") =>
    ports.map((name, i) => (
      <Handle
        key={name}
        id={name}
        type={type}
        position={type === "source" ? Position.Right : Position.Left}
        style={{ top: ((i + 1) * 100) / (ports.length + 1) + "%" }}
      />
    ));
  return (
    <article className="tf-node">
      {handles(plugin?.inputs ?? ["in"], "target")}
      {handles(plugin?.outputs ?? ["out"], "source")}
      <b>{plugin?.title ?? String(d.name ?? d.nodeType)}</b>
      <div className="nodrag nowheel">
        {plugin ? (
          <Boundary>
            <Plugin plugin={plugin} p={p} />
          </Boundary>
        ) : (
          <>
            {typeof d.assetId === "string" && (
              <Preview key={d.assetId} id={d.assetId} />
            )}
            <textarea
              aria-label="提示词"
              placeholder="输入提示词…"
              disabled={!edit}
              value={String(d.prompt ?? "")}
              onChange={(e) => change({ prompt: e.target.value })}
            />
            {models.length > 0 && (
              <SlotView name="modelSelector" nodeId={id}>
                <select
                  aria-label="模型"
                  disabled={!edit || !!job}
                  value={model ? key(model) : ""}
                  onChange={(e) =>
                    change({ model: e.target.value, parameters: {} })
                  }
                >
                  {!model && (
                    <option value="" disabled>
                      请选择模型
                    </option>
                  )}
                  {models.map((m) => (
                    <option key={key(m)} value={key(m)}>
                      {m.name} {m.price}
                    </option>
                  ))}
                </select>
              </SlotView>
            )}
            {Object.entries(model?.parameters?.properties ?? {}).map(
              ([k, v]) => {
                if (
                  !Object.entries(v.dependsOn ?? {}).every(
                    ([name, value]) =>
                      (params[name] ??
                        model?.parameters?.properties[name]?.default) === value,
                  )
                )
                  return null;
                const val = params[k] ?? v.default ?? v.enum?.[0] ?? "";
                const field = {
                  disabled: !edit,
                  value: String(val),
                  onChange: (
                    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
                  ) =>
                    change({
                      parameters: {
                        ...params,
                        [k]:
                          v.type === "string"
                            ? e.target.value
                            : v.type === "boolean"
                              ? e.target.value === "true"
                              : Number(e.target.value),
                      },
                    }),
                };
                return (
                  <label key={k}>
                    {v.title ?? k}
                    {v.enum || v.type === "boolean" ? (
                      <select {...field}>
                        {(v.enum ?? ["true", "false"]).map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={v.type === "string" ? "text" : "number"}
                        min={v.minimum}
                        max={v.maximum}
                        {...field}
                      />
                    )}
                  </label>
                );
              },
            )}
            {job && task?.text ? (
              <p>{task.text}</p>
            ) : (
              typeof d.result === "string" && <p>{d.result}</p>
            )}
            {edit && job ? (
              <>
                <span>
                  {task?.status ?? "待确认"} {task?.progress}
                </span>
                <button
                  onClick={() => run(api, () => api.generation.resume(job))}
                >
                  查询
                </button>
                {(api.adapters.tasks ?? api.adapters.generation)?.cancel && (
                  <button
                    onClick={() => run(api, () => api.generation.cancel(job))}
                  >
                    取消
                  </button>
                )}
              </>
            ) : edit &&
              model &&
              api.adapters.generation &&
              api.can("generate") ? (
              <button
                className="tf-primary"
                onClick={() =>
                  run(api, () => api.generation.generate(id, model))
                }
              >
                {d.status === "failed" ? "重试" : "生成"}
              </button>
            ) : null}
          </>
        )}
        {api.adapters.clipboard && (
          <button
            onClick={() =>
              run(api, () =>
                api.adapters.clipboard!.write(
                  String(d.result ?? d.prompt ?? ""),
                ),
              )
            }
          >
            复制内容
          </button>
        )}
        <SlotView name="nodeActions" nodeId={id}>
          {edit && (
            <button
              disabled={!!job}
              onClick={() => run(api, () => api.nodes.remove(id))}
            >
              删除
            </button>
          )}
        </SlotView>
      </div>
    </article>
  );
}
export const types = { card: Card };
