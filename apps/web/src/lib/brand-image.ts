import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement } from "react";
import { ImageResponse } from "next/og";

// Apple touch icons and model reference images need raster data.
export async function brandImage(asset: "logo" | "icon", size: number) {
  const svg = await readFile(join(process.cwd(), "public", "takeflow-" + asset + ".svg"));
  const src = "data:image/svg+xml;base64," + svg.toString("base64");
  return new ImageResponse(createElement("img", { src, width: size, height: size, alt: "" }), {
    width: size,
    height: size,
  });
}
