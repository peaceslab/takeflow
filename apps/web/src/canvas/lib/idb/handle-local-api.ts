import {
  browserFlowStore,
  createLocalWorkflowSnippet,
  getLocalWorkflowSnippet,
  IdbCommandError,
  IdbNotFoundError,
  listLocalWorkflowSnippets,
  updateLocalWorkflowSnippet,
} from "./browser-flow-store";
import { localFileResponse } from "./local-file-range";

function ok(data: unknown, status = 200) {
  return Response.json({ code: 200, data, message: "" }, { status });
}

function fail(status: number, message: string, errorCode?: string) {
  return Response.json(
    { code: status, data: errorCode ? { errorCode } : null, message },
    { status },
  );
}

function num(value: string | null, fallback: number) {
  const parsed = value ? Number.parseInt(value, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readSubjectWrite(payload: Record<string, unknown>) {
  const images = Array.isArray(payload.images)
    ? payload.images.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const url = typeof row.url === "string" ? row.url : "";
        if (!url) return [];
        return [
          {
            id: typeof row.id === "string" ? row.id : undefined,
            url,
            fileName: typeof row.fileName === "string" ? row.fileName : typeof row.file_name === "string" ? row.file_name : "image",
          },
        ];
      })
    : [];
  const audioRaw = payload.audio && typeof payload.audio === "object" ? (payload.audio as Record<string, unknown>) : null;
  const audioUrl = audioRaw && typeof audioRaw.url === "string" ? audioRaw.url : "";
  const videoRaw = payload.video && typeof payload.video === "object" ? (payload.video as Record<string, unknown>) : null;
  const videoUrl = videoRaw && typeof videoRaw.url === "string" ? videoRaw.url : "";
  return {
    name: typeof payload.name === "string" ? payload.name : "",
    category: typeof payload.category === "string" ? payload.category : "",
    images,
    audio: audioUrl
      ? {
          url: audioUrl,
          fileName:
            typeof audioRaw?.fileName === "string"
              ? audioRaw.fileName
              : typeof audioRaw?.file_name === "string"
                ? audioRaw.file_name
                : "audio",
        }
      : null,
    video: videoUrl
      ? {
          url: videoUrl,
          fileName:
            typeof videoRaw?.fileName === "string"
              ? videoRaw.fileName
              : typeof videoRaw?.file_name === "string"
                ? videoRaw.file_name
                : "video",
        }
      : null,
    description: typeof payload.description === "string" ? payload.description : "",
  };
}

function applied(result: Record<string, unknown>, batchId: string) {
  const raw =
    result.applied && typeof result.applied === "object"
      ? (result.applied as Record<string, unknown>)
      : {};
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  return {
    batchId: typeof result.batch_id === "string" ? result.batch_id : batchId,
    applied: {
      commandIds: list(raw.command_ids ?? raw.commandIds),
      nodeIds: list(raw.node_ids ?? raw.nodeIds),
      edgeIds: list(raw.edge_ids ?? raw.edgeIds),
    },
  };
}

