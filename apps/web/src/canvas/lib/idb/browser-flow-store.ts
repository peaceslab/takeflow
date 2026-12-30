import { readPrivateObject } from "../api/storage-backend";
import { readWorkspaceTables } from "@/lib/db";
const DB_NAME = "takeflow-canvas";
const DB_VERSION = 1;
const LOCAL_USER_ID = "00000000-0000-4000-8000-000000000001";
/** 资产行 `origin`：模型生成的结果，生成历史只列这一类。 */
export const GENERATED_ORIGIN = "generated";

const SUBJECT_CATEGORIES = new Set(["character", "scene", "prop", "style", "product", "video", "audio", "other"]);
const SUBJECT_NAME_MAX = 20;
const SUBJECT_IMAGE_MAX = 4;

export type SubjectWrite = {
  name: string;
  category: string;
  images: Array<{ id?: string; url: string; fileName: string }>;
  audio?: { url: string; fileName: string } | null;
  video?: { url: string; fileName: string } | null;
  description?: string;
};

const NODE_TYPES = new Set([
  "textNode",
  "imageNode",
  "videoNode",
  "uploadNode",
  "processedImageNode",
  "processedVideoNode",
  "processedAudioNode",
  "audioNode",
  "groupNode",
  "panoramaNode",
  "directorNode",
  "reversePromptNode",
  "clipTimelineNode",
]);

const DATA_STRIP = [
  "name",
  "provider",
  "prompt",
  "result",
  "status",
  "task_id",
  "error",
  "parentId",
  "directorSceneCloneSource",
  "directorSceneCloneSceneState",
  "directorSnapshotClones",
  "directorSceneCloneSourceId",
];

export class IdbNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdbNotFoundError";
  }
}

export class IdbCommandError extends Error {
  constructor(
    readonly flowCode: "FLOW_COMMAND_INVALID" | "FLOW_NODE_NOT_FOUND" | "FLOW_COMMAND_FAILED",
    message?: string,
  ) {
    super(message || flowCode);
    this.name = "IdbCommandError";
  }
}

type Row = Record<string, unknown>;

export type FlowSnapshot = {
  projects: Row[];
  folders: Row[];
  nodes: Row[];
  edges: Row[];
  assets: Row[];
  files: Row[];
  subjects: Row[];
};

const EMPTY: FlowSnapshot = {
  projects: [],
  folders: [],
  nodes: [],
  edges: [],
  assets: [],
  files: [],
  subjects: [],
};

const STORES = ["snapshot", "blobs", "meta", "generation-tasks", "workflow-snippets"];

// 库已在当前版本但缺表时，升一个版本让 onupgradeneeded 补建。
function openDbAt(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = version ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (STORES.every((name) => db.objectStoreNames.contains(name))) {
        resolve(db);
        return;
      }
      const next = Math.max(db.version + 1, DB_VERSION);
      db.close();
      openDbAt(next).then(resolve, reject);
    };
    request.onerror = () => reject(request.error ?? new Error("无法打开 IndexedDB"));
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = openDbAt().then(
    (db) => {
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      return db;
    },
    (error) => {
      dbPromise = null;
      throw error;
    },
  );
  return dbPromise;
}

/** 图片、视频、音频的未完成任务。刷新页面后靠它继续查结果。 */
export async function loadGenerationTaskRecords(): Promise<unknown[]> {
  const db = await openDb();
  return requestOf(db.transaction("generation-tasks").objectStore("generation-tasks").getAll());
}

export async function saveGenerationTaskRecord(id: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("generation-tasks", "readwrite");
  tx.objectStore("generation-tasks").put(value, id);
  await txDone(tx);
}

export async function deleteGenerationTaskRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("generation-tasks", "readwrite");
  tx.objectStore("generation-tasks").delete(id);
  await txDone(tx);
}

export function requestOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 读写失败"));
  });
}

export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB 事务失败"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB 事务已中断"));
  });
}

