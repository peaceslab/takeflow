import assert from "node:assert/strict";
import test from "node:test";
import {
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
  videoCapabilities,
  videoMaxReferenceImages,
  videoModeHasInputKind,
} from "../../../../packages/react/src/video-capabilities.ts";

const values = (model: string) =>
  videoCapabilities(model).modes.map((mode) => mode.value);

test("family matrices resolve reference-image and video limits", () => {
  assert.equal(videoMaxReferenceImages("seedance-2.5"), 30);
  assert.equal(videoMaxReferenceImages("seedance-2.6"), 30);
  assert.equal(videoMaxReferenceImages("seedance-2.0"), 9);
  assert.equal(videoMaxReferenceImages("happywan-1.0"), 9);
  assert.equal(videoMaxReferenceImages("wan2.6-t2v"), 9);
  assert.equal(videoMaxReferenceImages("kling-v2-master"), 2);
  assert.equal(videoMaxReferenceImages("minimax-h3"), 9);
  // Seedance 1.x / Sora 走首尾帧，参考图上限被特判收紧。
  assert.equal(videoMaxReferenceImages("seedance-1.0"), 2);
  assert.equal(videoMaxReferenceImages("sora-2"), 1);
  // 未命中的模型落到通用矩阵。
  assert.equal(videoMaxReferenceImages("acme-ultra-video"), 9);
});

test("modes are derived from the family matrix", () => {
  assert.deepEqual(values("seedance-2.5"), [
    "text-to-video",
    "image-to-video",
    "multi-image-reference",
    "video-to-video",
  ]);
  // 参考图上限 <= 2 时没有多图模式。
  assert.deepEqual(values("kling-v2-master"), [
    "text-to-video",
    "image-to-video",
    "video-to-video",
  ]);
  // minimax-h3 不支持参考视频。
  assert.deepEqual(values("minimax-h3"), [
    "text-to-video",
    "image-to-video",
    "multi-image-reference",
  ]);
  // seedance-1 / sora 只有首帧或首尾帧。
  assert.deepEqual(values("seedance-1.0"), ["text-to-video", "image-to-video"]);
  assert.deepEqual(values("sora-2"), ["text-to-video", "image-to-video"]);
});

test("first/last-frame support follows the reference-image budget", () => {
  const sora = videoCapabilities("sora-2").modes.find(
    (mode) => mode.value === "image-to-video",
  );
  assert.equal(sora?.supportsFirstLastFrame, false);
  assert.equal(sora?.label, "首帧");

  const kling = videoCapabilities("kling-v2-master").modes.find(
    (mode) => mode.value === "image-to-video",
  );
  assert.equal(kling?.supportsFirstLastFrame, true);
  assert.equal(kling?.label, "首尾帧");
});

test("the reference-image slot budget tracks the model limit", () => {
  const refs = videoCapabilities("seedance-2.5").slots.find(
    (slot) => slot.id === "image.refs",
  );
  assert.equal(refs?.max, 30);
  const small = videoCapabilities("kling-v2-master").slots.find(
    (slot) => slot.id === "image.refs",
  );
  assert.equal(small?.max, 2);
});

test("videoModeHasInputKind reads the declared slots", () => {
  const firstLast = videoCapabilities("kling-v2-master").modes.find(
    (mode) => mode.value === "image-to-video",
  );
  assert.equal(videoModeHasInputKind(firstLast, "image"), true);
  assert.equal(videoModeHasInputKind(firstLast, "video"), false);
  assert.equal(videoModeHasInputKind(firstLast, "audio"), false);

  const reference = videoCapabilities("seedance-2.5").modes.find(
    (mode) => mode.value === "video-to-video",
  );
  assert.equal(videoModeHasInputKind(reference, "image"), true);
  assert.equal(videoModeHasInputKind(reference, "video"), true);
  assert.equal(videoModeHasInputKind(reference, "audio"), true);

  assert.equal(videoModeHasInputKind(undefined, "image"), false);
});

test("text-to-video rejects any reference material (fail-closed on images)", () => {
  const text = videoCapabilities("seedance-2.5").modes.find(
    (mode) => mode.value === "text-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(text, {
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
    }),
    true,
  );
  assert.equal(
    isVideoCapabilityModeCompatible(text, {
      imageCount: 1,
      videoCount: 0,
      audioCount: 0,
    }),
    false,
  );
});

test("image-to-video honours the first/last-frame rule", () => {
  const sora = videoCapabilities("sora-2").modes.find(
    (mode) => mode.value === "image-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(sora, {
      imageCount: 1,
      videoCount: 0,
      audioCount: 0,
    }),
    true,
  );
  assert.equal(
    isVideoCapabilityModeCompatible(sora, {
      imageCount: 2,
      videoCount: 0,
      audioCount: 0,
    }),
    false,
  );

  const kling = videoCapabilities("kling-v2-master").modes.find(
    (mode) => mode.value === "image-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(kling, {
      imageCount: 2,
      videoCount: 0,
      audioCount: 0,
    }),
    true,
  );
});

