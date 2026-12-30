import { createLocalAdapters } from "@takeflow/react";
export const logo =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="14" fill="#5741ed"/><path d="M9 33L24 9l15 24H27l-3-6-4 6Z" fill="white"/></svg>',
  );
const local = createLocalAdapters("designer", "prism");
export const channel = () => localStorage.getItem("prism-channel") || "Aurora";
export function switchChannel(name) {
  localStorage.setItem("prism-channel", name);
  window.dispatchEvent(new Event("prism-channel"));
}
const models = {
  async channels() {
    return {
      current: channel(),
      items: ["Aurora", "Lumen"].map((id) => ({ id, name: id })),
    };
  },
  async list() {
    return [
      {
        providerId: channel(),
        id: "poster",
        kind: "image",
        name: channel() + " Poster",
        capabilities: { image: true, maxReferences: 4 },
        parameters: {
          type: "object",
          properties: {
            palette: {
              title: "配色",
              type: "string",
              enum: ["Indigo", "Coral"],
              default: "Indigo",
            },
          },
        },
      },
    ];
  },
  subscribe(fn) {
    window.addEventListener("prism-channel", fn);
    return () => window.removeEventListener("prism-channel", fn);
  },
};
const sample = { id: "mark", kind: "image", name: "Prism 标志" };
export const assets = {
  ...local.assets,
  async list(q) {
    const page = await local.assets.list(q);
    return { ...page, items: [sample, ...page.items] };
  },
  async resolve(id) {
    if (id === "mark") return logo;
    if (!id.startsWith("poster-")) return local.assets.resolve(id);
    const coral = id.endsWith("Coral");
    return (
      "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="' +
          (coral ? "#e56350" : "#4731ac") +
          '"/><circle cx="160" cy="86" r="60" fill="#ffd596"/><path d="M0 200L140 70 320 200" fill="#211d48"/></svg>',
      )
    );
  },
};
const subjects = {
  async list() {
    return {
      items: [
        {
          id: "studio",
          name: "摄影棚",
          kind: "scene",
          description: "影棚柔光",
          images: ["mark"],
        },
      ],
    };
  },
};
function receipt(r) {
  return "prism:" + r.providerId + ":" + r.idempotencyKey;
}
const generation = {
  async submit(r) {
    const key = receipt(r);
    if (!localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify({
          end: Date.now() + 3500,
          palette: r.parameters.palette,
          name: r.prompt || "新海报",
        }),
      );
    return { id: r.idempotencyKey, status: "queued" };
  },
  async getTask(r) {
    const row = JSON.parse(localStorage.getItem(receipt(r)));
    if (!row) throw Error("Missing receipt");
    const id = r.idempotencyKey;
    if (row.cancelled) return { id, status: "cancelled" };
    if (Date.now() < row.end) return { id, status: "running", progress: 50 };
    return {
      id,
      status: "succeeded",
      asset: {
        id: "poster-" + id + "-" + row.palette,
        kind: "image",
        name: row.name,
      },
    };
  },
  async cancel(r) {
    localStorage.setItem(receipt(r), JSON.stringify({ cancelled: true }));
  },
};
export const config = {
  brand: { name: "Prism", logo },
  theme: { library: "light", editor: "dark", tokens: { accent: "#6249ee" } },
  features: { settings: false },
  strictHost: true,
  adapters: { models, assets, subjects, generation, projects: local.projects },
};
