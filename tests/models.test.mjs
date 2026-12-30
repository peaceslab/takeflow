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
