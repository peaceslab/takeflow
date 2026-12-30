import type {
  TakeFlowDocument as Doc,
  Data,
  ModelDescriptor,
} from "./contracts.js";
export class TakeFlowError extends Error {
  constructor(public code: string) {
    super(code);
  }
}
export function check(ok: unknown, code = "INVALID_DOCUMENT"): asserts ok {
  if (!ok) throw new TakeFlowError(code);
}
export function validId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[\w:-]{1,160}$/.test(id) &&
    !Object.hasOwn(Object.prototype, id)
  );
}
export function createProject(name = "未命名画布"): Doc {
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    name,
    revision: 0,
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    assets: [],
    metadata: {},
    jobs: [],
  };
}
function inspect(value: unknown, depth = 0) {
  check(depth < 64 && !["function", "symbol", "bigint"].includes(typeof value));
  if (value && typeof value === "object") {
    check(
      Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype,
    );
    for (const [k, v] of Object.entries(value)) {
      check(
        !/^(?:__proto__|constructor|prototype|api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|password|secret|cookie|headers)$/i.test(
          k,
        ),
        "UNSAFE_FIELD",
      );
      inspect(v, depth + 1);
    }
  }
  if (typeof value === "string")
    check(
      !/^(?:Bearer\s|javascript:)|[?&](?:key|api_key|token|access_token|signature|x-amz-signature)=/i.test(
        value,
      ),
      "UNSAFE_VALUE",
    );
}
export function validateProject(value: unknown): asserts value is Doc {
  const d = value as Doc;
  check(
    d?.schemaVersion === 1 &&
      validId(d.id) &&
      typeof d.name === "string" &&
      Number.isSafeInteger(d.revision) &&
      d.revision >= 0,
  );
  check(
    [d.nodes, d.edges, d.assets, d.jobs].every(Array.isArray) &&
      d.metadata &&
      d.viewport &&
      [d.viewport.x, d.viewport.y, d.viewport.zoom].every(Number.isFinite) &&
      d.viewport.zoom > 0,
  );
  inspect(d);
  const ids = new Set<string>(),
    edges = new Set<string>();
  for (const n of d.nodes) {
    check(
      validId(n.id) &&
        !ids.has(n.id) &&
        validId(n.type) &&
        n.data &&
        typeof n.data === "object" &&
        Number.isFinite(n.position?.x) &&
        Number.isFinite(n.position.y),
    );
    check(!Array.isArray(n.data));
    ids.add(n.id);
  }
  const parents = new Map(d.nodes.map((n) => [n.id, n.parentId]));
  const seen = new Set<string>();
  for (const n of d.nodes) {
    let p: string | undefined = n.id;
    const chain = new Set<string>();
    while (p && !seen.has(p)) {
      check(ids.has(p) && !chain.has(p));
      chain.add(p);
      p = parents.get(p);
    }
    chain.forEach((id) => seen.add(id));
  }
  for (const e of d.edges) {
    check(
      (e.sourceHandle == null || typeof e.sourceHandle === "string") &&
        (e.targetHandle == null || typeof e.targetHandle === "string") &&
        validId(e.id) &&
        !edges.has(e.id) &&
        ids.has(e.source) &&
        ids.has(e.target),
    );
    edges.add(e.id);
  }
  for (const a of d.assets)
    check(
      validId(a.id) && typeof a.name === "string" && typeof a.kind === "string",
    );
  check(new Set(d.jobs.map((j) => j.nodeId)).size === d.jobs.length);
  for (const j of d.jobs)
    check(
      ids.has(j.nodeId) &&
        validId(j.idempotencyKey) &&
        typeof j.providerId === "string" &&
        (!j.taskId || typeof j.taskId === "string"),
    );
}
export function migrateProject(input: unknown): Doc {
  const d = structuredClone(input) as Doc;
  if ((d as Data)?.schemaVersion === 0) {
    Object.assign(d, {
      schemaVersion: 1,
      jobs: [],
      revision: d.revision ?? 0,
      assets: d.assets ?? [],
      metadata: d.metadata ?? {},
    });
  }
  validateProject(d);
  return d;
}
export function exportProject(d: Doc) {
  validateProject(d);
  return JSON.stringify(d);
}
export function importProject(json: string) {
  check(json.length <= 32 * 1024 * 1024);
  const d = migrateProject(JSON.parse(json));
  return { ...d, id: crypto.randomUUID(), revision: 0, jobs: [] };
}
export function parametersFor(model: ModelDescriptor, values: Data = {}) {
  const params: Data = {};
  const merged = { ...model.defaults, ...values };
  for (const [key, p] of Object.entries(model.parameters?.properties ?? {}))
    merged[key] ??=
      p.default ?? p.enum?.[0] ?? (p.type === "boolean" ? false : undefined);
  for (const [key, p] of Object.entries(model.parameters?.properties ?? {})) {
    if (!Object.entries(p.dependsOn ?? {}).every(([k, v]) => merged[k] === v))
      continue;
    const v = merged[key];
    if (v === undefined) {
      check(!model.parameters?.required?.includes(key), "MISSING_PARAMETER");
      continue;
    }
    check(
      (p.type === "integer" ? Number.isInteger(v) : typeof v === p.type) &&
        (!p.enum || p.enum.some((x) => x === v)) &&
        (typeof v !== "number" ||
          (Number.isFinite(v) &&
            v >= (p.minimum ?? -Infinity) &&
            v <= (p.maximum ?? Infinity))),
      "INVALID_PARAMETER",
    );
    params[key] = v;
  }
  return params;
}

/** Converts a Studio getProject snapshot without modifying the source or copying blobs. */
export function fromStudioSnapshot(input: {
  project: Data;
  nodes: Data[];
  edges: Data[];
  assets?: Doc["assets"];
  workflowSnippets?: unknown[];
}): Doc {
  const { project, nodes, edges } = structuredClone(input);
  check(
    validId(project.id) &&
      typeof project.name === "string" &&
      Array.isArray(nodes) &&
      Array.isArray(edges),
  );
  for (const row of [...nodes, ...edges]) check(validId(row.id));
  const doc = createProject(String(project.name));
  doc.id = String(project.id);
  doc.metadata = project;
  doc.viewport = (project.viewport as Doc["viewport"]) ?? doc.viewport;
  doc.nodes = nodes.map((row) => ({
    id: String(row.id),
    type: String(row.type),
    position: { x: Number(row.position_x), y: Number(row.position_y) },
    ...(row.parent_id ? { parentId: String(row.parent_id) } : {}),
    ...(typeof row.width === "number" ? { width: row.width } : {}),
    ...(typeof row.height === "number" ? { height: row.height } : {}),
    data: { ...(row.metadata as Data), ...row },
  }));
  doc.edges = edges.map((row) => ({
    id: String(row.id),
    source: String(row.source_node_id),
    target: String(row.target_node_id),
    animated: !!row.animated,
    data: row,
  }));
  doc.assets = structuredClone(input.assets ?? []);
  doc.extensions = {
    workflowSnippets: structuredClone(input.workflowSnippets ?? []),
  };
  validateProject(doc);
  return doc;
}
