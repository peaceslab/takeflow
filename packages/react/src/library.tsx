"use client";
import { useContext, useEffect, useState } from "react";
import { ProjectGrid } from "./stage.js";
import { TakeFlowError } from "./core.js";
import {
  Context,
  Frame,
  run,
  scope,
  SlotView,
  useApi,
  type Options,
} from "./runtime.js";
export function CanvasLibrary(
  props: Options & { onOpenProject?: (id: string) => void },
) {
  const inherited = useContext(Context);
  if ((props.config ?? inherited).features?.library === false) return null;
  return <LibrarySession key={scope(props.config ?? inherited)} {...props} />;
}
function LibrarySession(
  props: Options & { onOpenProject?: (id: string) => void },
) {
  const inherited = useContext(Context),
    config = props.config ?? inherited;
  const api = useApi(config, props.instance);
  const [rows, set] = useState<Awaited<ReturnType<typeof api.projects.list>>>(
      [],
    ),
    [query, search] = useState(""),
    [loading, busy] = useState(true);
  const open = props.onOpenProject ?? api.adapters.navigation?.openProject;
  const reload = async () => {
    set(await api.projects.list());
    busy(false);
  };
  useEffect(() => {
    let live = true;
    api.projects
      .list()
      .then((items) => {
        if (live) {
          set(items);
          busy(false);
        }
      })
      .catch((e) => {
        if (live) {
          busy(false);
          api.report(e);
        }
      });
    return () => {
      live = false;
    };
  }, [api]);
  const visible = rows.filter((r) => r.name.includes(query));
  if (config.features?.library === false) return null;
  return (
    <Frame
      mode="library"
      runtime={{ api, config, models: [] }}
      header={
        <>
          {api.can() &&
            config.features?.importExport !== false &&
            config.formats?.map((format) => (
              <label key={format.name}>
                导入 {format.name}
                <input
                  hidden
                  type="file"
                  accept={format.accept}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      run(api, async () => {
                        const id = await api.import(
                          JSON.stringify(format.decode(await file.text())),
                        );
                        await reload();
                        open?.(id);
                      });
                  }}
                />
              </label>
            ))}
          <b>{api.adapters.i18n?.t("画布") ?? "画布"}</b>
          {api.can() && config.features?.importExport !== false && (
            <label>
              导入
              <input
                type="file"
                hidden
                accept="application/json,.json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file)
                    run(api, async () => {
                      if (file.size > 32 * 1024 * 1024)
                        throw new TakeFlowError("FILE_TOO_LARGE");
                      const id = await api.import(await file.text());
                      await reload();
                      open?.(id);
                    });
                }}
              />
            </label>
          )}
          <input
            placeholder="搜索画布"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </>
      }
    >
      <div className="tf-scroll-area">
        <ProjectGrid
          className="tf-projects"
          rows={visible}
          loading={
            loading ? (
              <SlotView name="loading">
                {config.brand?.loading ?? "加载中…"}
              </SlotView>
            ) : null
          }
          create={
            api.can() && (
              <button
                className="tf-create"
                onClick={() =>
                  run(api, async () => {
                    const id = await api.projects.create();
                    await reload();
                    open?.(id);
                  })
                }
              >
                ＋ 新建画布
              </button>
            )
          }
          render={(r) => (
            <article key={r.id}>
              <button disabled={!open} onClick={() => open?.(r.id)}>
                {r.name}
              </button>
              {api.can() && (
                <button
                  onClick={() =>
                    run(api, async () => {
                      await api.projects.duplicate(r.id);
                      await reload();
                    })
                  }
                >
                  复制
                </button>
              )}
              {api.can() && api.can("delete") && (
                <button
                  onClick={() =>
                    run(api, async () => {
                      if (confirm("删除此画布？")) {
                        await api.projects.delete(r.id, r.revision);
                        await reload();
                      }
                    })
                  }
                >
                  删除
                </button>
              )}
            </article>
          )}
        />
        {!loading && !visible.length && (
          <SlotView name="emptyState">
            <p>{config.brand?.empty ?? "暂无画布"}</p>
          </SlotView>
        )}
      </div>
    </Frame>
  );
}
