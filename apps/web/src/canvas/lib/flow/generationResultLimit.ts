/** 同一节点累计生成结果上限。 */
export const GENERATION_RESULT_LIMIT = 9;

export function isGenerationResultLimitReached(resultCount: number): boolean {
  return resultCount >= GENERATION_RESULT_LIMIT;
}
