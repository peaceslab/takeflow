import assert from "node:assert/strict";
import test from "node:test";
import { guessCapability } from "./model-capability.ts";

test("kling video stays video, kling image models stay image", () => {
  assert.equal(guessCapability("kling-v2-master"), "video");
  assert.equal(guessCapability("kling-v2-1"), "image");
  assert.equal(guessCapability("kling-v2.1"), "image");
  assert.equal(guessCapability("kolors"), "image");
});

test("wanx without video markers is image, wan video markers stay video", () => {
  assert.equal(guessCapability("wanx2.1-t2i-turbo"), "image");
  assert.equal(guessCapability("wanx-v1"), "image");
  assert.equal(guessCapability("wan2.1-t2v-plus"), "video");
  assert.equal(guessCapability("wan2.5-i2v-preview"), "video");
});

test("common chat, image, video and audio names", () => {
  assert.equal(guessCapability("gpt-4o"), "chat");
  assert.equal(guessCapability("gemini-3-pro-image-preview"), "image");
  assert.equal(guessCapability("seedance-1.0"), "video");
  assert.equal(guessCapability("qwen-tts"), "audio");
});
