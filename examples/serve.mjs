import { bundle } from "./build.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const names = process.argv[2]
  ? [process.argv[2]]
  : ["react-basic", "custom-platform", "vanilla-embed"];
for (const name of names) await bundle(name);
createServer((req, res) => {
  const segments = new URL(req.url, "http://localhost").pathname
    .split("/")
    .filter(Boolean);
  const name = names.includes(segments[0]) ? segments.shift() : names[0];
  const file = segments[0] || "index.html";
  if (
    !["app.js", "index.html", "elements.js"].includes(file) ||
    (file === "elements.js" && name !== "vanilla-embed")
  ) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    "Content-Type",
    file.endsWith("js") ? "text/javascript" : "text/html",
  );
  res.end(
    readFileSync(new URL("./" + name + "/dist/" + file, import.meta.url)),
  );
}).listen(3480, "127.0.0.1", () => console.log("http://127.0.0.1:3480"));
