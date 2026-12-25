import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { localFileResponse, parseByteRange } from "./local-file-range.ts";

describe("parseByteRange", () => {
  it("reads a closed range and an open-ended range", () => {
    assert.deepEqual(parseByteRange("bytes=0-1", 10), { start: 0, end: 1 });
    assert.deepEqual(parseByteRange("bytes=4-", 10), { start: 4, end: 9 });
    assert.deepEqual(parseByteRange("bytes=-3", 10), { start: 7, end: 9 });
  });

  it("rejects a range past the end of the file", () => {
    assert.equal(parseByteRange("bytes=10-12", 10), "invalid");
  });
});

describe("localFileResponse", () => {
  it("returns 206 for a range request", async () => {
    const blob = new Blob(["abcdefghij"], { type: "video/mp4" });
    const response = localFileResponse(blob, "video/mp4", "bytes=2-5", "GET");
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("Content-Range"), "bytes 2-5/10");
    assert.equal(response.headers.get("Accept-Ranges"), "bytes");
    assert.equal(await response.text(), "cdef");
  });
});
