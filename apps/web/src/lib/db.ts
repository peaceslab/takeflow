const DB_NAME = "takeflow";
const DB_VERSION = 2;

export type ConversationRow = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinnedAt?: number | null;
  archivedAt?: number | null;
  kind?: "agent" | "image" | "video";
};

export type MessageRow = {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  mode: string;
  content: string;
  createdAt: number;
  chatModel?: string;
  imageSize?: string;
  imageRatio?: string;
  imageModel?: string;
  imageChannel?: string;
  imageResolution?: string;
  imageCount?: number;
  imageActualSize?: string;
  videos?: string[];
  videoModel?: string;
  videoChannel?: string;
  videoResolution?: string;
  videoRatio?: string;
  videoDuration?: number;
  attachments?: unknown;
  inquiry?: unknown;
  approval?: unknown;
  hidden?: boolean;
  jobStatus?: "queued" | "processing" | "completed" | "failed";
};

export type TaskRow = {
  id: string;
  conversationId: string;
  messageId: string;
  kind: "image" | "video" | "chat";
  provider: string;
  remoteId?: string;
  status: "queued" | "processing" | "completed" | "failed";
  resultUrls: string[];
  error?: string;
  createdAt: number;
  updatedAt: number;
};

export type WorkspaceMeta = {
  key: "workspace";
  activeId: string | null;
  mode: string;
  imageParams: unknown;
  videoParams?: unknown;
  chatParams: unknown;
};

export type WorkspaceTable = "conversations" | "messages" | "tasks";

export type WorkspaceRows = {
  conversations: ConversationRow[];
  messages: MessageRow[];
  tasks: TaskRow[];
};

export type WorkspaceChanges = {
  put: WorkspaceRows;
  remove: Record<WorkspaceTable, string[]>;
  meta: WorkspaceMeta;
};

type SettingRow = {
  key: string;
  value: unknown;
};

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

const STORES = ["conversations", "messages", "tasks", "meta", "settings"];

function createStores(db: IDBDatabase) {
  if (!db.objectStoreNames.contains("conversations")) {
    db.createObjectStore("conversations", { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains("messages")) {
    const store = db.createObjectStore("messages", { keyPath: "id" });
    store.createIndex("byConversation", "conversationId");
  }
  if (!db.objectStoreNames.contains("tasks")) {
    const store = db.createObjectStore("tasks", { keyPath: "id" });
    store.createIndex("byMessage", "messageId");
    store.createIndex("byStatus", "status");
  }
  if (!db.objectStoreNames.contains("meta")) {
    db.createObjectStore("meta", { keyPath: "key" });
  }
  if (!db.objectStoreNames.contains("settings")) {
    db.createObjectStore("settings", { keyPath: "key" });
  }
}

// Opens at whatever version exists; a database left at the current version with
// missing stores is bumped one version so onupgradeneeded can add them.
function openDb(version?: number): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = version ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
    request.onupgradeneeded = () => createStores(request.result);
    request.onsuccess = () => {
      const db = request.result;
      if (STORES.every((name) => db.objectStoreNames.contains(name))) {
        resolve(db);
        return;
      }
      const next = Math.max(db.version + 1, DB_VERSION);
      db.close();
      openDb(next).then(resolve, reject);
    };
    request.onerror = () => reject(request.error);
  });
}

export function openTakeFlowDb() {
  if (dbPromise) return dbPromise;
  dbPromise = openDb().then(
    (db) => {
      // Another tab is upgrading the schema; let it proceed and reopen on next use.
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

export async function writeWorkspaceChanges(changes: WorkspaceChanges) {
  const db = await openTakeFlowDb();
  const tx = db.transaction(["conversations", "messages", "tasks", "meta"], "readwrite");
  const tables: WorkspaceTable[] = ["conversations", "messages", "tasks"];
  for (const table of tables) {
    const store = tx.objectStore(table);
    for (const id of changes.remove[table]) store.delete(id);
    for (const row of changes.put[table]) store.put(row);
  }
  tx.objectStore("meta").put(changes.meta);
  await txDone(tx);
}

export async function readWorkspaceTables() {
  const db = await openTakeFlowDb();
  const tx = db.transaction(["conversations", "messages", "tasks", "meta"], "readonly");
  const [conversations, messages, tasks, meta] = await Promise.all([
    requestToPromise(tx.objectStore("conversations").getAll()) as Promise<ConversationRow[]>,
    requestToPromise(tx.objectStore("messages").getAll()) as Promise<MessageRow[]>,
    requestToPromise(tx.objectStore("tasks").getAll()) as Promise<TaskRow[]>,
    requestToPromise(tx.objectStore("meta").get("workspace")) as Promise<WorkspaceMeta | undefined>,
  ]);
  await txDone(tx);
  return { conversations, messages, tasks, meta };
}

export async function readWorkspaceMeta() {
  const db = await openTakeFlowDb();
  const tx = db.transaction("meta", "readonly");
  const meta = (await requestToPromise(tx.objectStore("meta").get("workspace"))) as WorkspaceMeta | undefined;
  await txDone(tx);
  return meta;
}

async function listPendingTasks(kind: "image" | "video") {
  const db = await openTakeFlowDb();
  const tx = db.transaction("tasks", "readonly");
  const tasks = (await requestToPromise(tx.objectStore("tasks").getAll())) as TaskRow[];
  await txDone(tx);
  return tasks.filter(
    (task) =>
      task.kind === kind &&
      Boolean(task.remoteId) &&
      task.resultUrls.length === 0 &&
      (task.status === "queued" || task.status === "processing"),
  );
}

export function listPendingImageTasks() {
  return listPendingTasks("image");
}

export function listPendingVideoTasks() {
  return listPendingTasks("video");
}

export async function readSetting(key: string) {
  const db = await openTakeFlowDb();
  const tx = db.transaction("settings", "readonly");
  const row = (await requestToPromise(tx.objectStore("settings").get(key))) as SettingRow | undefined;
  await txDone(tx);
  return row?.value;
}

export async function writeSetting(key: string, value: unknown) {
  const db = await openTakeFlowDb();
  const tx = db.transaction("settings", "readwrite");
  tx.objectStore("settings").put({ key, value } satisfies SettingRow);
  await txDone(tx);
}