// IndexedDB serializes overlapping readwrite transactions across tabs. Keep the
// callback synchronous so the read, mutation and put share one transaction.
async function withSnapshot<T>(mode: IDBTransactionMode, apply: (snapshot: FlowSnapshot) => T): Promise<T> {
  const db = await openDb();
  const tx = db.transaction("snapshot", mode);
  const done = txDone(tx);
  const store = tx.objectStore("snapshot");
  try {
    const raw: Partial<FlowSnapshot> | undefined = await requestOf(store.get("main"));
    const snapshot: FlowSnapshot = { ...structuredClone(EMPTY), ...raw };
    const result = apply(snapshot);
    if (mode === "readwrite") store.put(snapshot, "main");
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* already finished */ }
    await done.catch(() => undefined);
    throw error;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function asObject(value: unknown): Row | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Row;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseJson(raw: unknown): Row {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Row;
  if (typeof raw !== "string" || !raw) return {};
  try {
    return asObject(JSON.parse(raw) as unknown) ?? {};
  } catch {
    return {};
  }
}

function stripData(data: Row): Row {
  const next = { ...data };
  for (const key of DATA_STRIP) delete next[key];
  return next;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function pushUnique(list: string[], id: string): void {
  if (id && !list.includes(id)) list.push(id);
}

function cell(value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

function collectAssetIds(result: string | null | undefined): string[] {
  if (!result?.trim()) return [];
  const trimmed = result.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return [];
  const ids: string[] = [];
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  try {
    const walk = (value: unknown) => {
      if (Array.isArray(value)) {
        value.forEach((item) => walk(item));
        return;
      }
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value as Row)) {
        if (
          (key === "assetId" || key === "asset_id" || key === "assetsId") &&
          typeof child === "string" &&
          uuid.test(child)
        ) {
          ids.push(child.toLowerCase());
        }
        walk(child);
      }
    };
    walk(JSON.parse(trimmed) as unknown);
  } catch {
    return [];
  }
  return ids;
}

function mapProject(row: Row) {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    owner_type: String(row.owner_type),
    owner_id: String(row.owner_id),
    name: String(row.name),
    description: row.description == null ? undefined : String(row.description),
    cover_url: row.cover_url == null ? undefined : String(row.cover_url),
    viewport: row.viewport ? (parseJson(row.viewport) as { x: number; y: number; zoom: number }) : undefined,
    folder_id: row.folder_id == null ? null : String(row.folder_id),
    is_hidden: Boolean(row.is_hidden),
    is_admin_hidden: Boolean(row.is_admin_hidden),
    is_team_public: false,
    team_public_permission: null,
    permission: "edit" as const,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapFolder(snapshot: FlowSnapshot, row: Row) {
  const count = snapshot.projects.filter((item) => item.folder_id === row.id).length;
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    owner_type: String(row.owner_type),
    owner_id: String(row.owner_id),
    parent_id: row.parent_id == null ? null : String(row.parent_id),
    name: String(row.name),
    is_hidden: Boolean(row.is_hidden),
    is_admin_hidden: Boolean(row.is_admin_hidden),
    project_count: count,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapNode(row: Row) {
  return {
    id: String(row.id),
    project_id: String(row.project_id),
    parent_id: row.parent_id == null ? null : String(row.parent_id),
    name: row.name == null ? undefined : String(row.name),
    type: String(row.type),
    position_x: Number(row.position_x),
    position_y: Number(row.position_y),
    width: row.width == null ? undefined : Number(row.width),
    height: row.height == null ? undefined : Number(row.height),
    provider: row.provider == null ? undefined : String(row.provider),
    prompt: row.prompt == null ? undefined : String(row.prompt),
    result: row.result == null ? undefined : String(row.result),
    status: String(row.status || "idle"),
    task_id: row.task_id == null ? undefined : String(row.task_id),
    metadata: parseJson(row.metadata),
    error: row.error == null ? undefined : String(row.error),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapEdge(row: Row) {
  return {
    id: String(row.id),
    project_id: String(row.project_id),
    source_node_id: String(row.source_node_id),
    target_node_id: String(row.target_node_id),
    animated: Boolean(row.animated),
    config: parseJson(row.config),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapAsset(row: Row) {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    created_by: row.created_by == null ? undefined : String(row.created_by),
    owner_type: "user",
    owner_id: row.owner_id == null ? undefined : String(row.owner_id),
    task_id: row.task_id == null ? undefined : String(row.task_id),
    file_name: String(row.file_name),
    oss_url: String(row.oss_url),
    file_size: Number(row.file_size ?? 0),
    width: row.width == null ? undefined : Number(row.width),
    height: row.height == null ? undefined : Number(row.height),
    duration: row.duration == null ? undefined : Number(row.duration),
    file_type: row.file_type == null ? undefined : String(row.file_type),
    title: row.title == null ? undefined : String(row.title),
    scope: row.scope == null ? undefined : String(row.scope),
    project_id: row.project_id == null ? undefined : String(row.project_id),
    source_node_type: row.source_node_type == null ? undefined : String(row.source_node_type),
    prompt: row.prompt == null ? undefined : String(row.prompt),
    provider: row.provider == null ? undefined : String(row.provider),
    generation_mode: row.generation_mode == null ? undefined : String(row.generation_mode),
    aspect_ratio: row.aspect_ratio == null ? undefined : String(row.aspect_ratio),
    resolution: row.resolution == null ? undefined : String(row.resolution),
    draft_stage: row.draft_stage == null ? null : String(row.draft_stage),
    origin: row.origin == null ? undefined : String(row.origin),
    node_id: row.node_id == null ? undefined : String(row.node_id),
    model_name: row.model_name == null ? undefined : String(row.model_name),
    generation_params: row.generation_params == null ? undefined : parseJson(row.generation_params),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function requireProject(snapshot: FlowSnapshot, id: string): Row {
  const row = snapshot.projects.find((item) => item.id === id);
  if (!row) throw new IdbNotFoundError("项目不存在");
  return row;
}

function requireFolder(snapshot: FlowSnapshot, id: string): Row {
  const row = snapshot.folders.find((item) => item.id === id);
  if (!row) throw new IdbNotFoundError("文件夹不存在");
  return row;
}

function requireAsset(snapshot: FlowSnapshot, id: string): Row {
  const row = snapshot.assets.find((item) => item.id === id);
  if (!row) throw new IdbNotFoundError("素材不存在");
  return row;
}

function requireSubject(snapshot: FlowSnapshot, id: string): Row {
  const row = (snapshot.subjects ?? []).find((item) => item.id === id);
  if (!row) throw new IdbNotFoundError("主体不存在");
  return row;
}

function mapSubjectImage(value: unknown) {
  const row = asObject(value);
  if (!row) return null;
  const url = text(row.url);
  if (!url) return null;
  return {
    id: text(row.id) || crypto.randomUUID(),
    url,
    fileName: text(row.fileName) || text(row.file_name) || "image",
  };
}

function mapSubject(row: Row) {
  const images = Array.isArray(row.images)
    ? row.images.map(mapSubjectImage).filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];
  const audioRow = asObject(row.audio);
  const audioUrl = audioRow ? text(audioRow.url) : "";
  const videoRow = asObject(row.video);
  const videoUrl = videoRow ? text(videoRow.url) : "";
  return {
    id: text(row.id),
    name: text(row.name),
    category: SUBJECT_CATEGORIES.has(text(row.category)) ? text(row.category) : "other",
    images,
    audio: audioUrl
      ? { url: audioUrl, fileName: text(audioRow?.fileName) || text(audioRow?.file_name) || "audio" }
      : null,
    video: videoUrl
      ? { url: videoUrl, fileName: text(videoRow?.fileName) || text(videoRow?.file_name) || "video" }
      : null,
    description: text(row.description),
    created_at: text(row.created_at),
    updated_at: text(row.updated_at),
  };
}

function normalizeSubject(input: SubjectWrite) {
  const name = input.name.trim();
  if (!name) throw new IdbCommandError("FLOW_COMMAND_INVALID", "请输入主体名称");
  if (name.length > SUBJECT_NAME_MAX) {
    throw new IdbCommandError("FLOW_COMMAND_INVALID", `名称最多 ${SUBJECT_NAME_MAX} 个字`);
  }
  if (!SUBJECT_CATEGORIES.has(input.category)) {
    throw new IdbCommandError("FLOW_COMMAND_INVALID", "请选择主体类型");
  }
  const images = input.images.map(mapSubjectImage).filter((item): item is NonNullable<typeof item> => Boolean(item));
  if (images.length > SUBJECT_IMAGE_MAX) {
    throw new IdbCommandError("FLOW_COMMAND_INVALID", `主体图最多 ${SUBJECT_IMAGE_MAX} 张`);
  }
  const audioUrl = input.audio?.url?.trim() ?? "";
  const videoUrl = input.video?.url?.trim() ?? "";
  if (input.category === "video") {
    if (!videoUrl) throw new IdbCommandError("FLOW_COMMAND_INVALID", "请添加主体视频");
  } else if (input.category === "audio") {
    if (!audioUrl) throw new IdbCommandError("FLOW_COMMAND_INVALID", "请添加主体音频");
  } else if (images.length === 0) {
    throw new IdbCommandError("FLOW_COMMAND_INVALID", "请至少添加一张主体图");
  }
  return {
    name,
    category: input.category,
    images,
    audio: audioUrl ? { url: audioUrl, fileName: input.audio?.fileName?.trim() || "audio" } : null,
    video: videoUrl ? { url: videoUrl, fileName: input.video?.fileName?.trim() || "video" } : null,
    description: (input.description ?? "").trim(),
  };
}

function fileSizesForNodes(snapshot: FlowSnapshot, nodes: ReturnType<typeof mapNode>[]) {
  const ids = new Set<string>();
  for (const node of nodes) {
    for (const id of collectAssetIds(node.result)) ids.add(id);
  }
  const out: Record<string, number> = {};
  for (const id of ids) {
    const row = snapshot.assets.find((item) => String(item.id).toLowerCase() === id);
    if (row && row.file_size != null) out[id] = Number(row.file_size);
  }
  return out;
}

export const browserFlowStore = {
  async getLibrary(params: {
    page: number;
    limit: number;
    folderId?: string;
    entryKind: "all" | "folder" | "project";
    search?: string;
    sortBy: "name" | "created_at" | "updated_at";
    sortDir: "asc" | "desc";
  }) {
    return withSnapshot("readonly", (snapshot) => {
      const folderScope = params.folderId?.trim() || "root";
      const q = params.search?.trim().toLowerCase() || "";
      const parentId = !folderScope || folderScope === "root" || folderScope === "all" ? null : folderScope;
      if (parentId) requireFolder(snapshot, parentId);
      const folders =
        params.entryKind === "project"
          ? []
          : snapshot.folders
              .filter((row) => (parentId ? row.parent_id === parentId : row.parent_id == null))
              .map((row) => mapFolder(snapshot, row));
      const projects =
        params.entryKind === "folder" || folderScope === "all"
          ? folderScope === "all"
            ? snapshot.projects.map((row) => mapProject(row))
            : []
          : snapshot.projects
              .filter((row) => (parentId ? row.folder_id === parentId : row.folder_id == null))
              .map((row) => mapProject(row));
      let rows = [
        ...folders.map((item) => ({ kind: "folder" as const, item })),
        ...projects.map((item) => ({ kind: "project" as const, item })),
      ];
      if (q) rows = rows.filter((row) => row.item.name.toLowerCase().includes(q));
      const dir = params.sortDir === "asc" ? 1 : -1;
      rows.sort((a, b) => String(a.item[params.sortBy] ?? "").localeCompare(String(b.item[params.sortBy] ?? "")) * dir);
      const total = rows.length;
      const start = (params.page - 1) * params.limit;
      const data = rows.slice(start, start + params.limit);
      return { data, total, page: params.page, limit: params.limit, hasMore: start + data.length < total };
    });
  },

  async listFolders(parentId?: string) {
    return withSnapshot("readonly", (snapshot) => {
      const parent = parentId?.trim();
      return snapshot.folders
        .filter((row) => (!parent || parent === "root" ? row.parent_id == null : row.parent_id === parent))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)))
        .map((row) => mapFolder(snapshot, row));
    });
  },

  async createFolder(name: string, parentId?: string | null) {
    return withSnapshot("readwrite", (snapshot) => {
      const parent = parentId?.trim();
      if (parent && parent !== "root") requireFolder(snapshot, parent);
      const ts = nowIso();
      snapshot.folders.push({
        id: crypto.randomUUID(),
        user_id: LOCAL_USER_ID,
        owner_type: "user",
        owner_id: LOCAL_USER_ID,
        parent_id: parent && parent !== "root" ? parent : null,
        name,
        is_hidden: 0,
        is_admin_hidden: 0,
        created_at: ts,
        updated_at: ts,
      });
      return mapFolder(snapshot, snapshot.folders[snapshot.folders.length - 1]);
    });
  },

  async getFolder(folderId: string) {
    return withSnapshot("readonly", (snapshot) => mapFolder(snapshot, requireFolder(snapshot, folderId)));
  },

  async updateFolder(folderId: string, name?: string) {
    return withSnapshot("readwrite", (snapshot) => {
      const row = requireFolder(snapshot, folderId);
      if (name !== undefined) {
        row.name = name;
        row.updated_at = nowIso();
      }
      return mapFolder(snapshot, row);
    });
  },

  async deleteFolder(folderId: string) {
    return withSnapshot("readwrite", (snapshot) => {
      requireFolder(snapshot, folderId);
      const ts = nowIso();
      for (const project of snapshot.projects) {
        if (project.folder_id === folderId) {
          project.folder_id = null;
          project.updated_at = ts;
        }
      }
      for (const folder of snapshot.folders) {
        if (folder.parent_id === folderId) {
          folder.parent_id = null;
          folder.updated_at = ts;
        }
      }
      snapshot.folders = snapshot.folders.filter((folder) => folder.id !== folderId);
    });
  },

  async getUserProjects(page: number, limit: number, folderId?: string) {
    return withSnapshot("readonly", (snapshot) => {
      const folder = folderId?.trim();
      const all = snapshot.projects
        .filter((row) => {
          if (folder === "root") return row.folder_id == null;
          if (folder) return row.folder_id === folder;
          return true;
        })
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        .map((row) => mapProject(row));
      const start = (page - 1) * limit;
      const data = all.slice(start, start + limit);
      return { data, total: all.length, page, limit, hasMore: start + data.length < all.length };
    });
  },

  async createProject(input: { example?: { nodes: Row[]; edges: Row[]; viewport: { x: number; y: number; zoom: number } }; name: string; description?: string; folder_id?: string }) {
    return withSnapshot("readwrite", (snapshot) => {
      const folderId = input.folder_id?.trim();
      const folder = folderId && folderId !== "root" ? requireFolder(snapshot, folderId) : null;
      const ts = nowIso();
      const row: Row = {
        id: crypto.randomUUID(),
        user_id: LOCAL_USER_ID,
        owner_type: "user",
        owner_id: LOCAL_USER_ID,
        name: input.name,
        description: input.description ?? null,
        cover_url: null,
        viewport: null,
        folder_id: folder?.id ?? null,
        is_hidden: 0,
        is_admin_hidden: 0,
        created_at: ts,
        updated_at: ts,
      };
      snapshot.projects.push(row);
      if (input.example) {
        row.viewport = JSON.stringify(input.example.viewport);
        for (const node of input.example.nodes) upsertNode(snapshot, row.id as string, node, []);
        for (const edge of input.example.edges) upsertEdge(snapshot, row.id as string, edge, []);
      }
      return mapProject(row);
    });
  },

  async getProject(projectId: string) {
    return withSnapshot("readonly", (snapshot) => {
      const project = mapProject(requireProject(snapshot, projectId));
      const nodes = snapshot.nodes
        .filter((row) => row.project_id === projectId)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .map((row) => mapNode(row));
      const edges = snapshot.edges
        .filter((row) => row.project_id === projectId)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .map((row) => mapEdge(row));
      const assetFileSizes = fileSizesForNodes(snapshot, nodes);
      return {
        project: { ...project, migrationInProgress: false },
        nodes,
        edges,
        ...(Object.keys(assetFileSizes).length > 0 ? { assetFileSizes } : {}),
      };
    });
  },

  async updateProject(
    projectId: string,
    patch: {
      name?: string;
      description?: string;
      cover_url?: string;
      folder_id?: string | null;
      viewport?: { x: number; y: number; zoom: number };
    },
  ) {
    return withSnapshot("readwrite", (snapshot) => {
      const row = requireProject(snapshot, projectId);
      row.updated_at = nowIso();
      if (patch.name !== undefined) row.name = patch.name;
      if (patch.description !== undefined) row.description = patch.description;
      if (patch.cover_url !== undefined) row.cover_url = patch.cover_url;
      if (patch.folder_id !== undefined) {
        const folderId = patch.folder_id?.trim() || null;
        if (folderId && folderId !== "root") requireFolder(snapshot, folderId);
        row.folder_id = folderId && folderId !== "root" ? folderId : null;
      }
      if (patch.viewport !== undefined) row.viewport = JSON.stringify(patch.viewport);
      return { ...mapProject(row), permission: "edit" as const };
    });
  },

  async deleteProject(projectId: string) {
    return withSnapshot("readwrite", (snapshot) => {
      requireProject(snapshot, projectId);
      snapshot.edges = snapshot.edges.filter((row) => row.project_id !== projectId);
      snapshot.nodes = snapshot.nodes.filter((row) => row.project_id !== projectId);
      snapshot.projects = snapshot.projects.filter((row) => row.id !== projectId);
    });
  },

  async listNodes(projectId: string) {
    return withSnapshot("readonly", (snapshot) => {
      requireProject(snapshot, projectId);
      return snapshot.nodes
        .filter((row) => row.project_id === projectId)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .map((row) => mapNode(row));
    });
  },

  async canOpen(projectId: string) {
    return withSnapshot("readonly", (snapshot) => snapshot.projects.some((row) => row.id === projectId));
  },

  async applyCommands(
    kind: "mutations" | "operations",
    projectId: string,
    batchId: string,
    commands: Row[],
  ) {
    return withSnapshot("readwrite", (snapshot) => {
      requireProject(snapshot, projectId);
      const appliedCommands: string[] = [];
      const appliedNodes: string[] = [];
      const appliedEdges: string[] = [];
      for (const command of commands) {
        const type = text(command.type);
        appliedCommands.push(text(command.commandId));
        if (kind === "mutations") applyMutation(snapshot, projectId, type, command, appliedNodes, appliedEdges);
        else applyOperation(snapshot, projectId, type, command, appliedNodes, appliedEdges);
      }
      if (commands.length > 0) {
        const project = requireProject(snapshot, projectId);
        project.updated_at = nowIso();
      }
      return {
        batch_id: batchId,
        retained_thumbnail_file_paths: [],
        applied: {
          command_ids: appliedCommands,
          node_ids: appliedNodes,
          edge_ids: appliedEdges,
        },
      };
    });
  },

  async listAssets(fileType: string | undefined, page: number, limit: number) {
    return withSnapshot("readonly", (snapshot) => {
      const matched = snapshot.assets
        .filter((row) => (fileType ? row.file_type === fileType : true))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const start = (page - 1) * limit;
      const rows = matched.slice(start, start + limit).map((row) => ({ ...mapAsset(row), tag: null }));
      const statistics = snapshot.assets.reduce<{ total: number; image: number; video: number; audio: number }>(
        (stats, row) => {
          const type = String(row.file_type ?? "");
          stats.total += 1;
          if (type.startsWith("image")) stats.image += 1;
          else if (type.startsWith("video")) stats.video += 1;
          else if (type.startsWith("audio")) stats.audio += 1;
          return stats;
        },
        { total: 0, image: 0, video: 0, audio: 0 },
      );
      return {
        data: rows,
        total: matched.length,
        page,
        limit,
        hasMore: start + rows.length < matched.length,
        statistics,
      };
    });
  },

  async listGenerationHistory(filter: {
    fileType?: string;
    projectId?: string;
    page: number;
    limit: number;
  }) {
    return withSnapshot("readonly", (snapshot) => {
      const generated = snapshot.assets.filter((row) => row.origin === GENERATED_ORIGIN);
      const inScope = filter.projectId
        ? generated.filter((row) => row.project_id === filter.projectId)
        : generated;
      const matched = inScope
        .filter((row) => (filter.fileType ? row.file_type === filter.fileType : true))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const start = (filter.page - 1) * filter.limit;
      const counts = { all: inScope.length, image: 0, video: 0, audio: 0 };
      for (const row of inScope) {
        const type = String(row.file_type ?? "");
        if (type === "image" || type === "video" || type === "audio") counts[type] += 1;
      }
      return {
        data: matched.slice(start, start + filter.limit).map(mapAsset),
        total: matched.length,
        page: filter.page,
        limit: filter.limit,
        hasMore: start + filter.limit < matched.length,
        counts,
      };
    });
  },

  async createAsset(input: {
    fileName: string;
    ossUrl: string;
    fileSize: number;
    taskId?: string;
    projectId?: string;
    metadata?: Row;
  }) {
    return withSnapshot("readwrite", (snapshot) => {
      const meta = input.metadata ?? {};
      const ts = nowIso();
      const row: Row = {
        id: crypto.randomUUID(),
        user_id: LOCAL_USER_ID,
        created_by: LOCAL_USER_ID,
        owner_type: "user",
        owner_id: LOCAL_USER_ID,
        task_id: input.taskId ?? null,
        project_id: input.projectId ?? null,
        file_name: input.fileName,
        oss_url: input.ossUrl,
        file_size: input.fileSize ?? 0,
        width: meta.width ?? null,
        height: meta.height ?? null,
        duration: meta.duration ?? null,
        file_type: meta.fileType ?? null,
        title: meta.title ?? null,
        scope: "personal",
        source_node_type: meta.sourceNodeType ?? null,
        prompt: meta.prompt ?? null,
        slash_preset_id: meta.slashPresetId ?? null,
        provider: meta.provider ?? null,
        generation_mode: meta.generationMode ?? null,
        aspect_ratio: meta.aspectRatio ?? null,
        resolution: meta.resolution ?? null,
        input_asset_ids: meta.inputAssetIds ? JSON.stringify(meta.inputAssetIds) : null,
        draft_stage: meta.draftStage ?? null,
        origin: meta.origin ?? null,
        node_id: meta.nodeId ?? null,
        model_name: meta.modelName ?? null,
        generation_params: meta.generationParams ?? null,
        created_at: ts,
        updated_at: ts,
      };
      snapshot.assets.push(row);
      return { ...mapAsset(row), tag: null };
    });
  },

  async getAsset(id: string) {
    return withSnapshot("readonly", (snapshot) => ({ ...mapAsset(requireAsset(snapshot, id)), tag: null }));
  },

  async updateAsset(id: string, title?: string) {
    return withSnapshot("readwrite", (snapshot) => {
      const row = requireAsset(snapshot, id);
      if (title !== undefined) {
        row.title = title;
        row.updated_at = nowIso();
      }
      return { ...mapAsset(row), tag: null };
    });
  },

  async deleteAsset(id: string) {
    return withSnapshot("readwrite", (snapshot) => {
      requireAsset(snapshot, id);
      snapshot.assets = snapshot.assets.filter((row) => row.id !== id);
    });
  },

  async listSubjects(category?: string) {
    return withSnapshot("readonly", (snapshot) => {
      const rows = snapshot.subjects ?? [];
      const matched = category ? rows.filter((row) => row.category === category) : rows;
      return matched
        .slice()
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        .map(mapSubject);
    });
  },

  async getSubject(id: string) {
    return withSnapshot("readonly", (snapshot) => mapSubject(requireSubject(snapshot, id)));
  },

  async createSubject(input: SubjectWrite) {
    return withSnapshot("readwrite", (snapshot) => {
      const ts = nowIso();
      const row: Row = {
        id: crypto.randomUUID(),
        ...normalizeSubject(input),
        created_at: ts,
        updated_at: ts,
      };
      snapshot.subjects = snapshot.subjects ?? [];
      snapshot.subjects.push(row);
      return mapSubject(row);
    });
  },

  async updateSubject(id: string, input: SubjectWrite) {
    return withSnapshot("readwrite", (snapshot) => {
      const row = requireSubject(snapshot, id);
      Object.assign(row, normalizeSubject(input), { updated_at: nowIso() });
      return mapSubject(row);
    });
  },

  async deleteSubject(id: string) {
    return withSnapshot("readwrite", (snapshot) => {
      requireSubject(snapshot, id);
      snapshot.subjects = (snapshot.subjects ?? []).filter((row) => row.id !== id);
    });
  },

  async reserveFile(fileName: string, contentType: string) {
    return withSnapshot("readwrite", (snapshot) => {
      const token = crypto.randomUUID();
      const safeExt = (fileName.split(".").pop() || "bin").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
      const relative = `${token}.${safeExt || "bin"}`;
      snapshot.files.push({
        token,
        relative_path: relative,
        content_type: contentType || "application/octet-stream",
        created_at: nowIso(),
      });
      const publicUrl = `/api/canvas/local-files/${token}`;
      return {
        url: publicUrl,
        method: "PUT",
        headers: { "Content-Type": contentType || "application/octet-stream" },
        filePath: relative,
        publicUrl,
      };
    });
  },

  async writeReservedFile(token: string, bytes: ArrayBuffer, fallbackType: string) {
    const row = await withSnapshot("readonly", (snapshot) => snapshot.files.find((item) => item.token === token));
    if (!row) return false;
    const type = String(row.content_type || fallbackType || "application/octet-stream");
    const db = await openDb();
    const tx = db.transaction("blobs", "readwrite");
    tx.objectStore("blobs").put(new Blob([bytes], { type }), token);
    await txDone(tx);
    return true;
  },

  async storePrivatePointer(name: string, mime: string, s3Url: string) {
    const file = await browserFlowStore.reserveFile(name, mime);
    const token = file.publicUrl.slice(LOCAL_FILE_PREFIX.length);
    const db = await openDb();
    const tx = db.transaction("blobs", "readwrite");
    tx.objectStore("blobs").put({ s3Url }, token);
    await txDone(tx);
    return file.publicUrl;
  },

  async openReservedFile(token: string) {
    const row = await withSnapshot("readonly", (snapshot) => snapshot.files.find((item) => item.token === token));
    if (!row) return null;
    const db = await openDb();
    const entry = await requestOf(db.transaction("blobs").objectStore("blobs").get(token));
    const blob = entry?.s3Url ? await (await readPrivateObject(entry.s3Url)).blob() : entry;
    if (!(blob instanceof Blob)) return null;
    return { blob, contentType: String(row.content_type || blob.type || "application/octet-stream") };
  },
};

function applyMutation(
  snapshot: FlowSnapshot,
  projectId: string,
  type: string,
  command: Row,
  appliedNodes: string[],
  appliedEdges: string[],
) {
  if (type === "create_node") upsertNode(snapshot, projectId, asObject(command.node), appliedNodes);
  else if (type === "patch_node") patchNode(snapshot, projectId, command, appliedNodes);
  else if (type === "create_edge") upsertEdge(snapshot, projectId, asObject(command.edge), appliedEdges);
  else if (type === "patch_edge") patchEdge(snapshot, projectId, command, appliedEdges);
  else throw new IdbCommandError("FLOW_COMMAND_INVALID", `unsupported type ${type}`);
}

function applyOperation(
  snapshot: FlowSnapshot,
  projectId: string,
  type: string,
  command: Row,
  appliedNodes: string[],
  appliedEdges: string[],
) {
  if (type === "delete_elements") {
    applyChildPatches(snapshot, projectId, command.childPatches, appliedNodes);
    const nodeIds = stringList(command.nodeIds);
    const edgeIds = stringList(command.edgeIds);
    if (nodeIds.length || edgeIds.length) {
      const removing = snapshot.edges.filter((edge) => {
        const id = String(edge.id);
        return (
          edge.project_id === projectId &&
          (edgeIds.includes(id) ||
            nodeIds.includes(String(edge.source_node_id)) ||
            nodeIds.includes(String(edge.target_node_id)))
        );
      });
      for (const edge of removing) pushUnique(appliedEdges, String(edge.id));
      snapshot.edges = snapshot.edges.filter((edge) => !removing.includes(edge));
      for (const nodeId of nodeIds) {
        const before = snapshot.nodes.length;
        snapshot.nodes = snapshot.nodes.filter((node) => !(node.project_id === projectId && node.id === nodeId));
        if (snapshot.nodes.length < before) pushUnique(appliedNodes, nodeId);
      }
    }
    return;
  }
  if (type === "reconnect_edge") {
    reconnectEdge(snapshot, projectId, command, appliedEdges);
    return;
  }
  if (type === "ungroup") {
    applyChildPatches(snapshot, projectId, command.childPatches, appliedNodes);
    const groupId = text(command.groupId);
    const before = snapshot.nodes.length;
    snapshot.nodes = snapshot.nodes.filter((node) => !(node.project_id === projectId && node.id === groupId));
    if (snapshot.nodes.length < before) pushUnique(appliedNodes, groupId);
    return;
  }
  if (type === "regroup") {
    const group = asObject(command.group);
    if (!group) throw new IdbCommandError("FLOW_COMMAND_INVALID", "regroup requires group");
    upsertNode(snapshot, projectId, { ...group, type: "groupNode" }, appliedNodes, true);
    applyChildPatches(snapshot, projectId, command.childPatches, appliedNodes);
    for (const id of stringList(command.removeGroupIds)) {
      const before = snapshot.nodes.length;
      snapshot.nodes = snapshot.nodes.filter((node) => !(node.project_id === projectId && node.id === id));
      if (snapshot.nodes.length < before) pushUnique(appliedNodes, id);
    }
    return;
  }
  throw new IdbCommandError("FLOW_COMMAND_INVALID", `unsupported type ${type}`);
}

function upsertNode(
  snapshot: FlowSnapshot,
  projectId: string,
  node: Row | null,
  appliedNodes: string[],
  forceGroup = false,
) {
  if (!node) throw new IdbCommandError("FLOW_COMMAND_INVALID", "node required");
  const id = text(node.id).trim();
  const type = forceGroup ? "groupNode" : text(node.type);
  if (!id) throw new IdbCommandError("FLOW_COMMAND_INVALID", "node.id required");
  if (!NODE_TYPES.has(type)) throw new IdbCommandError("FLOW_COMMAND_INVALID", "illegal node type");
  const position = asObject(node.position);
  const x = num(position?.x);
  const y = num(position?.y);
  if (x == null || y == null) throw new IdbCommandError("FLOW_COMMAND_INVALID", "node.position required");
  const data = asObject(node.data) ?? {};
  const parentId = text(node.parentId || data.parentId).trim() || null;
  assertParent(snapshot, projectId, id, parentId);
  const metadata = stripData(data);
  const ts = nowIso();
  const existing = snapshot.nodes.find((item) => item.project_id === projectId && item.id === id);
  const incomingTask = text(data.task_id).trim() || null;
  const keepServer = Boolean(existing?.task_id) && !incomingTask;
  const incomingHasResult = Object.prototype.hasOwnProperty.call(data, "result");
  const result = keepServer
    ? (existing?.result ?? null)
    : incomingHasResult
      ? cell(data.result ?? null)
      : (existing?.result ?? null);
  const status = keepServer ? (existing?.status ?? "idle") : text(data.status) || "idle";
  const taskId = keepServer ? (existing?.task_id ?? null) : incomingTask;
  const error = keepServer ? (existing?.error ?? null) : (data.error ?? null);
  const metadataJson = keepServer
    ? JSON.stringify({ ...parseJson(existing?.metadata), ...metadata })
    : JSON.stringify(metadata);
  const next: Row = {
    id,
    project_id: projectId,
    parent_id: parentId,
    name: data.name ?? null,
    type,
    position_x: x,
    position_y: y,
    width: num(node.width),
    height: num(node.height),
    provider: data.provider ?? null,
    prompt: data.prompt ?? null,
    result,
    status,
    task_id: taskId,
    metadata: metadataJson,
    error,
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
  };
  if (existing) Object.assign(existing, next);
  else snapshot.nodes.push(next);
  pushUnique(appliedNodes, id);
}

function patchNode(snapshot: FlowSnapshot, projectId: string, command: Row, appliedNodes: string[]) {
  const nodeId = text(command.nodeId).trim();
  const patch = asObject(command.patch);
  if (!nodeId || !patch) throw new IdbCommandError("FLOW_COMMAND_INVALID", "patch_node requires patch");
  const current = snapshot.nodes.find((item) => item.project_id === projectId && item.id === nodeId);
  if (!current) return;
  const data = asObject(patch.data) ?? {};
  const nextParent = "parentId" in patch ? text(patch.parentId).trim() || null : current.parent_id;
  if ("parentId" in patch) assertParent(snapshot, projectId, nodeId, nextParent == null ? null : String(nextParent));
  const metadata = "data" in patch ? { ...parseJson(current.metadata), ...stripData(data) } : parseJson(current.metadata);
  const position = asObject(patch.position);
  current.parent_id = nextParent;
  current.name = "name" in data ? data.name : current.name;
  current.type = "type" in patch ? patch.type : current.type;
  current.position_x = position ? num(position.x) : current.position_x;
  current.position_y = position ? num(position.y) : current.position_y;
  current.width = "width" in patch ? num(patch.width) : current.width;
  current.height = "height" in patch ? num(patch.height) : current.height;
  current.provider = "provider" in data ? data.provider : current.provider;
  current.prompt = "prompt" in data ? data.prompt : current.prompt;
  if ("result" in data) {
    // 生成失败只改状态时，空 result 不能把节点上已有的历史结果清掉。
    const failedWithoutResult =
      data.status === "failed" && (data.result == null || data.result === "");
    if (!(failedWithoutResult && current.result)) {
      current.result = cell(data.result);
    }
  }
  current.status = "status" in data ? text(data.status) || "idle" : current.status;
  current.task_id = "task_id" in data ? text(data.task_id).trim() || null : current.task_id;
  current.error = "error" in data ? data.error : current.error;
  current.metadata = JSON.stringify(metadata);
  current.updated_at = nowIso();
  pushUnique(appliedNodes, nodeId);
}

function upsertEdge(snapshot: FlowSnapshot, projectId: string, edge: Row | null, appliedEdges: string[]) {
  if (!edge) throw new IdbCommandError("FLOW_COMMAND_INVALID", "edge required");
  const id = text(edge.id).trim();
  const source = text(edge.source).trim();
  const target = text(edge.target).trim();
  if (!id || !source || !target) throw new IdbCommandError("FLOW_COMMAND_INVALID", "edge source/target required");
  const config = asObject(edge.data) ?? {};
  if ("sourceHandle" in edge) config.sourceHandle = edge.sourceHandle;
  if ("targetHandle" in edge) config.targetHandle = edge.targetHandle;
  const ts = nowIso();
  const existing = snapshot.edges.find((item) => item.project_id === projectId && item.id === id);
  const next: Row = {
    id,
    project_id: projectId,
    source_node_id: source,
    target_node_id: target,
    animated: edge.animated === true || edge.animated === "true" ? 1 : 0,
    config: JSON.stringify(config),
    created_at: existing?.created_at ?? ts,
    updated_at: ts,
  };
  if (existing) Object.assign(existing, next);
  else snapshot.edges.push(next);
  pushUnique(appliedEdges, id);
}

function patchEdge(snapshot: FlowSnapshot, projectId: string, command: Row, appliedEdges: string[]) {
  const edgeId = text(command.edgeId).trim();
  const patch = asObject(command.patch);
  if (!edgeId || !patch) return;
  const current = snapshot.edges.find((item) => item.project_id === projectId && item.id === edgeId);
  if (!current) return;
  const config = parseJson(current.config);
  if (asObject(patch.data)) Object.assign(config, asObject(patch.data));
  if ("sourceHandle" in patch) config.sourceHandle = patch.sourceHandle;
  if ("targetHandle" in patch) config.targetHandle = patch.targetHandle;
  current.source_node_id = "source" in patch ? patch.source : current.source_node_id;
  current.target_node_id = "target" in patch ? patch.target : current.target_node_id;
  current.animated = "animated" in patch ? (patch.animated ? 1 : 0) : current.animated;
  current.config = JSON.stringify(config);
  current.updated_at = nowIso();
  pushUnique(appliedEdges, edgeId);
}

function reconnectEdge(snapshot: FlowSnapshot, projectId: string, command: Row, appliedEdges: string[]) {
  const edgeId = text(command.edgeId).trim();
  const current = snapshot.edges.find((item) => item.project_id === projectId && item.id === edgeId);
  if (!current) return;
  const config = parseJson(current.config);
  delete config.sourceHandle;
  delete config.targetHandle;
  if ("sourceHandle" in command) config.sourceHandle = command.sourceHandle;
  if ("targetHandle" in command) config.targetHandle = command.targetHandle;
  current.source_node_id = command.source;
  current.target_node_id = command.target;
  current.config = JSON.stringify(config);
  current.updated_at = nowIso();
  pushUnique(appliedEdges, edgeId);
}

function applyChildPatches(snapshot: FlowSnapshot, projectId: string, raw: unknown, appliedNodes: string[]) {
  const patches = Array.isArray(raw) ? raw : [];
  for (const item of patches) {
    const patch = asObject(item);
    if (!patch) continue;
    const nodeId = text(patch.nodeId).trim();
    const position = asObject(patch.position);
    const parentId = text(patch.parentId).trim() || null;
    const current = snapshot.nodes.find((node) => node.project_id === projectId && node.id === nodeId);
    if (!current) continue;
    current.parent_id = parentId;
    current.position_x = num(position?.x) ?? 0;
    current.position_y = num(position?.y) ?? 0;
    current.updated_at = nowIso();
    pushUnique(appliedNodes, nodeId);
  }
}

function assertParent(snapshot: FlowSnapshot, projectId: string, nodeId: string, parentId: string | null) {
  if (!parentId) return;
  if (parentId === nodeId) throw new IdbCommandError("FLOW_COMMAND_INVALID", "parent cannot be self");
  const parent = snapshot.nodes.find((node) => node.project_id === projectId && node.id === parentId);
  if (!parent) throw new IdbCommandError("FLOW_NODE_NOT_FOUND", `parent ${parentId} missing`);
}

export type LocalWorkflowSnippet = {
  id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  visibility: string;
  version: number;
  snapshot: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

function snippetListItem(row: LocalWorkflowSnippet) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    cover_url: row.cover_url,
    visibility: row.visibility,
    version: row.version,
    updated_at: row.updated_at,
    created_at: row.created_at,
  };
}

async function readSnippets(): Promise<LocalWorkflowSnippet[]> {
  const db = await openDb();
  const rows = await requestOf(db.transaction("workflow-snippets").objectStore("workflow-snippets").getAll());
  return rows.filter((row): row is LocalWorkflowSnippet => Boolean(row && typeof row === "object" && typeof (row as LocalWorkflowSnippet).id === "string"));
}

export async function listLocalWorkflowSnippets(params: {
  page: number;
  pageSize: number;
  keyword?: string;
}) {
  const keyword = params.keyword?.trim().toLowerCase() || "";
  const rows = (await readSnippets())
    .filter((row) => !keyword || row.name.toLowerCase().includes(keyword) || (row.description || "").toLowerCase().includes(keyword))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const start = (params.page - 1) * params.pageSize;
  return {
    items: rows.slice(start, start + params.pageSize).map(snippetListItem),
    total: rows.length,
    page: params.page,
    pageSize: params.pageSize,
  };
}

export async function getLocalWorkflowSnippet(id: string) {
  const db = await openDb();
  const row = await requestOf(db.transaction("workflow-snippets").objectStore("workflow-snippets").get(id));
  if (!row || typeof row !== "object") throw new IdbNotFoundError("工作流不存在");
  return row as LocalWorkflowSnippet;
}

export async function createLocalWorkflowSnippet(input: {
  name: string;
  description?: string | null;
  cover_url?: string | null;
  visibility?: string;
  snapshot: Record<string, unknown>;
}) {
  const name = input.name.trim();
  if (!name) throw new IdbCommandError("FLOW_COMMAND_INVALID", "请填写工作流名称");
  if (!input.snapshot || typeof input.snapshot !== "object") {
    throw new IdbCommandError("FLOW_COMMAND_INVALID", "工作流内容为空");
  }
  const now = new Date().toISOString();
  const row: LocalWorkflowSnippet = {
    id: crypto.randomUUID(),
    name,
    description: input.description?.trim() || null,
    cover_url: input.cover_url?.trim() || null,
    visibility: input.visibility === "team" ? "team" : "private",
    version: 1,
    snapshot: input.snapshot,
    created_at: now,
    updated_at: now,
  };
  const db = await openDb();
  const tx = db.transaction("workflow-snippets", "readwrite");
  tx.objectStore("workflow-snippets").put(row, row.id);
  await txDone(tx);
  return row;
}

export async function updateLocalWorkflowSnippet(
  id: string,
  input: {
    version: number;
    name: string;
    description?: string | null;
    cover_url?: string | null;
    snapshot: Record<string, unknown>;
  },
) {
  const current = await getLocalWorkflowSnippet(id);
  if (input.version !== current.version) {
    throw new IdbCommandError("FLOW_COMMAND_INVALID", "工作流已被更新，请刷新后再保存");
  }
  const name = input.name.trim();
  if (!name) throw new IdbCommandError("FLOW_COMMAND_INVALID", "请填写工作流名称");
  const next: LocalWorkflowSnippet = {
    ...current,
    name,
    description: input.description?.trim() || null,
    cover_url: input.cover_url?.trim() || null,
    snapshot: input.snapshot && typeof input.snapshot === "object" ? input.snapshot : current.snapshot,
    version: current.version + 1,
    updated_at: new Date().toISOString(),
  };
  const db = await openDb();
  const tx = db.transaction("workflow-snippets", "readwrite");
  tx.objectStore("workflow-snippets").put(next, next.id);
  await txDone(tx);
  return next;
}

const LOCAL_FILE_PREFIX = "/api/canvas/local-files/";

// 只统计真实 Blob。私有对象也有本地地址，但其记录仅保存对象指针。
async function scanGeneratedCache(maxBytes?: number) {
  if (maxBytes !== undefined && (!Number.isFinite(maxBytes) || maxBytes < 0)) throw new RangeError("无效的缓存阈值");
  const workspace = maxBytes === undefined ? null : await readWorkspaceTables();
  const db = await openDb();
  const tx = db.transaction(STORES, maxBytes === undefined ? "readonly" : "readwrite");
  const done = txDone(tx);
  try {
    const store = tx.objectStore("snapshot");
    const blobs = tx.objectStore("blobs");
    const [raw, tasks, snippets, meta] = await Promise.all([
      requestOf(store.get("main")),
      ...["generation-tasks", "workflow-snippets", "meta"].map(name =>
        maxBytes === undefined ? [] : requestOf(tx.objectStore(name).getAll())),
    ]);
    const snapshot: FlowSnapshot = { ...structuredClone(EMPTY), ...raw };
    const candidates = new Map<string, Row>();
    for (const row of snapshot.assets) {
      if (row.origin !== GENERATED_ORIGIN || !text(row.oss_url).startsWith(LOCAL_FILE_PREFIX)) continue;
      const token = text(row.oss_url).slice(LOCAL_FILE_PREFIX.length).split(/[?#]/)[0];
      if (token) candidates.set(token, row);
    }
    const entries = await Promise.all(Array.from(candidates, async ([token, row]) => {
      const value = await requestOf(blobs.get(token));
      return { token, row, size: value instanceof Blob ? value.size : 0 };
    }));
    const local = entries.filter(entry => entry.size > 0);
    const bytes = local.reduce((n, entry) => n + entry.size, 0);
    let freedBytes = 0;
    const drop = new Set<string>();
    if (maxBytes !== undefined && bytes > maxBytes) {
      // Ignore each candidate's own URL and ID exactly once. Shared files stay pinned.
      const owners = new Set(local.map(entry => entry.row));
      const assets = snapshot.assets.map(row => owners.has(row) ? { ...row, id: null, oss_url: null } : row);
      const refs = JSON.stringify([{ ...snapshot, assets, files: [] }, tasks, snippets, meta, workspace]);
      for (const { token, row, size } of local.sort((a,b) => text(a.row.created_at).localeCompare(text(b.row.created_at)))) {
        if (bytes - freedBytes <= maxBytes) break;
        if (!row.id || refs.includes(token) || refs.includes(String(row.id))) continue;
        if (row.project_id && snapshot.projects.some(project => project.id === row.project_id)) continue;
        drop.add(token);
        blobs.delete(token);
        freedBytes += size;
      }
      if (drop.size) {
        const removed = new Set([...drop].map(token => candidates.get(token)));
        snapshot.assets = snapshot.assets.filter(row => !removed.has(row));
        snapshot.files = snapshot.files.filter(row => !drop.has(String(row.token)));
        store.put(snapshot, "main");
      }
    }
    await done;
    return { bytes, count: local.length, removed: drop.size, freedBytes };
  } catch (error) {
    try { tx.abort(); } catch { /* already finished */ }
    await done.catch(() => undefined);
    throw error;
  }
}

export async function generatedCacheUsage() {
  const { bytes, count } = await scanGeneratedCache();
  return { bytes, count };
}

export async function pruneGeneratedCache(maxBytes: number) {
  const { removed, freedBytes } = await scanGeneratedCache(maxBytes);
  return { removed, freedBytes };
}
