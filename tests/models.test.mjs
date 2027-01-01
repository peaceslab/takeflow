import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  resolveVideoSpec,
  rulesFor,
  modesFor,
  allowedResolutions,
  videoConstraintError,
  suggestVideoLimits,
  token75Limits,
} from "../packages/models/dist/index.js";
import { videoCapabilities } from "../packages/react/dist/core.js";

test("the former Studio snapshot keeps all known resolutions, durations and billing units", () => {
  const fixture = JSON.parse(
    readFileSync("apps/web/src/lib/token75-video.json", "utf8"),
  );
  assert.equal(Object.keys(fixture).length, 85);
  for (const [id, expected] of Object.entries(fixture)) {
    const spec = resolveVideoSpec({ channel: "token75", id });
    for (const field of ["resolutions", "durations", "billing"])
      if (expected[field])
        assert.deepEqual(spec.limits[field], expected[field], id);
  }
});
test("react compatibility and models both enforce negative reference markers", () => {
  for (const id of [
    "sd-2.5-no-video",
    "happywan-480-fixed-novideo",
    "wan3.0_no_video",
  ]) {
    assert(!videoCapabilities(id).modes.some((m) => m.supportsVideoReference));
    assert.match(
      videoConstraintError(resolveVideoSpec({ id }), { videoCount: 1 }),
      /不支持参考视频/,
    );
  }
  assert(
    !videoCapabilities("seedance-2.5-noaudio").modes.some(
      (m) => m.supportsAudioReference,
    ),
  );
  const spec = resolveVideoSpec({ id: "sd-2.5", title: "仅文生" });
  assert.deepEqual(
    modesFor(spec).map((m) => m.value),
    ["text-to-video"],
  );
  assert.match(videoConstraintError(spec, { imageCount: 1 }), /不支持参考图片/);
});
test("manual limits are scoped per field to the selected channel and model", () => {
  const context = {
    channel: "token75",
    id: "sd-2.0-720-900",
    catalog: { maxImages: 8, billing: "request" },
    overrides: { durations: [30] },
  };
  const a = resolveVideoSpec(context);
  assert.equal(a.sources.durations, "manual");
  assert.equal(a.sources.billing, "catalog");
  assert.equal(a.sources.resolutions, "snapshot");
  assert.deepEqual(a.durations, [30]);
  assert.deepEqual(
    resolveVideoSpec({ id: context.id, channel: "token75" }).durations,
    [15],
  );
  assert.equal(
    resolveVideoSpec({ id: context.id, channel: "other" }).billing,
    undefined,
  );
});
test("changing resolution limits duration, reference video, audio, and sound jointly", () => {
  const spec = resolveVideoSpec({
    id: "sd-2.5",
    overrides: {
      resolutions: ["480p", "1080p"],
      durations: [5, 10, 30],
      byResolution: {
        "480p": { maxVideos: 2, maxAudios: 1, sound: true },
        "1080P": { durations: [5], maxVideos: 0, maxAudios: 0, sound: false },
      },
    },
  });
  assert.deepEqual(allowedResolutions(spec, { videoCount: 1 }), ["480p"]);
  assert.deepEqual(rulesFor(spec, "1080p").durations, [5]);
  assert.equal(
    videoConstraintError(spec, {
      resolution: "480p",
      duration: 30,
      videoCount: 2,
      hasSound: true,
    }),
    undefined,
  );
  for (const bad of [
    { duration: 30 },
    { videoCount: 1 },
    { audioCount: 1 },
    { hasSound: true },
  ])
    assert(videoConstraintError(spec, { resolution: "1080p", ...bad }));
  assert(
    !modesFor(spec, "1080p").some(
      (m) => m.supportsAudioReference || m.supportsVideoReference,
    ),
  );
});
test("pricing and usage examples cannot silently lock time or trigger new generation", () => {
  const row = token75Limits({
    id: "happywan-480-fixed-novideo",
    description: "按次收费 4 ~ 45s",
  });
  assert.equal(row.billing, "request");
  assert.equal(row.durations.length, 42);
  assert.equal(row.maxVideos, 0);
  assert.deepEqual(suggestVideoLimits("model only supports 480p"), {
    resolutions: ["480p"],
  });
  assert.deepEqual(suggestVideoLimits("duration must be 30 seconds"), {
    durations: [30],
  });
  for (const msg of [
    "timeout",
    "401 only supports 480p",
    "500 only supports 720p",
    "only supports 480p or 720p",
    "rate limit",
    "insufficient balance",
    "最长 30 秒",
  ])
    assert.equal(suggestVideoLimits(msg), undefined);
});

