import type { Node, Edge, Viewport } from "@xyflow/react";
export type Unsubscribe = () => void;
export type Data = Record<string, unknown>;
export type Asset = {
  id: string;
  name: string;
  kind: string;
  description?: string;
};
export type Subject = Asset & {
  images: string[];
  voiceId?: string;
  attributes?: Data;
};
export type Query = {
  search?: string;
  kind?: string;
  cursor?: string;
  limit?: number;
};
export type Collection<T> = {
  list(query?: Query): Promise<{ items: T[]; cursor?: string }>;
  subscribe?(fn: () => void): Unsubscribe;
};
export type AssetAdapter = Collection<Asset> & {
  resolve(id: string, thumbnail?: boolean): Promise<string | Blob>;
  pick?(): Promise<Asset | null>;
  upload?(file: File, progress?: (percent: number) => void): Promise<Asset>;
  save?(asset: Asset): Promise<void>;
};
export type SubjectAdapter = Collection<Subject> & {
  save?(subject: Subject): Promise<void>;
};
export type PromptAdapter = Collection<{
  id: string;
  name: string;
  text: string;
}>;
/** 存储后端能力声明：调用方据此决定签名、加工、清理等入口的显隐。 */
export type StorageCapabilities = {
  /** 能生成可长期访问的公开 URL（公共桶 / 本地文件路由）。 */
  publicUrl?: boolean;
  /** 能生成限时签名 URL（私有桶）。 */
  signedUrl?: boolean;
  /** 取回时可做图片缩放 / 视频截帧等在线加工。 */
  transform?: boolean;
  /** 单对象字节上限；未声明表示不限制。 */
  maxObjectSize?: number;
  /** 可枚举对象，用作用量统计与清理。 */
  listable?: boolean;
  /** 数据落在持久存储（服务端对象存储）而非易失的浏览器缓存。 */
  persistent?: boolean;
};
export type StoragePutOptions = {
  contentType?: string;
};
/** 对象元信息；`id` 为适配器内部键。 */
export type StorageEntry = {
  id: string;
  size: number;
  updatedAt?: number;
};
export type StorageAdapter = {
  put(id: string, file: Blob, options?: StoragePutOptions): Promise<void>;
  get(id: string): Promise<Blob>;
  /** 删除对象；对不存在的对象应视为成功。 */
  delete?(id: string): Promise<void>;
  /** 读取对象元信息；不存在返回 null。 */
  head?(id: string): Promise<StorageEntry | null>;
  /** 枚举对象，用于统计总占用与清理。 */
  list?(prefix?: string): Promise<StorageEntry[]>;
  /** 生成可直接使用的访问 URL；本地后端可返回读取路径。 */
  url?(id: string): Promise<string>;
  capabilities?: StorageCapabilities;
};
export type Parameter = {
  type: "string" | "number" | "integer" | "boolean";
  title?: string;
  enum?: (string | number)[];
  minimum?: number;
  maximum?: number;
  default?: unknown;
  dependsOn?: Data;
};
export type ModelCapabilities = Partial<
  Record<
    | "text"
    | "image"
    | "edit"
    | "video"
    | "imageToVideo"
    | "firstFrame"
    | "firstLastFrame"
    | "multiImage"
    | "referenceVideo"
    | "referenceAudio"
    | "audio"
    | "tts"
    | "multimodal"
    | "smartDuration"
    | "soundtrack"
    | "stream"
    | "cancel",
    boolean
  >
> & {
  maxReferences?: number;
  ratios?: string[];
  resolutions?: string[];
  durations?: number[];
};
export type ModelDescriptor = {
  id: string;
  providerId: string;
  name: string;
  kind: "text" | "image" | "video" | "audio";
  enabled?: boolean;
  price?: string;
  capabilities: ModelCapabilities;
  parameters?: {
    type: "object";
    properties: Record<string, Parameter>;
    required?: string[];
  };
  defaults?: Data;
};
export type ModelAdapter = {
  list(): Promise<ModelDescriptor[]>;
  channels?(): Promise<{
    current: string;
    items: { id: string; name: string }[];
  }>;
  subscribe?(listener: () => void): Unsubscribe;
};
export type GenerationRequest = {
  kind: ModelDescriptor["kind"];
  projectId: string;
  nodeId: string;
  providerId: string;
  modelId: string;
  prompt: string;
  parameters: Data;
  references: string[];
  idempotencyKey: string;
};
export type GenerationTask = {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress?: number;
  text?: string;
  asset?: Asset;
};
export type TaskRef = Pick<
  GenerationRequest,
  "providerId" | "idempotencyKey" | "nodeId"
> & { taskId?: string };
export type TaskAdapter = {
  getTask(ref: TaskRef, signal: AbortSignal): Promise<GenerationTask>;
  cancel?(ref: TaskRef): Promise<void>;
  subscribe?(
    ref: TaskRef,
    listener: (task: GenerationTask) => void,
  ): Unsubscribe;
};
export type GenerationAdapter = TaskAdapter & {
  submit(
    request: GenerationRequest,
    signal: AbortSignal,
  ): Promise<GenerationTask>;
  stream?(
    request: GenerationRequest,
    signal: AbortSignal,
  ): AsyncIterable<GenerationTask>;
};
export type TakeFlowDocument = {
  schemaVersion: 1;
  id: string;
  name: string;
  revision: number;
  nodes: Node[];
  edges: Edge[];
  viewport: Viewport;
  assets: Asset[];
  metadata: Data;
  extensions?: Data;
  jobs: TaskRef[];
};
export type ProjectAdapter = {
  listProjects(): Promise<Pick<TakeFlowDocument, "id" | "name" | "revision">[]>;
  loadProject(id: string): Promise<TakeFlowDocument>;
  saveProject(doc: TakeFlowDocument): Promise<number>;
  deleteProject(id: string, revision: number): Promise<void>;
  patchProject?(
    id: string,
    revision: number,
    changes: Partial<TakeFlowDocument>,
  ): Promise<number>;
};
export type NavigationAdapter = Partial<
  Record<
    "openProject" | "openProjectInNewTab" | "openExternal",
    (id: string) => void
  > &
    Record<
      | "closeProject"
      | "backToLibrary"
      | "openSettings"
      | "openAssets"
      | "openHelp",
      () => void
    >
>;
export type TakeFlowAdapters = {
  projects?: ProjectAdapter;
  models?: ModelAdapter;
  generation?: GenerationAdapter;
  tasks?: TaskAdapter;
  assets?: AssetAdapter;
  storage?: StorageAdapter;
  subjects?: SubjectAdapter;
  prompts?: PromptAdapter;
  navigation?: NavigationAdapter;
  permissions?: { can: (action: "edit" | "generate" | "delete") => boolean };
  auth?: { getAccessToken(): Promise<string> };
  billing?: { confirm(request: GenerationRequest): Promise<boolean> };
  agent?: { ask(prompt: string, signal: AbortSignal): Promise<string> };
  clipboard?: { write(text: string): Promise<void> };
  notifications?: { error(code: string): void };
  i18n?: { t(label: string): string };
};
export type HostConfig = {
  strictHost?: boolean;
  userId?: string;
  workspaceId?: string;
  adapters?: TakeFlowAdapters;
  timeoutMs?: number;
  features?: Partial<
    Record<
      | "library"
      | "editor"
      | "readOnly"
      | "settings"
      | "assetLibrary"
      | "subjectLibrary"
      | "promptLibrary"
      | "branding"
      | "importExport"
      | "minimap"
      | "agent",
      boolean
    >
  >;
};
