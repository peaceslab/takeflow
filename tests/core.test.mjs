import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  createTakeFlow,
  fromStudioSnapshot,
  migrateProject,
  validateProject,
  exportProject,
  importProject,
  parametersFor,
} from "../packages/react/dist/core.js";
import { createHttpAdapter } from "../packages/react/dist/adapters.js";
const model = {
  id: "img",
  name: "test",
  providerId: "one",
  kind: "image",
  capabilities: {},
};
function repo() {
  let saved = createProject();
  return {
    current: () => saved,
    loadProject: async () => structuredClone(saved),
    saveProject: async (d) => {
      assert.equal(d.revision, saved.revision);
      saved = structuredClone({ ...d, revision: d.revision + 1 });
      return saved.revision;
    },
  };
}
async function setup(generation, projects = repo()) {
  const api = createTakeFlow({
    strictHost: true,
    adapters: { projects, generation },
  });
  await api.projects.open(projects.current().id);
  return api;
}
test("immutable migration and unknown extensions", () => {
  const d = fromStudioSnapshot({
    project: { id: "board", name: "old" },
    nodes: [
      {
        id: "a",
        position_x: 0,
        position_y: 0,
        type: "vendor:new",
        metadata: { assetId: "foo" },
      },
    ],
    edges: [],
    assets: [{ id: "foo", name: "portrait", kind: "image" }],
    workflowSnippets: [{ version: 7 }],
  });
  const v0 = { ...d, schemaVersion: 0 };
  const copy = importProject(exportProject(migrateProject(v0)));
  assert.notEqual(copy.id, d.id);
  assert.equal(copy.nodes[0].data.assetId, copy.assets[0].id);
  assert.deepEqual(copy.extensions, d.extensions);
  assert.equal(v0.schemaVersion, 0);
});
test("reject corrupt imports and credential fields", () => {
  for (const patch of [
    { metadata: { apiKey: "dummy" } },
    { schemaVersion: 5 },
    { edges: [{ id: "bad", target: "unknown", source: "x" }] },
    { metadata: JSON.parse('{"__proto__":{}}') },
  ])
    assert.throws(() => validateProject({ ...createProject(), ...patch }));
});
test("strict host never accesses IDB", async () => {
  const api = createTakeFlow({ strictHost: true });
  await assert.rejects(api.projects.open("abc"), /PROJECTS_UNAVAILABLE/);
  assert.equal(api.adapters.assets, undefined);
});
test("history, events, duplicate listener, and isolation", async () => {
  const a = await setup(),
    b = await setup();
  let count = 0;
  const fn = () => count++;
  const off = a.on("node:created", fn);
  a.on("node:created", fn);
  a.nodes.add();
  off();
  a.nodes.add();
  a.history.undo();
  assert.equal(a.snapshot().doc.nodes.length, 1);
  a.history.redo();
  assert.equal(a.snapshot().doc.nodes.length, 2);
  assert.equal(count, 1);
  assert.equal(b.snapshot().doc.nodes.length, 0);
  a.destroy();
  b.destroy();
});
test("persist before submit, same-node exclusion and concurrent nodes", async () => {
  const projects = repo(),
    calls = new Set();
  const api = await setup(
    {
      async submit(r) {
        assert(
          projects
            .current()
            .jobs.some((j) => j.idempotencyKey === r.idempotencyKey),
        );
        calls.add(r.idempotencyKey);
        return { id: r.nodeId, status: "succeeded", text: "done" };
      },
    },
    projects,
  );
  const x = api.nodes.add(),
    y = api.nodes.add();
  await Promise.all([
    api.generation.generate(x, model),
    assert.rejects(api.generation.generate(x, model), /TASK_ACTIVE/),
    api.generation.generate(y, model),
  ]);
  assert.equal(calls.size, 2);
  assert.equal(projects.current().jobs.length, 0);
  assert(projects.current().nodes.every((n) => n.data.result === "done"));
  api.destroy();
});
test("lost submit response resumes by original channel without another POST", async () => {
  const projects = repo();
  let calls = 0;
  const generation = {
    async submit() {
      calls++;
      throw Error("offline");
    },
    async getTask(ref) {
      assert.equal(ref.providerId, "one");
      return { id: "remote", status: "succeeded", text: "restored" };
    },
  };
  const first = await setup(generation, projects);
  await assert.rejects(
    first.generation.generate(first.nodes.add(), model),
    /offline/,
  );
  first.destroy();
  const second = await setup(generation, projects);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(projects.current().nodes[0].data.result, "restored");
  assert.equal(calls, 1);
  second.destroy();
});
test("stream, parameter constraints and retry after terminal failure", async () => {
  const m = {
    ...model,
    capabilities: { stream: true },
    parameters: {
      properties: {
        size: { type: "integer", minimum: 2, maximum: 5, default: 4 },
      },
    },
  };
  assert.throws(() => parametersFor(m, { size: 1 }));
  let attempts = 0;
  const api = await setup({
    async *stream(r) {
      assert.equal(r.parameters.size, 4);
      yield { id: "a", status: "running" };
      yield { id: "a", status: ++attempts === 1 ? "failed" : "succeeded" };
    },
  });
  const id = api.nodes.add();
  await api.generation.generate(id, m);
  await api.generation.generate(id, m);
  assert.equal(attempts, 2);
  api.destroy();
});
test("HTTP auth is per-request, credentials stay out of document", async (t) => {
  const result = { id: "receipt", status: "queued" };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/host/tasks");
    assert.equal(init.headers.Authorization, "Bearer example");
    assert.equal(init.headers["Idempotency-Key"], "k");
    assert(!init.body.includes("example"));
    return Response.json(result);
  });
  const a = createHttpAdapter({
    baseUrl: "/host/",
    getAccessToken: async () => "example",
  });
  assert.deepEqual(await a.generation.submit({ idempotencyKey: "k" }), result);
});
test("1000 nodes round trip", () => {
  const d = createProject();
  d.nodes = Array.from({ length: 1000 }, (_, i) => ({
    id: "n" + i,
    type: "textNode",
    position: { x: i, y: 1 },
    data: {},
  }));
  assert.deepEqual(importProject(exportProject(d)).nodes, d.nodes);
});

