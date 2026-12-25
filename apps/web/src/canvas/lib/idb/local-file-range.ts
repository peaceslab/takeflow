/** 本地文件按字节分段返回，供播放器拖进度和边下边播。 */

export type ByteRange = { start: number; end: number };

export function parseByteRange(header: string | null, size: number): ByteRange | "invalid" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec((header || "").trim());
  if (!match || (!match[1] && !match[2])) return null;

  let start: number;
  let end: number;
  if (match[1]) {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  } else {
    start = Math.max(size - Number(match[2]), 0);
    end = size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return "invalid";
  }
  return { start, end };
}

export function localFileResponse(
  blob: Blob,
  contentType: string,
  rangeHeader: string | null,
  method: string,
): Response {
  const headers = {
    "Content-Type": contentType || blob.type || "application/octet-stream",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Accept-Ranges": "bytes",
  };

  if (method === "HEAD") {
    return new Response(null, {
      status: 200,
      headers: { ...headers, "Content-Length": String(blob.size) },
    });
  }

  const range = rangeHeader ? parseByteRange(rangeHeader, blob.size) : null;
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${blob.size}` },
    });
  }
  if (range) {
    return new Response(blob.slice(range.start, range.end + 1, blob.type), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${range.start}-${range.end}/${blob.size}`,
        "Content-Length": String(range.end - range.start + 1),
      },
    });
  }

  return new Response(blob, {
    status: 200,
    headers: { ...headers, "Content-Length": String(blob.size) },
  });
}
