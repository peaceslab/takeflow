import { nanoid } from "nanoid";
import { v4 as uuidv4 } from "uuid";

/**
 * RFC UUID。安全页面用 crypto.randomUUID；局域网 http 下该方法不存在，改用 uuid。
 */
export function createUuid(): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID === "function") {
    return randomUUID.call(globalThis.crypto);
  }
  return uuidv4();
}

/**
 * 生成节点 ID
 * 格式: node_[10位随机字符]
 * 示例: node_V1StGXR8_Z
 */
export function generateNodeId(): string {
  return `node_${nanoid(10)}`;
}

/**
 * 生成边 ID
 * 格式: edge_[10位随机字符]
 * 示例: edge_4f6aEsrn_2
 */
export function generateEdgeId(): string {
  return `edge_${nanoid(10)}`;
}

/**
 * 生成项目 ID（如果需要）
 * 格式: project_[12位随机字符]
 * 示例: project_4f6aEsrn_234
 */
export function generateProjectId(): string {
  return `project_${nanoid(12)}`;
}

/**
 * 生成自定义 ID
 * @param prefix - ID 前缀
 * @param length - 随机字符串长度，默认 10
 */
export function generateId(prefix: string, length = 10): string {
  return `${prefix}_${nanoid(length)}`;
}
