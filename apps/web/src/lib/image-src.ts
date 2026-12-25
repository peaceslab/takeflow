"use client";

export function downloadImage(src: string, name?: string) {
  if (!src) return;
  const link = document.createElement("a");
  link.href = src;
  link.download = name || `takeflow-${Date.now()}.png`;
  link.rel = "noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}
