import { applyCanvasCommand, type PersistedCanvasCommand } from "./commands.js";
import type {
  HostConfig,
  TakeFlowDocument as Doc,
  Data,
  Asset,
  GenerationTask,
  TaskRef,
  ModelDescriptor,
  GenerationRequest,
  TakeFlowAdapters,
  Unsubscribe,
} from "./contracts.js";
import { createLocalAdapters } from "./adapters.js";
import {
  check,
  createProject,
  exportProject,
  importProject,
  migrateProject,
  parametersFor,
  TakeFlowError,
  validateProject,
} from "./document.js";
export * from "./contracts.js";
export * from "./document.js";
export * from "./video-capabilities.js";
export type Events = {
  "project:opened": string;
  "project:saved": number;
  "node:created": string;
  "node:updated": string;
  "node:deleted": string;
  "asset:created": string;
  "selection:changed": string[];
  "generation:started": string;
  "generation:progress": string;
  "generation:failed": string;
  "generation:completed": string;
  error: string;
  change: void;
};
type Command = PersistedCanvasCommand extends infer T
  ? T extends unknown
    ? Omit<T, "cause" | "commandId" | "projectId">
    : never
  : never;
export function createTakeFlow(config: HostConfig = {}) {
  const adapters: TakeFlowAdapters = {
    ...(!config.strictHost &&
      createLocalAdapters(
        config.userId,
        config.workspaceId,
        config.adapters?.storage,
      )),
    ...config.adapters,
  };
  const listeners = new Map<string, Set<(value: never) => void>>();
  function on<K extends keyof Events>(
    key: K,
    fn: (value: Events[K]) => void,
  ): Unsubscribe {
    let set = listeners.get(key);
    if (!set) listeners.set(key, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }
  function emit<K extends keyof Events>(key: K, v: Events[K]) {
    listeners.get(key)?.forEach((fn) => {
      try {
        fn(v as never);
      } catch {
        if (key !== "error") emit("error", "LISTENER");
      }
    });
  }
  let doc: Doc | undefined,
    base: Doc | undefined,
    epoch = 0,
    serial = Promise.resolve(),
    disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const undo: Doc[] = [],
    redo: Doc[] = [],
    active = new Map<string, AbortController>();
  let state = {
    doc,
    error: "",
    status: "",
    selection: [] as string[],
    tasks: new Map<string, GenerationTask>(),
  } as {
    doc?: Doc;
    error: string;
    status: string;
    selection: string[];
    tasks: Map<string, GenerationTask>;
  };
  function refresh(update: Partial<typeof state> = {}) {
    state = { ...state, ...update, doc };
    emit("change", undefined);
  }
  function report(e: unknown) {
    if (disposed) return;
    const code = e instanceof TakeFlowError ? e.code : "HOST_ERROR";
    refresh({ error: code });
    emit("error", code);
    adapters.notifications?.error(code);
  }
  function current() {
    check(doc && !disposed, "NOT_READY");
    return doc;
  }
  function can(action: "generate" | "edit" | "delete" = "edit") {
    return (
      !config.features?.readOnly && (adapters.permissions?.can(action) ?? true)
    );
  }
  function writable() {
    check(can(), "READ_ONLY");
  }
  function store() {
    check(adapters.projects, "PROJECTS_UNAVAILABLE");
    return adapters.projects;
  }
  function save() {
    const session = epoch;
    clearTimeout(timer);
    const pending = serial.then(async () => {
      check(session === epoch && !disposed, "SESSION_CLOSED");
      const snapshot = current();
      if (base === snapshot) return;
      writable();
      validateProject(snapshot);
      const p = store();
      const revision =
        p.patchProject && base
          ? await p.patchProject(
              snapshot.id,
              snapshot.revision,
              Object.fromEntries(
                Object.entries(snapshot).filter(
                  ([k, v]) => v !== base![k as keyof Doc],
                ),
              ),
            )
          : await p.saveProject(snapshot);
      check(
        Number.isSafeInteger(revision) && revision > snapshot.revision,
        "BAD_REVISION",
      );
      if (session !== epoch || disposed) return;
      base = { ...snapshot, revision };
      doc = doc === snapshot ? base : { ...current(), revision };
      refresh({ status: doc === base ? "已保存" : "待保存", error: "" });
      emit("project:saved", revision);
    });
    serial = pending.catch((e) => {
      if (session === epoch && !disposed) {
        refresh({ status: "保存失败" });
        report(e);
      }
    });
    return pending;
  }
  function updateProject(
    patch: Partial<
      Pick<
        Doc,
        | "name"
        | "nodes"
        | "edges"
        | "viewport"
        | "metadata"
        | "extensions"
        | "assets"
        | "jobs"
      >
    >,
    history = true,
  ) {
    writable();
    const d = current();
    if (
      patch.nodes &&
      d.jobs.some((j) => !patch.nodes!.some((n) => n.id === j.nodeId))
    )
      throw new TakeFlowError("TASK_ACTIVE");
    if (history) {
      undo.push(d);
      if (undo.length > 80) undo.shift();
      redo.length = 0;
    }
    doc = { ...d, ...patch };
    refresh({ status: "待保存" });
    clearTimeout(timer);
    timer = setTimeout(() => void save().catch(() => {}), 350);
  }
  function dispatch(command: Command, history = true) {
    const d = current();
    const { nodes, edges } = applyCanvasCommand(d, {
      ...command,
      commandId: crypto.randomUUID(),
      projectId: d.id,
      cause: "user",
    });
    updateProject({ nodes, edges }, history);
    if (command.type === "patch_node") emit("node:updated", command.nodeId);
    else if (command.type === "create_node")
      emit("node:created", command.node.id);
    else if (command.type === "delete_elements")
      command.nodeIds.forEach((id) => emit("node:deleted", id));
  }
  function add(
    data: Data = {},
    type = "textNode",
    position = {
      x: 90 + (current().nodes.length % 4) * 310,
      y: 90 + Math.floor(current().nodes.length / 4) * 320,
    },
  ) {
    const id = crypto.randomUUID();
    dispatch({ type: "create_node", node: { id, type, data, position } });
    return id;
  }
  function update(id: string, data: Data, history = true) {
    check(
      current().nodes.some((n) => n.id === id),
      "MISSING_NODE",
    );
    dispatch({ type: "patch_node", nodeId: id, patch: { data } }, history);
  }
  function remove(id: string) {
    check(!current().jobs.some((j) => j.nodeId === id), "TASK_ACTIVE");
    dispatch({
      type: "delete_elements",
      nodeIds: [id],
      childPatches: current()
        .nodes.filter((n) => n.parentId === id)
        .map((n) => {
          const parent = current().nodes.find((p) => p.id === id)!;
          return {
            nodeId: n.id,
            parentId: null,
            position: {
              x: parent.position.x + n.position.x,
              y: parent.position.y + n.position.y,
            },
          };
        }),
      edgeIds: current()
        .edges.filter((e) => e.source === id || e.target === id)
        .map((e) => e.id),
    });
  }
  function travel(from: Doc[], to: Doc[]) {
    writable();
    check(!current().jobs.length, "TASK_ACTIVE");
    const d = from.pop();
    if (d) {
      to.push(current());
      updateProject({ nodes: d.nodes, edges: d.edges }, false);
    }
  }
  function reference(asset: Asset) {
    if (!current().assets.some((a) => a.id === asset.id)) {
      updateProject({ assets: [...current().assets, asset] }, false);
      emit("asset:created", asset.id);
    }
  }
  function insert(asset: Asset) {
    reference(asset);
    return add({ assetId: asset.id, name: asset.name }, "uploadNode");
  }
  function stop() {
    epoch++;
    clearTimeout(timer);
    active.forEach((c) => c.abort());
    active.clear();
  }
  async function open(id: string) {
    while (doc && base !== doc) await save();
    stop();
    const session = epoch;
    doc = base = undefined;
    undo.length = redo.length = 0;
    refresh({ selection: [], tasks: new Map(), error: "", status: "加载中" });
    const loaded = migrateProject(await store().loadProject(id));
    if (disposed || session !== epoch) return;
    check(loaded.id === id);
    base = doc = loaded;
    refresh({ status: "已保存" });
    emit("project:opened", id);
    if (can())
      for (const j of loaded.jobs)
        void follow(j).catch((e) => {
          if (session === epoch) report(e);
        });
  }
  async function create(d = createProject()) {
    writable();
    validateProject(d);
    check(d.revision === 0);
    await store().saveProject(d);
    return d.id;
  }
  async function duplicate(id: string) {
    return create(importProject(exportProject(await store().loadProject(id))));
  }
  function pending(ref: TaskRef) {
    return doc?.jobs.some((j) => j.idempotencyKey === ref.idempotencyKey);
  }
  async function follow(
    ref: TaskRef,
    request?: GenerationRequest,
    stream = false,
  ) {
    const adapter = adapters.generation,
      tasks = adapters.tasks ?? adapter;
    check(tasks, "TASKS_UNAVAILABLE");
    const id = ref.nodeId;
    if (active.has(id)) return;
    const control = new AbortController(),
      signal = control.signal;
    active.set(id, control);
    const timeout = setTimeout(
      () => control.abort(),
      config.timeoutMs ?? 600000,
    );
    let unsub: Unsubscribe | undefined;
    let event: GenerationTask | undefined;
    let last: GenerationTask | undefined;
    function progress(task: GenerationTask) {
      if (last === task) return;
      last = task;
      state.tasks = new Map(state.tasks).set(id, task);
      refresh();
      emit("generation:progress", id);
    }
    try {
      let task: GenerationTask | undefined;
      if (request) {
        check(adapter, "GENERATION_UNAVAILABLE");
        try {
          await save();
        } catch (e) {
          if (!signal.aborted && pending(ref))
            updateProject(
              {
                jobs: current().jobs.filter(
                  (j) => j.idempotencyKey !== ref.idempotencyKey,
                ),
              },
              false,
            );
          throw e;
        }
        signal.throwIfAborted();
        emit("generation:started", id);
        if (stream && adapter.stream) {
          for await (const next of adapter.stream(request, signal)) {
            signal.throwIfAborted();
            task = next;
            progress(task);
          }
        } else task = await adapter.submit(request, signal);
        signal.throwIfAborted();
        if (task) {
          ref = { ...ref, taskId: task.id };
          updateProject(
            { jobs: current().jobs.map((j) => (j.nodeId === id ? ref : j)) },
            false,
          );
          await save();
        }
      }
      signal.throwIfAborted();
      if (!task || task.status === "queued" || task.status === "running")
        unsub = tasks.subscribe?.(ref, (t) => {
          event = t;
        });
      let delay = 500;
      while (pending(ref)) {
        signal.throwIfAborted();
        if (!task) {
          try {
            if (event) {
              task = event;
              event = undefined;
            } else task = await tasks.getTask(ref, signal);
            delay = 500;
          } catch {
            delay = Math.min(delay * 2, 8000);
          }
        }
        signal.throwIfAborted();
        if (task) {
          check(!ref.taskId || task.id === ref.taskId, "TASK_MISMATCH");
          progress(task);
          if (["succeeded", "failed", "cancelled"].includes(task.status)) {
            if (task.asset && task.status === "succeeded") {
              await adapters.assets?.save?.(task.asset);
              signal.throwIfAborted();
              reference(task.asset);
            }
            update(
              id,
              {
                status: task.status,
                ...(task.text != null ? { result: task.text } : {}),
                ...(task.asset ? { assetId: task.asset.id } : {}),
              },
              false,
            );
            updateProject(
              { jobs: current().jobs.filter((j) => j.nodeId !== id) },
              false,
            );
            await save();
            signal.throwIfAborted();
            emit(
              task.status === "succeeded"
                ? "generation:completed"
                : "generation:failed",
              id,
            );
            return;
          }
        }
        task = undefined;
        await new Promise<void>((resolve) => {
          const t = setTimeout(done, delay);
          function done() {
            clearTimeout(t);
            signal.removeEventListener("abort", done);
            resolve();
          }
          signal.addEventListener("abort", done, { once: true });
        });
      }
    } catch (error) {
      if (signal.aborted) {
        if (active.get(id) === control) throw new TakeFlowError("TIMEOUT");
        return;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      unsub?.();
      if (active.get(id) === control) {
        active.delete(id);

        refresh();
      }
    }
  }
  async function generate(id: string, model: ModelDescriptor) {
    writable();
    check(
      can("generate") && adapters.generation && model.enabled !== false,
      "GENERATION_UNAVAILABLE",
    );
    const d = current(),
      node = d.nodes.find((n) => n.id === id);
    check(node, "MISSING_NODE");
    check(
      !d.jobs.some((j) => j.nodeId === id) && !active.has(id),
      "TASK_ACTIVE",
    );
    const parents = d.edges
      .filter((e) => e.target === id)
      .map((e) => d.nodes.find((n) => n.id === e.source)?.data);
    const references = [
      ...new Set(
        [...parents, node.data].flatMap((p) =>
          [
            p?.assetId,
            ...(Array.isArray(p?.images) ? p.images : []),
            p?.voiceId,
          ].filter((id): id is string => typeof id === "string"),
        ),
      ),
    ];
    check(
      references.length <= (model.capabilities.maxReferences ?? Infinity),
      "REFERENCE_LIMIT",
    );
    const ref = {
      nodeId: id,
      providerId: model.providerId,
      idempotencyKey: crypto.randomUUID(),
    };
    const request = {
      ...ref,
      projectId: d.id,
      modelId: model.id,
      kind: model.kind,
      prompt: [...parents.map((p) => p?.result ?? p?.prompt), node.data.prompt]
        .filter(Boolean)
        .join("\n"),
      parameters: parametersFor(model, node.data.parameters as Data),
      references,
    };
    if (adapters.billing && !(await adapters.billing.confirm(request))) return;
    check(d === doc, "STALE_REQUEST");
    updateProject({ jobs: [...d.jobs, ref] }, false);
    await follow(ref, request, model.capabilities.stream);
  }
  let fit = () => {};
  return {
    adapters,
    can,
    on,
    report,
    subscribe: (fn: () => void) => on("change", fn),
    snapshot: () => state,
    dispatch,
    projects: {
      create,
      open,
      save,
      update: updateProject,
      list: () => store().listProjects(),
      duplicate,
      delete: (id: string, revision: number) => {
        writable();
        check(can("delete"), "FORBIDDEN");
        return store().deleteProject(id, revision);
      },
    },
    nodes: { add, update, remove },
    selection: {
      get: () => state.selection.slice(),
      set: (ids: string[]) => {
        refresh({ selection: ids });
        emit("selection:changed", ids);
      },
    },
    viewport: { fitView: () => fit(), bind: (fn: () => void) => (fit = fn) },
    history: { undo: () => travel(undo, redo), redo: () => travel(redo, undo) },
    assets: { insert },
    generation: {
      generate,
      get: (id: string) => state.tasks.get(id),
      resume: (ref: TaskRef) => {
        writable();
        check(pending(ref));
        return follow(ref);
      },
      cancel: async (ref: TaskRef) => {
        writable();
        const t = adapters.tasks ?? adapters.generation;
        check(t?.cancel, "CANCEL_UNAVAILABLE");
        await t.cancel(ref);
      },
    },
    export: () => exportProject(current()),
    import: (json: string) => create(importProject(json)),
    async close() {
      while (doc && doc !== base) await save();
      stop();
    },
    destroy() {
      disposed = true;
      stop();
      listeners.clear();
      doc = base = undefined;
      undo.length = redo.length = 0;
      fit = () => {};
      refresh({ tasks: new Map(), selection: [] });
    },
  };
}
export type TakeFlowInstance = ReturnType<typeof createTakeFlow>;
