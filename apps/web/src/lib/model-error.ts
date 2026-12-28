const GENERIC_MESSAGES = new Set([
  "Failed to process successful response",
  "Failed to process error response",
]);

function asRecord(error: unknown): Record<string, unknown> | null {
  if (!error || typeof error !== "object") return null;
  return error as Record<string, unknown>;
}

function collectErrorText(error: unknown) {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (typeof current === "string") {
      messages.push(current.trim());
      break;
    }
    const record = asRecord(current);
    if (!record) break;
    if (typeof record.message === "string") messages.push(record.message.trim());
    if (typeof record.responseBody === "string") messages.push(record.responseBody.trim().slice(0, 240));
    const cause = record.cause;
    if (!cause || cause === current) break;
    current = cause;
  }
  return messages.filter(Boolean);
}

function friendlyMessage(message: string) {
  if (/terminated|econnreset|socket hang up|other side closed|und_err_socket|fetch failed|network error/i.test(message)) {
    return `模型连接中断（${message}）`;
  }
  return message;
}

/** 上游明确表示「这个接口不服务该模型 / 路由不存在」，用来判断能否换同族协议再试。 */
export function isProtocolMismatch(error: unknown) {
  const blob = collectErrorText(error).join(" ").toLowerCase();
  return /invalid api platform|not served by this plugin|unknown request url|no route|invalid url|not found|404/.test(
    blob,
  );
}

/** 协议猜错时，把渠道原文补成可操作的说明。额度、无渠道这类错误保持原样。 */
export function explainProtocolError(message: string, protocol?: string, model?: string) {
  const text = message.trim();
  if (!text) return text;
  const seedance = /seedance|doubao|seedream|^ep-/i.test(model || "");
  if (
    protocol === "openai-video" &&
    /invalid api platform|not served by this plugin|unknown request url|no route|404/i.test(text)
  ) {
    return `${text}。当前按 OpenAI 视频接口提交。请到设置里打开这个渠道，把该模型的协议改成平台实际使用的接口${
      seedance ? "；Seedance 官转通常选「火山方舟视频」" : ""
    }。`;
  }
  if (protocol === "ark-video" && /not served by this plugin|invalid api platform/i.test(text)) {
    return `${text}。当前按火山方舟接口提交，但这个渠道没有用该接口服务此模型。请到设置里把协议改成「OpenAI 视频」或平台文档里的接口。`;
  }
  if (
    protocol === "openai-images" &&
    seedance &&
    /invalid api platform|not served by this plugin|404/i.test(text)
  ) {
    return `${text}。当前按 OpenAI 生图接口提交。请到设置里把该模型的协议改成平台实际使用的接口；Seedream 官转通常选「火山方舟生图」。`;
  }
  if (
    protocol === "openai-speech" &&
    /不提供 \/v1\/audio|media\/generate|Invalid URL \(POST \/v1\/audio\/speech\)/i.test(text)
  ) {
    return `${text}。当前按 OpenAI 语音接口提交。请到设置里把该模型的协议改成平台实际使用的接口；媒体接口平台通常选「媒体接口语音」。`;
  }
  if (protocol === "media-audio" && /Invalid URL \(POST \/v1\/media\/generate\)|not served by this plugin/i.test(text)) {
    return `${text}。当前按媒体接口语音提交，但这个渠道没有用该接口服务此模型。请到设置里把协议改成「OpenAI 语音」或平台文档里的接口。`;
  }
  return text;
}

export function explainModelError(error: unknown) {
  const messages = [...new Set(collectErrorText(error))]
    .filter((item) => !GENERIC_MESSAGES.has(item))
    .map(friendlyMessage);
  if (messages.length) return messages.slice(0, 2).join("：");
  return "模型已返回，但读取内容时连接中断。请重试，或换一个对话模型。";
}

export function isRetryableModelError(error: unknown) {
  if (error instanceof Error && (error.name === "AbortError" || /aborted/i.test(error.message))) {
    return false;
  }
  const blob = collectErrorText(error).join(" ").toLowerCase();
  return /failed to process successful response|terminated|econnreset|socket hang up|fetch failed|other side closed|und_err_socket|network error/.test(
    blob,
  );
}