export async function handleBrowserFlowRequest(
  parts: string[],
  query: URLSearchParams,
  method: string,
  body: ArrayBuffer | null,
  contentType: string,
  rangeHeader: string | null = null,
): Promise<Response | null> {
  const verb = method.toUpperCase();
  const jsonBody = () => {
    if (!body || body.byteLength === 0) return {};
    try {
      return JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  try {
    if (
      parts[0] === "local-files" &&
      parts[1] &&
      parts[1] !== "reserve" &&
      (verb === "GET" || verb === "HEAD")
    ) {
      const file = await browserFlowStore.openReservedFile(parts[1]);
      if (!file) return null;
      return localFileResponse(file.blob, file.contentType, rangeHeader, verb);
    }

    if (parts[0] === "local-files" && parts[1] && verb === "PUT") {
      const wrote = await browserFlowStore.writeReservedFile(parts[1], body ?? new ArrayBuffer(0), contentType);
      return Response.json({ ok: wrote }, { status: wrote ? 200 : 404 });
    }

    const isReserve =
      (parts[0] === "local-files" && parts[1] === "reserve") ||
      parts.join("/") === "oss/presigned-url/model";
    if (isReserve && verb === "POST") {
      const payload = jsonBody();
      return ok(
        await browserFlowStore.reserveFile(
          typeof payload.fileName === "string" ? payload.fileName : "file.bin",
          typeof payload.contentType === "string" ? payload.contentType : "application/octet-stream",
        ),
      );
    }

    if (parts[0] === "flow" && parts[1] === "library" && verb === "GET") {
      const kindRaw = query.get("entry_kind")?.toLowerCase();
      const entryKind =
        kindRaw === "folder" || kindRaw === "folders"
          ? "folder"
          : kindRaw === "project" || kindRaw === "projects"
            ? "project"
            : "all";
      const sortByRaw = query.get("sortBy");
      const sortBy =
        sortByRaw === "name" || sortByRaw === "created_at" || sortByRaw === "updated_at"
          ? sortByRaw
          : "updated_at";
      return ok(
        await browserFlowStore.getLibrary({
          page: num(query.get("page"), 1),
          limit: num(query.get("limit"), 20),
          folderId: query.get("folder_id") ?? undefined,
          entryKind,
          search: query.get("q") ?? undefined,
          sortBy,
          sortDir: query.get("sortDir") === "asc" ? "asc" : "desc",
        }),
      );
    }

    if (parts[0] === "flow" && parts[1] === "folders" && parts.length === 2) {
      if (verb === "GET") return ok(await browserFlowStore.listFolders(query.get("parent_id") ?? undefined));
      if (verb === "POST") {
        const payload = jsonBody();
        return ok(
          await browserFlowStore.createFolder(
            typeof payload.name === "string" ? payload.name : "未命名文件夹",
            typeof payload.parent_id === "string" ? payload.parent_id : null,
          ),
          201,
        );
      }
    }

    if (parts[0] === "flow" && parts[1] === "folders" && parts[2]) {
      const folderId = parts[2];
      if (verb === "GET") return ok(await browserFlowStore.getFolder(folderId));
      if (verb === "PUT") {
        const payload = jsonBody();
        return ok(
          await browserFlowStore.updateFolder(folderId, typeof payload.name === "string" ? payload.name : undefined),
        );
      }
      if (verb === "DELETE") {
        await browserFlowStore.deleteFolder(folderId);
        return new Response(null, { status: 204 });
      }
    }

    if (parts[0] === "flow" && parts[1] === "projects" && parts.length === 2) {
      if (verb === "GET") {
        return ok(
          await browserFlowStore.getUserProjects(
            num(query.get("page"), 1),
            num(query.get("limit"), 20),
            query.get("folder_id") ?? undefined,
          ),
        );
      }
      if (verb === "POST") {
        const payload = jsonBody();
        return ok(
          await browserFlowStore.createProject({
            name: typeof payload.name === "string" ? payload.name : "未命名项目",
            description: typeof payload.description === "string" ? payload.description : undefined,
            folder_id: typeof payload.folder_id === "string" ? payload.folder_id : undefined,
          }),
          201,
        );
      }
    }

    if (parts[0] === "flow" && parts[1] === "projects" && parts[2]) {
      const projectId = parts[2];
      const action = parts[3];
      if (!action && verb === "GET") return ok(await browserFlowStore.getProject(projectId));
      if (!action && verb === "PUT") {
        const payload = jsonBody();
        const viewport = payload.viewport;
        return ok(
          await browserFlowStore.updateProject(projectId, {
            name: typeof payload.name === "string" ? payload.name : undefined,
            description: typeof payload.description === "string" ? payload.description : undefined,
            cover_url: typeof payload.cover_url === "string" ? payload.cover_url : undefined,
            folder_id:
              payload.folder_id === null || typeof payload.folder_id === "string" ? payload.folder_id : undefined,
            viewport:
              viewport && typeof viewport === "object"
                ? (viewport as { x: number; y: number; zoom: number })
                : undefined,
          }),
        );
      }
      if (!action && verb === "DELETE") {
        await browserFlowStore.deleteProject(projectId);
        return new Response(null, { status: 204 });
      }
      if (action === "nodes" && verb === "GET") return ok(await browserFlowStore.listNodes(projectId));
      if (action === "access" && verb === "GET") {
        return ok({ canOpen: await browserFlowStore.canOpen(projectId) });
      }
      if ((action === "mutations" || action === "operations") && verb === "POST") {
        const payload = jsonBody();
        const batchId = typeof payload.batchId === "string" ? payload.batchId : "batch";
        const commands = Array.isArray(payload.commands)
          ? payload.commands.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
          : [];
        const result = await browserFlowStore.applyCommands(action, projectId, batchId, commands);
        return ok(applied(result, batchId));
      }
    }

    if (parts[0] === "generation-history" && parts.length === 1 && verb === "GET") {
      return ok(
        await browserFlowStore.listGenerationHistory({
          fileType: query.get("fileType") || undefined,
          projectId: query.get("projectId") || undefined,
          page: num(query.get("page"), 1),
          limit: num(query.get("limit"), 24),
        }),
      );
    }

    if (parts[0] === "assets" && parts[1] === "tags" && verb === "GET") return ok([]);

    if (parts[0] === "assets" && parts.length === 1) {
      if (verb === "GET") {
        return ok(
          await browserFlowStore.listAssets(
            query.get("fileType") ?? undefined,
            num(query.get("page"), 1),
            num(query.get("limit"), 20),
          ),
        );
      }
      if (verb === "POST") {
        const payload = jsonBody();
        const textOf = (key: string) => (typeof payload[key] === "string" ? payload[key] : undefined);
        return ok(
          await browserFlowStore.createAsset({
            fileName: String(payload.fileName || payload.file_name || "file.bin"),
            ossUrl: String(payload.ossUrl || payload.oss_url || ""),
            fileSize: Number(payload.fileSize ?? payload.file_size ?? 0),
            taskId: textOf("taskId") || textOf("task_id"),
            projectId: textOf("projectId") || textOf("project_id"),
            metadata: {
              width: payload.width,
              height: payload.height,
              duration: payload.duration,
              fileType: payload.fileType || payload.file_type,
              title: payload.title,
              sourceNodeType: payload.sourceNodeType || payload.source_node_type,
              prompt: payload.prompt,
              provider: payload.provider,
              generationMode: payload.generationMode || payload.generation_mode,
              aspectRatio: payload.aspectRatio || payload.aspect_ratio,
              resolution: payload.resolution,
              inputAssetIds: payload.inputAssetIds || payload.input_asset_ids,
              draftStage: payload.draftStage || payload.draft_stage,
            },
          }),
          201,
        );
      }
    }

    if (parts[0] === "assets" && parts[1]) {
      if (verb === "GET") return ok(await browserFlowStore.getAsset(parts[1]));
      if (verb === "PUT") {
        const payload = jsonBody();
        return ok(
          await browserFlowStore.updateAsset(parts[1], typeof payload.title === "string" ? payload.title : undefined),
        );
      }
      if (verb === "DELETE") {
        await browserFlowStore.deleteAsset(parts[1]);
        return new Response(null, { status: 204 });
      }
    }

    if (parts[0] === "subjects" && parts.length === 1) {
      if (verb === "GET") {
        return ok(await browserFlowStore.listSubjects(query.get("category") || undefined));
      }
      if (verb === "POST") {
        return ok(await browserFlowStore.createSubject(readSubjectWrite(jsonBody())), 201);
      }
    }

    if (parts[0] === "workflow-snippets" && parts.length === 1) {
      if (verb === "GET") {
        return ok(
          await listLocalWorkflowSnippets({
            page: num(query.get("page"), 1),
            pageSize: num(query.get("pageSize"), 20),
            keyword: query.get("keyword") || undefined,
          }),
        );
      }
      if (verb === "POST") {
        const payload = jsonBody();
        const snapshot =
          payload.snapshot && typeof payload.snapshot === "object" && !Array.isArray(payload.snapshot)
            ? (payload.snapshot as Record<string, unknown>)
            : null;
        if (!snapshot) return fail(422, "工作流内容为空");
        return ok(
          await createLocalWorkflowSnippet({
            name: typeof payload.name === "string" ? payload.name : "",
            description: typeof payload.description === "string" ? payload.description : null,
            cover_url: typeof payload.cover_url === "string" ? payload.cover_url : null,
            visibility: typeof payload.visibility === "string" ? payload.visibility : "private",
            snapshot,
          }),
          201,
        );
      }
    }

    if (parts[0] === "workflow-snippets" && parts[1]) {
      if (verb === "GET") return ok(await getLocalWorkflowSnippet(parts[1]));
      if (verb === "PUT") {
        const payload = jsonBody();
        const snapshot =
          payload.snapshot && typeof payload.snapshot === "object" && !Array.isArray(payload.snapshot)
            ? (payload.snapshot as Record<string, unknown>)
            : null;
        if (!snapshot) return fail(422, "工作流内容为空");
        return ok(
          await updateLocalWorkflowSnippet(parts[1], {
            version: typeof payload.version === "number" ? payload.version : Number(payload.version),
            name: typeof payload.name === "string" ? payload.name : "",
            description: typeof payload.description === "string" ? payload.description : null,
            cover_url: typeof payload.cover_url === "string" ? payload.cover_url : null,
            snapshot,
          }),
        );
      }
    }

    if (parts[0] === "subjects" && parts[1]) {
      if (verb === "GET") return ok(await browserFlowStore.getSubject(parts[1]));
      if (verb === "PUT") return ok(await browserFlowStore.updateSubject(parts[1], readSubjectWrite(jsonBody())));
      if (verb === "DELETE") {
        await browserFlowStore.deleteSubject(parts[1]);
        return new Response(null, { status: 204 });
      }
    }

    return null;
  } catch (error) {
    if (error instanceof IdbNotFoundError) return fail(404, error.message);
    if (error instanceof IdbCommandError) return fail(422, error.message, error.flowCode);
    const message = error instanceof Error ? error.message : "请求失败";
    return fail(500, message);
  }
}
