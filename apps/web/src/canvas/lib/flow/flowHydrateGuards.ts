/**
 * Hydrate 门禁：恢复完成且已加载数据属于当前项目后，才开放命令入口。
 *
 * 画布走动态路由，切项目不会 remount。projectId 变化的那一次提交里，
 * isDataReady 还是上一个项目留下的 true（useFlowDataRestore 要到下一个
 * requestAnimationFrame 才置 false），而画布上的 nodes 仍是上一个项目的。
 * 只看 isDataReady 就会在这一帧把旧项目画面当成新项目已就绪。
 *
 * 比对已加载数据的 id 能精确盖住那一帧，且不依赖任何状态转换的先后顺序
 * （查询设了 gcTime: 0，切项目时 loadedProjectId 必为空）。
 */

/**
 * 归一化项目 id 以供比较。
 *
 * 路由里的 id 是用户地址栏里的原始字符串，库里返回的是标准小写 UUID。
 * Postgres 的 UUID 比较大小写不敏感，所以用大写 id 访问画布能正常加载数据；
 * 若这里做区分大小写的字符串比较，就会判定「数据不属于当前项目」而永久关掉
 * 命令入口——用户的编辑会静默丢失。
 *
 * @returns 归一化后的 id；空值返回 null，避免两个空值被判为相等
 */
function normalizeProjectIdForCompare(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.toLowerCase() : null;
}

export function isFlowDataReadyForProject({
  isDataReady,
  loadedProjectId,
  projectId,
}: {
  isDataReady: boolean;
  /** 当前已加载到手的项目 id；加载中为 undefined */
  loadedProjectId: string | null | undefined;
  projectId: string;
}): boolean {
  if (!isDataReady) return false;
  const loaded = normalizeProjectIdForCompare(loadedProjectId);
  const current = normalizeProjectIdForCompare(projectId);
  if (loaded === null || current === null) return false;
  return loaded === current;
}