test("estimates require an explicit matching unit and use integer micro-units", async () => {
  const { estimateVideoCost } =
    await import("../packages/models/dist/index.js");
  const price = { unit: "second", currency: "CNY", micros: 100000 };
  assert.equal(
    estimateVideoCost({ billing: "second", price }, 3),
    "预估 0.3 CNY",
  );
  assert.equal(estimateVideoCost({ billing: "token", price }, 3), undefined);
  assert.equal(
    estimateVideoCost(
      { billing: "request", price: { ...price, unit: "request" } },
      30,
      2,
    ),
    "预估 0.2 CNY",
  );
});

test("Token75 snapshot keeps SKU identity, exact invoice units and valid selections", () => {
  const ids = Object.keys(
    JSON.parse(readFileSync("apps/web/src/lib/token75-video.json", "utf8")),
  );
  const units = { second: 0, request: 0, token: 0 };
  for (const id of ids) {
    const spec = resolveVideoSpec({
      channel: "token75",
      protocol: "token75-video",
      id,
    });
    assert.equal(spec.id, id);
    assert.ok(Object.hasOwn(units, spec.billing), id);
    units[spec.billing]++;
    if (/novideo/i.test(id))
      assert.match(
        videoConstraintError(spec, { videoCount: 1 }),
        /不支持参考视频/,
        id,
      );
    for (const resolution of spec.resolutions) {
      for (const duration of rulesFor(spec, resolution).durations)
        assert.equal(
          videoConstraintError(spec, { resolution, duration }),
          undefined,
          id,
        );
    }
  }
  assert.deepEqual(units, { second: 75, request: 6, token: 4 });
});
test("provider requirements restrict frames and durations without changing the requested model", () => {
  const i2v = resolveVideoSpec({ channel: "dashscope", id: "wan2.6-i2v" });
  assert.ok(videoConstraintError(i2v, {}));
  assert.equal(videoConstraintError(i2v, { imageCount: 1 }), undefined);
  assert.ok(videoConstraintError(i2v, { imageCount: 2 }));
  const r2v = resolveVideoSpec({ channel: "dashscope", id: "wan2.6-r2v" });
  assert.ok(videoConstraintError(r2v, { imageCount: 4, videoCount: 2 }));
  assert.ok(videoConstraintError(r2v, { imageCount: 1, duration: 11 }));
  const thirty = resolveVideoSpec({ id: "custom-480p-30s-按次" });
  assert.deepEqual(thirty.durations, [30]);
  assert.equal(thirty.billing, "request");
  assert.deepEqual(
    resolveVideoSpec({ id: "happywan-1080-fixed-novideo" }).resolutions,
    ["1080p"],
  );
});

test("fixed resolution and per-request special models omit duration and lock resolution", () => {
  const sd720 = resolveVideoSpec({ channel: "token75", id: "sd-2.5-720p" });
  assert.deepEqual(sd720.resolutions, ["720p"]);
  assert.equal(sd720.isResolutionLocked, true);

  const fixed = resolveVideoSpec({ channel: "token75", id: "sd-2.5-480-fixed" });
  assert.equal(fixed.billing, "request");
  assert.equal(fixed.omitDuration, true);
  assert.equal(videoConstraintError(fixed, { resolution: "480p" }), undefined);
  assert.equal(videoConstraintError(fixed, { resolution: "480p", duration: 5 }), undefined);

  const happy1080 = resolveVideoSpec({ channel: "token75", id: "happywan-1080-fixed-novideo" });
  assert.deepEqual(happy1080.resolutions, ["1080p"]);
  assert.equal(happy1080.isResolutionLocked, true);
  assert.equal(happy1080.omitDuration, true);
});
