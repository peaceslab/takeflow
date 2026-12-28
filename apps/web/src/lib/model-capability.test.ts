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

test("newer video brand names are classified as video", () => {
  assert.equal(guessCapability("hunyuan-video"), "video");
  assert.equal(guessCapability("vidu-q1"), "video");
  assert.equal(guessCapability("pika-2.0"), "video");
  assert.equal(guessCapability("mochi-1"), "video");
  assert.equal(guessCapability("runway-gen3"), "video");
});

test("newer image brand names are classified as image", () => {
  assert.equal(guessCapability("hunyuan-image"), "image");
  assert.equal(guessCapability("ideogram-v2"), "image");
  assert.equal(guessCapability("recraft-v3"), "image");
  assert.equal(guessCapability("grok-imagine-image"), "image");
  assert.equal(guessCapability("flux-pro"), "image");
});

test("common chat brand names stay chat", () => {
  assert.equal(guessCapability("claude-sonnet-4"), "chat");
  assert.equal(guessCapability("deepseek-v3"), "chat");
  assert.equal(guessCapability("tt-5.6-luna"), "chat");
  assert.equal(guessCapability("qwen3.8-flash"), "chat");
});

test("names without any known marker fall back to unknown instead of chat", () => {
  assert.equal(guessCapability("acme-ultra-9000"), "unknown");
  assert.equal(guessCapability("some-relay-alias"), "unknown");
});
