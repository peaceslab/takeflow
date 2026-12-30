"use client";
import { useRef, useEffect, useState } from "react";
import type { Asset } from "./core.js";
import { useTakeFlow, run, SlotView } from "./runtime.js";
export function Tools() {
  const { config: c, api, models } = useTakeFlow(),
    { assets, subjects, prompts, generation } = api.adapters,
    f = c.features ?? {};
  const [search, query] = useState(""),
    [cursor, next] = useState<string>(),
    [progress, percent] = useState<number>(),
    [question, ask] = useState(""),
    controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const [items, set] = useState<Asset[]>([]),
    [show, toggle] = useState(false);
  const [people, list] = useState<
    Awaited<ReturnType<NonNullable<typeof subjects>["list"]>>["items"]
  >([]);
  const [texts, showTexts] = useState<{ name: string; text: string }[]>([]);
  useEffect(() => {
    if (!show || !assets) return;
    let live = true;
    const refresh = () =>
      run(api, async () => {
        const page = await assets.list({ search, limit: 24 });
        if (live) {
          set(page.items);
          next(page.cursor);
        }
      });
    refresh();
    const off = assets.subscribe?.(refresh);
    return () => {
      live = false;
      off?.();
    };
  }, [api, assets, show, search]);
  if (!api.can()) return null;
  return (
    <nav>
      <SlotView name="toolbar">
        <button
          className="tf-primary"
          onClick={() => api.nodes.add({ name: "创作节点" })}
        >
          ＋ 添加节点
        </button>
        {c.extensions
          ?.filter((p) => p.requires?.every((k) => api.adapters[k]) !== false)
          .map((p) => (
            <button
              key={p.type}
              onClick={() => api.nodes.add({ version: p.version }, p.type)}
            >
              {p.title}
            </button>
          ))}
        {f.assetLibrary !== false && assets && (
          <SlotView name="assetPicker">
            <button
              onClick={() =>
                run(api, async () => {
                  if (assets.pick) {
                    const a = await assets.pick();
                    if (a) api.assets.insert(a);
                  } else toggle(!show);
                })
              }
            >
              资产库
            </button>
            {assets.upload && (
              <label>
                上传{progress != null && progress + "%"}
                <input
                  type="file"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      run(api, async () => {
                        try {
                          api.assets.insert(
                            await assets.upload!(file, percent),
                          );
                        } finally {
                          percent(undefined);
                        }
                      });
                  }}
                />
              </label>
            )}
          </SlotView>
        )}
        {subjects && f.subjectLibrary !== false && (
          <SlotView name="subjectPicker">
            <button
              onClick={() =>
                run(api, async () =>
                  list(people.length ? [] : (await subjects.list()).items),
                )
              }
            >
              主体库
            </button>
          </SlotView>
        )}
        {prompts && f.promptLibrary !== false && (
          <button
            onClick={() =>
              run(api, async () =>
                showTexts(texts.length ? [] : (await prompts.list()).items),
              )
            }
          >
            提示词库
          </button>
        )}
        {api.adapters.agent && f.agent !== false && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              controller.current?.abort();
              const ctl = (controller.current = new AbortController());
              run(api, async () => {
                const result = await api.adapters.agent!.ask(
                  question,
                  ctl.signal,
                );
                if (!ctl.signal.aborted)
                  api.nodes.add({ result, name: "Agent" });
              });
            }}
          >
            <input
              placeholder="询问 Agent"
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
            <button>发送</button>
          </form>
        )}
        <button onClick={() => run(api, api.history.undo)}>撤销</button>
        <button onClick={() => run(api, api.history.redo)}>重做</button>
        {(!generation || !models.length) && <small>未连接生成模型</small>}
      </SlotView>
      {show && (
        <aside>
          <input
            placeholder="搜索资产"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          {cursor && assets && (
            <button
              onClick={() =>
                run(api, async () => {
                  const page = await assets.list({ cursor, search, limit: 24 });
                  set((old) => old.concat(page.items));
                  next(page.cursor);
                })
              }
            >
              加载更多
            </button>
          )}
          {!items.length && "暂无素材"}
          {items.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                api.assets.insert(a);
                toggle(false);
              }}
            >
              {a.name}
            </button>
          ))}
        </aside>
      )}
      {people.map((a) => (
        <button
          key={a.id}
          onClick={() =>
            api.nodes.add({
              name: a.name,
              prompt: a.description,
              subjectId: a.id,
              assetId: a.images[0],
              images: a.images,
              voiceId: a.voiceId,
            })
          }
        >
          {a.name}
        </button>
      ))}
      {texts.map((p, i) => (
        <button
          key={i}
          onClick={() => api.nodes.add({ name: p.name, prompt: p.text })}
        >
          {p.name}
        </button>
      ))}
    </nav>
  );
}
