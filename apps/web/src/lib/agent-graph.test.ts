import assert from "node:assert/strict";
import test from "node:test";
import {
  checkEdit,
  describeGraph,
  editSchema,
  replacementLinks,
} from "./agent-graph.ts";

const graph = describeGraph(
  [
    {
      id: "a",
      type: "textNode",
      data: { result: "晨光", provider: "private" },
    },
    {
      id: "b",
      type: "imageNode",
      selected: true,
      data: { result: "signed-url", prompt: "咖啡" },
    },
  ],
  [{ source: "a", target: "b" }],
);
const plan = editSchema.parse({
  create: [{ id: "new_v", type: "videoNode", name: "成片", content: "推镜" }],
  update: [{ id: "a", content: "黄昏" }],
  connect: [{ source: "b", target: "new_v" }],
});
test("graph exposes summaries and selection, never media or provider config", () => {
  assert.equal(graph.nodes[0].id, "b");
  assert.doesNotMatch(JSON.stringify(graph), /private|signed-url/);
  checkEdit(graph, plan);
});
test("reject missing, duplicate and cyclic links before applying any command", () => {
  for (const [source, target] of [
    ["new_v", "a"],
    ["b", "b"],
    ["a", "b"],
    ["unknown", "a"],
  ]) {
    assert.throws(() =>
      checkEdit(graph, {
        ...plan,
        connect: [...plan.connect, { source, target }],
      }),
    );
  }
  assert.throws(() =>
    checkEdit(graph, { ...plan, update: [{ id: "gone", name: "x" }] }),
  );
  assert.throws(() =>
    checkEdit(graph, { ...plan, create: [...plan.create, ...plan.create] }),
  );
  assert.throws(() =>
    editSchema.parse({
      ...plan,
      create: [{ ...plan.create[0], type: "uploadNode" }],
    }),
  );
});

test("structure commands require exact endpoints, valid groups and compatible replacements", () => {
  const base = {
    ...graph,
    nodes: [
      ...graph.nodes,
      { ...graph.nodes[0], id: "c", type: "imageNode" },
      { ...graph.nodes[0], id: "g", type: "groupNode" },
    ],
  };
  const op = (action: string, ids: string[]) =>
    checkEdit(
      base,
      editSchema.parse({
        create: [],
        update: [],
        connect: [],
        operation: { action, ids },
      }),
    );
  op("layout", []);
  op("regroup", ["a", "b"]);
  op("disconnect", ["a", "b"]);
  op("run", ["g"]);
  op("retry", ["b"]);
  op("replace", ["b", "c"]);
  assert.throws(() => op("run", ["a"]));
  assert.throws(() => op("delete", ["g"]));
  assert.throws(() => op("delete", []));
  assert.throws(() => op("replace", ["a", "b"]));
  assert.throws(() => op("disconnect", ["b", "a"]));
  assert.throws(() => op("retry", ["g"]));
  assert.throws(() => op("retry", ["a", "a"]));
  assert.throws(() => op("regroup", ["a"]));
  assert.throws(() => op("layout", ["gone"]));
});
test("replacement collapses duplicate edges and rejects an indirect cycle", () => {
  const nodes = ["a", "b", "c", "d"].map((id) => ({
    ...graph.nodes[0],
    id,
    type: "imageNode",
  }));
  const links = (pairs: string[]) =>
    pairs.map((pair) => ({ source: pair[0], target: pair[1] }));
  const original = {
    nodes,
    edges: links(["ab", "ac", "bc", "bd"]),
    omitted: 0,
  };
  assert.deepEqual(replacementLinks(original, "b", "c"), links(["cd"]));
  assert.throws(
    () =>
      replacementLinks({ ...original, edges: links(["ba", "ac"]) }, "b", "c"),
    /循环/,
  );
});
