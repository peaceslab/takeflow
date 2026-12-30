"use client";
import { useId, useContext, useEffect, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlowProvider,
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type Edge,
} from "@xyflow/react";
import { CanvasStage } from "./stage.js";
import { types } from "./card.js";
import { Tools } from "./toolbar.js";
import { TakeFlowError, type ModelDescriptor } from "./core.js";
import {
  Context,
  Frame,
  scope,
  useApi,
  useTakeFlow,
  useSnapshot,
  run,
  SlotView,
  type Options,
} from "./runtime.js";
function Board() {
  const { api, config } = useTakeFlow();
  const { doc } = useSnapshot(api),
    uid = useId().replace(/[^\w-]/g, "");
  const [nodes, setNodes] = useState<Node[]>([]),
    [edges, setEdges] = useState<Edge[]>([]);
  const edit = api.can();
  useEffect(() => {
    if (!doc) return;
    setNodes((prev) => {
      const cache = new Map(prev.map((n) => [n.id, n]));
      return doc.nodes.map((n) => ({
        id: n.id,
        position: n.position,
        parentId: n.parentId,
        type: "card",
        data: { ...n.data, nodeType: n.type },
        measured: cache.get(n.id)?.measured,
        selected: cache.get(n.id)?.selected,
      }));
    });
  }, [doc?.nodes]);
  useEffect(() => {
    if (doc)
      setEdges(
        doc.edges.map(({ source, target, id, sourceHandle, targetHandle }) => ({
          source,
          target,
          id,
          sourceHandle,
          targetHandle,
        })),
      );
  }, [doc?.edges]);
  if (!doc)
    return (
      <SlotView name="loading">{config.brand?.loading ?? "加载中…"}</SlotView>
    );
  return (
    <div
      className="tf-board"
      onKeyDown={(e) => {
        if (
          edit &&
          e.key === "Delete" &&
          !(e.target as HTMLElement).closest(
            "input,textarea,select,[contenteditable]",
          )
        ) {
          const edgeIds = edges
            .filter((edge) => edge.selected)
            .map((edge) => edge.id);
          if (edgeIds.length && !api.selection.get().length) {
            e.preventDefault();
            e.stopPropagation();
            api.dispatch({ type: "delete_elements", nodeIds: [], edgeIds });
          }
        }
      }}
    >
      <CanvasStage
        embedded
        id={uid}
        deleteKeyCode={null}
        canEdit={edit}
        nodes={nodes}
        edges={edges}
        nodeTypes={types}
        onlyRenderVisibleElements={nodes.length > 100}
        initialViewport={doc.viewport}
        onInit={(flow) => {
          api.viewport.bind(() => void flow.fitView());
        }}
        onMoveEnd={(_, viewport) => {
          if (edit) api.projects.update({ viewport }, false);
        }}
        onNodesChange={(changes) =>
          setNodes((rows) => applyNodeChanges(changes, rows))
        }
        onNodeDragStop={(_, n) =>
          api.dispatch({
            type: "patch_node",
            nodeId: n.id,
            patch: { position: n.position },
          })
        }
        onReconnect={(old, c) =>
          api.dispatch({ type: "reconnect_edge", edgeId: old.id, ...c })
        }
        onEdgesChange={(changes) =>
          setEdges((rows) => applyEdgeChanges(changes, rows))
        }
        onSelectionChange={(selection) => {
          const ids = selection.nodes.map((n) => n.id);
          if (ids.join() !== api.selection.get().join()) api.selection.set(ids);
        }}
        onConnect={(c) =>
          api.dispatch({
            type: "create_edge",
            edge: { ...c, id: crypto.randomUUID() },
          })
        }
      >
        <Background id={uid} gap={24} color="var(--tf-grid)" />
        <Controls showInteractive={false} />
        {config.features?.minimap && <MiniMap />}
      </CanvasStage>
    </div>
  );
}

export type EditorProps = Options & { projectId: string; onBack?: () => void };
export function CanvasEditor(props: EditorProps) {
  const inherited = useContext(Context);
  if ((props.config ?? inherited).features?.editor === false) return null;
  return (
    <Session
      key={scope(props.config ?? inherited) + props.projectId}
      {...props}
    />
  );
}
function download(name: string, content: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([content], { type: "application/octet-stream" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Session(props: EditorProps) {
  const inherited = useContext(Context),
    config = props.config ?? inherited,
    api = useApi(config, props.instance);
  const { doc, status } = useSnapshot(api),
    [models, set] = useState<ModelDescriptor[]>([]);
  const back =
    props.onBack ??
    api.adapters.navigation?.backToLibrary ??
    api.adapters.navigation?.closeProject;
  const disabled = config.features?.editor === false;
  useEffect(() => {
    if (disabled) return;
    let live = true,
      sequence = 0;
    const models = api.adapters.models;
    function load() {
      const n = ++sequence;
      if (models)
        run(api, async () => {
          const list = await models.list();
          if (live && sequence === n)
            set(list.filter((m) => m.enabled !== false));
        });
    }
    load();
    const off = models?.subscribe?.(load);
    if (api.snapshot().doc?.id !== props.projectId)
      run(api, () => api.projects.open(props.projectId));
    return () => {
      live = false;
      off?.();
    };
  }, [api, disabled, props.projectId]);
  useEffect(() => {
    const cleanup: (() => void)[] = [],
      ids = new Set<string>();
    for (const plugin of config.extensions ?? [])
      run(api, () => {
        if (!/^[\w-]+:[\w-]+$/.test(plugin.type) || ids.has(plugin.type))
          throw new TakeFlowError("INVALID_PLUGIN");
        ids.add(plugin.type);
        if (plugin.requires?.some((k) => !api.adapters[k]))
          throw new TakeFlowError("PLUGIN_CAPABILITY_UNAVAILABLE");
        const off = plugin.setup?.(api);
        if (off) cleanup.push(off);
      });
    return () => cleanup.forEach((fn) => run(api, fn));
  }, [api, config.extensions]);
  if (disabled) return null;
  return (
    <Frame
      runtime={{ api, config, models }}
      mode="editor"
      header={
        <>
          {back && (
            <button
              onClick={() =>
                run(api, async () => {
                  if (doc) await api.projects.save();
                  back();
                })
              }
            >
              ← 返回
            </button>
          )}
          {doc && (
            <input
              aria-label="画布名称"
              disabled={!api.can()}
              value={doc.name}
              onChange={(e) =>
                api.projects.update({ name: e.target.value }, false)
              }
            />
          )}
          <small>{status}</small>
          {doc && api.can() && (
            <button onClick={() => run(api, api.projects.save)}>保存</button>
          )}
          {doc &&
            config.features?.importExport !== false &&
            config.formats?.map((format) => (
              <button
                key={format.name}
                onClick={() =>
                  run(api, () =>
                    download(
                      doc.id + format.accept,
                      format.encode(JSON.parse(api.export())),
                    ),
                  )
                }
              >
                导出 {format.name}
              </button>
            ))}
          {doc && config.features?.importExport !== false && (
            <button
              onClick={() =>
                run(api, () => {
                  download(doc.id + ".json", api.export());
                })
              }
            >
              导出
            </button>
          )}
        </>
      }
    >
      {doc && <Tools />}
      <ReactFlowProvider>
        <Board />
      </ReactFlowProvider>
    </Frame>
  );
}
