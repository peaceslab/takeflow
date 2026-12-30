import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanLimits,
  durationList,
  inferLimits,
  token75Limits,
} from "@takeflow/models";

test("resolution and seconds are independent SKU constraints", () => {
  assert.deepEqual(inferLimits("video-480P-30s"), {
    resolutions: ["480p"],
    durations: [30],
  });
  assert.deepEqual(inferLimits("视频（仅支持30秒） 720P"), {
    resolutions: ["720p"],
    durations: [30],
  });
  assert.deepEqual(inferLimits("video-2.5-260628"), {});
  assert.deepEqual(
    inferLimits("按次收费 最高 720p 最长 30s").durations,
    undefined,
  );
  assert.deepEqual(inferLimits("video-fixed"), {});
  assert.deepEqual(inferLimits("最高 720p 最长 30s"), {});
});
test("Token75 billing units are not duration constraints", () => {
  const perCall = token75Limits({
    id: "sd-2.5-480-fixed",
    description: "按次收费，4 ~ 30s，480p",
  });
  assert.equal(perCall.billing, "request");
  assert.deepEqual(perCall.resolutions, ["480p"]);
  assert.deepEqual(perCall.durations, durationList("4-30"));
  const fixed = token75Limits({
    id: "sd-2.0-720-900",
    second: true,
    description: "固定15秒，720P画质",
  });
  assert.deepEqual(fixed, {
    resolutions: ["720p"],
    durations: [15],
    billing: "second",
  });
  assert.deepEqual(
    token75Limits({
      id: "muse-video-2.0",
      description: "固定 720p 输出，建议生成30S内",
    }),
    { resolutions: ["720p"] },
  );
});
test("manual duration ranges keep only valid supported choices", () => {
  assert.deepEqual(durationList("30"), [30]);
  assert.deepEqual(durationList("5, 8-10，15"), [5, 8, 9, 10, 15]);
  assert.deepEqual(durationList("4-99999999"), []);
  assert.deepEqual(
    cleanLimits({
      durations: [0, 30, 30],
      resolutions: ["480P", "invalid"],
      billing: "unverified",
    }),
    { durations: [30], resolutions: ["480p"] },
  );
});