test("no external submission on failed durable intent", async () => {
  const projects = repo();
  let calls = 0;
  projects.saveProject = async () => {
    throw Error("storage");
  };
  const api = await setup({ submit: async () => calls++ }, projects);
  await assert.rejects(
    api.generation.generate(api.nodes.add(), model),
    /storage/,
  );
  assert.equal(calls, 0);
  assert.deepEqual(api.snapshot().doc.jobs, []);
  api.destroy();
});
test("aborting private polling releases subscription", async () => {
  let release = 0;
  const api = await setup({
    submit: async () => ({ id: "x", status: "running" }),
    subscribe: () => () => release++,
  });
  const pending = api.generation.generate(api.nodes.add(), model);
  await new Promise((resolve) => setImmediate(resolve));
  api.destroy();
  await pending;
  assert.equal(release, 1);
});
test("read-only rejects edit operations", async () => {
  const projects = repo();
  const api = createTakeFlow({
    adapters: { projects },
    features: { readOnly: true },
  });
  await api.projects.open(projects.current().id);
  assert.throws(() => api.nodes.add(), /READ_ONLY/);
  await assert.rejects(api.projects.create(), /READ_ONLY/);
  api.destroy();
});
test("cancel via receipt, wait for terminal state", async () => {
  let cancelled = false;
  const api = await setup({
    submit: async () => ({ id: "x", status: "running" }),
    cancel: async (ref) => {
      assert.equal(ref.taskId, "x");
      cancelled = true;
    },
    getTask: async () => ({
      id: "x",
      status: cancelled ? "cancelled" : "running",
    }),
  });
  const id = api.nodes.add();
  const pending = api.generation.generate(id, model);
  await new Promise((resolve) => setImmediate(resolve));
  await api.generation.cancel(api.snapshot().doc.jobs[0]);
  await pending;
  assert.equal(api.generation.get(id).status, "cancelled");
  assert.equal(api.snapshot().doc.jobs.length, 0);
  api.destroy();
});