test("multi-image-reference needs an image, or audio when the model allows it", () => {
  const seedance = videoCapabilities("seedance-2.5").modes.find(
    (mode) => mode.value === "multi-image-reference",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(seedance, {
      imageCount: 1,
      videoCount: 0,
      audioCount: 0,
    }),
    true,
  );
  // 只有音频、没有图片时，靠音频参考撑起来。
  assert.equal(
    isVideoCapabilityModeCompatible(seedance, {
      imageCount: 0,
      videoCount: 0,
      audioCount: 1,
    }),
    true,
  );

  const minimax = videoCapabilities("minimax-h3").modes.find(
    (mode) => mode.value === "multi-image-reference",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(minimax, {
      imageCount: 0,
      videoCount: 0,
      audioCount: 1,
    }),
    false,
  );
});

test("audio references are gated by the model capability", () => {
  const seedance = videoCapabilities("seedance-2.5").modes.find(
    (mode) => mode.value === "video-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(seedance, {
      imageCount: 0,
      videoCount: 1,
      audioCount: 1,
    }),
    true,
  );

  const minimax = videoCapabilities("minimax-h3").modes.find(
    (mode) => mode.value === "image-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(minimax, {
      imageCount: 1,
      videoCount: 0,
      audioCount: 1,
    }),
    false,
  );
});

test("video-to-video needs at least one piece of reference material", () => {
  const reference = videoCapabilities("seedance-2.5").modes.find(
    (mode) => mode.value === "video-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(reference, {
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
    }),
    false,
  );
  // 只连图 / 只连音频也算参考生成。
  assert.equal(
    isVideoCapabilityModeCompatible(reference, {
      imageCount: 1,
      videoCount: 0,
      audioCount: 0,
    }),
    true,
  );
  assert.equal(
    isVideoCapabilityModeCompatible(reference, {
      imageCount: 0,
      videoCount: 1,
      audioCount: 0,
    }),
    true,
  );
});

test("modes without a video capability reject stray reference videos", () => {
  const text = videoCapabilities("seedance-2.5").modes.find(
    (mode) => mode.value === "text-to-video",
  )!;
  assert.equal(
    isVideoCapabilityModeCompatible(text, {
      imageCount: 0,
      videoCount: 1,
      audioCount: 0,
    }),
    false,
  );
});

test("pickCompatibleVideoCapabilityMode follows the material mix", () => {
  const modes = videoCapabilities("seedance-2.5").modes;
  assert.equal(
    pickCompatibleVideoCapabilityMode(modes, {
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
    }),
    "text-to-video",
  );
  assert.equal(
    pickCompatibleVideoCapabilityMode(modes, {
      imageCount: 1,
      videoCount: 0,
      audioCount: 0,
    }),
    "image-to-video",
  );
  // 两张图默认按首尾帧。
  assert.equal(
    pickCompatibleVideoCapabilityMode(modes, {
      imageCount: 2,
      videoCount: 0,
      audioCount: 0,
    }),
    "image-to-video",
  );
  // 有参考视频时默认参考生成。
  assert.equal(
    pickCompatibleVideoCapabilityMode(modes, {
      imageCount: 0,
      videoCount: 1,
      audioCount: 0,
    }),
    "video-to-video",
  );
});

test("pickCompatibleVideoCapabilityMode keeps the preferred mode when it fits", () => {
  const modes = videoCapabilities("seedance-2.5").modes;
  assert.equal(
    pickCompatibleVideoCapabilityMode(
      modes,
      { imageCount: 3, videoCount: 0, audioCount: 0 },
      "multi-image-reference",
    ),
    "multi-image-reference",
  );
  // preferred 不兼容时回落到素材默认。
  assert.equal(
    pickCompatibleVideoCapabilityMode(
      modes,
      { imageCount: 1, videoCount: 0, audioCount: 0 },
      "text-to-video",
    ),
    "image-to-video",
  );
});

test("pickCompatibleVideoCapabilityMode returns undefined when nothing fits", () => {
  assert.equal(
    pickCompatibleVideoCapabilityMode(
      [{ value: "text-to-video", minImages: 0, maxImages: 0 }],
      { imageCount: 1, videoCount: 0, audioCount: 0 },
    ),
    undefined,
  );
});

test("host overrides replace the derived modes", () => {
  const overridden = videoCapabilities("acme-ultra-video", undefined, {
    modes: [{ value: "text-to-video", label: "文生视频", minImages: 0, maxImages: 0, slots: [] }],
  });
  assert.deepEqual(
    overridden.modes.map((mode) => mode.value),
    ["text-to-video"],
  );
});
