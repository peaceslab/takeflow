import { test } from "node:test";
import assert from "node:assert/strict";
import {
  awsUriEncode,
  signAwsV4,
  presignS3Url,
  s3ObjectUrl,
  createS3StorageAdapter,
} from "../packages/react/dist/storage.js";

const EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

test("awsUriEncode follows the AWS unreserved set", () => {
  assert.equal(awsUriEncode("aA0-_.~"), "aA0-_.~");
  assert.equal(awsUriEncode("a b"), "a%20b");
  assert.equal(awsUriEncode("a/b"), "a%2Fb");
  assert.equal(awsUriEncode("a/b", false), "a/b");
  assert.equal(awsUriEncode("中"), "%E4%B8%AD");
  assert.equal(awsUriEncode("*"), "%2A");
});

test("signAwsV4 matches the AWS get-vanilla vector", async () => {
  const { signature, signedHeaders } = await signAwsV4({
    method: "GET",
    canonicalUri: "/",
    canonicalQuery: "",
    headers: {
      host: "example.amazonaws.com",
      "x-amz-date": "20150830T123600Z",
    },
    payloadHash: EMPTY_SHA256,
    accessKeyId: "AKIDEXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
    region: "us-east-1",
    service: "service",
    amzDate: "20150830T123600Z",
  });
  assert.equal(signedHeaders, "host;x-amz-date");
  assert.equal(
    signature,
    "5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
  );
});

test("signAwsV4 matches the AWS S3 GET object vector", async () => {
  const { authorization } = await signAwsV4({
    method: "GET",
    canonicalUri: "/test.txt",
    canonicalQuery: "",
    headers: {
      host: "examplebucket.s3.amazonaws.com",
      range: "bytes=0-9",
      "x-amz-content-sha256": EMPTY_SHA256,
      "x-amz-date": "20130524T000000Z",
    },
    payloadHash: EMPTY_SHA256,
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    region: "us-east-1",
    service: "s3",
    amzDate: "20130524T000000Z",
  });
  assert.equal(
    authorization,
    "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, " +
      "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, " +
      "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
  );
});

const config = {
  endpoint: "https://s3.us-east-1.amazonaws.com",
  region: "us-east-1",
  bucket: "demo",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  now: () => new Date("2013-05-24T00:00:00.000Z"),
};

test("presignS3Url is deterministic and carries the signature query", async () => {
  const url = await presignS3Url(config, {
    method: "PUT",
    key: "photos/a b.png",
    expiresIn: 600,
  });
  assert.match(
    url,
    /^https:\/\/demo\.s3\.us-east-1\.amazonaws\.com\/photos\/a%20b\.png\?/,
  );
  assert.match(url, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
  assert.match(url, /X-Amz-Expires=600/);
  assert.match(url, /X-Amz-SignedHeaders=host/);
  assert.match(url, /X-Amz-Signature=[0-9a-f]{64}$/);
  assert.equal(
    url,
    await presignS3Url(config, {
      method: "PUT",
      key: "photos/a b.png",
      expiresIn: 600,
    }),
  );
});

test("s3ObjectUrl honours path style and public base", () => {
  assert.equal(
    s3ObjectUrl({ ...config, forcePathStyle: true }, "x/y.png"),
    "https://s3.us-east-1.amazonaws.com/demo/x/y.png",
  );
  assert.equal(
    s3ObjectUrl(
      { ...config, publicBaseUrl: "https://cdn.example.com/" },
      "x/y.png",
    ),
    "https://cdn.example.com/x/y.png",
  );
});

function s3(handler, extra = {}) {
  const calls = [];
  const adapter = createS3StorageAdapter({
    ...config,
    ...extra,
    fetch: (url, init = {}) => {
      calls.push({ url: String(url), init });
      return Promise.resolve(handler(String(url), init));
    },
  });
  return { adapter, calls };
}

test("S3 adapter PUT signs a payload hash under the prefix", async () => {
  const { adapter, calls } = s3(() => new Response(null, { status: 200 }), {
    prefix: "tf",
  });
  assert.equal(adapter.capabilities.signedUrl, true);
  assert.equal(adapter.capabilities.listable, true);
  await adapter.put("a.png", new Blob(["hi"], { type: "image/png" }));
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "https://demo.s3.us-east-1.amazonaws.com/tf/a.png",
  );
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.headers["content-type"], "image/png");
  assert.match(calls[0].init.headers.authorization, /^AWS4-HMAC-SHA256 /);
  assert.notEqual(calls[0].init.headers["x-amz-content-sha256"], EMPTY_SHA256);
});

test("S3 adapter HEAD maps 404 to null and parses metadata", async () => {
  const missing = s3(() => new Response(null, { status: 404 }));
  assert.equal(await missing.adapter.head("gone.png"), null);

  const found = s3(
    () =>
      new Response(null, {
        status: 200,
        headers: {
          "content-length": "42",
          "last-modified": "Fri, 24 May 2013 00:00:00 GMT",
        },
      }),
  );
  assert.deepEqual(await found.adapter.head("here.png"), {
    id: "here.png",
    size: 42,
    updatedAt: Date.parse("Fri, 24 May 2013 00:00:00 GMT"),
  });
});

test("S3 adapter LIST parses keys and strips the prefix", async () => {
  const xml = `<?xml version="1.0"?><ListBucketResult>
    <Contents><Key>tf/a.png</Key><Size>10</Size><LastModified>2013-05-24T00:00:00.000Z</LastModified></Contents>
    <Contents><Key>tf/b&amp;c.png</Key><Size>20</Size></Contents>
  </ListBucketResult>`;
  const { adapter, calls } = s3(() => new Response(xml, { status: 200 }), {
    prefix: "tf",
  });
  const rows = await adapter.list();
  assert.match(calls[0].url, /\?list-type=2&prefix=tf%2F$/);
  assert.deepEqual(
    rows.map((row) => row.id),
    ["a.png", "b&c.png"],
  );
  assert.equal(rows[0].size, 10);
  assert.equal(adapter.capabilities.transform, false);
});

test("lazy storage shares concurrent initialization and retries after failure", async () => {
  const { createLazyStorage } =
    await import("../packages/react/dist/storage.js");
  let calls = 0;
  const files = new Map();
  const storage = createLazyStorage(async () => {
    if (++calls === 1) throw new Error("offline");
    return {
      async get(id) {
        return files.get(id);
      },
      async put(id, blob) {
        files.set(id, blob);
      },
    };
  });
  assert.equal(calls, 0);
  await assert.rejects(storage.get("a"), /offline/);
  await Promise.all(["a", "b"].map((id) => storage.put(id, new Blob([id]))));
  assert.equal(await (await storage.get("b")).text(), "b");
  assert.equal(calls, 2);
});
