const UNFILLED_ARGUMENT = /\{argument\b[^}]*\}/i;

/** 提示词库模板里还没填的 {argument …}，提交前要拦住。 */
export function hasUnfilledPromptArgument(prompt: string) {
  return UNFILLED_ARGUMENT.test(prompt);
}
