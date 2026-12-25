import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/**
 * 与 PromptEditor 一致：将 Tiptap/ProseMirror 文档序列化为纯文本。
 * 使用 doc.textBetween，避免 editor.getText 在 inline atom（@ 芯片）后漏掉后续字符。
 */
export function promptPlainTextFromDoc(doc: ProseMirrorNode): string {
  return doc.textBetween(0, doc.content.size, "\n", (node) => {
    if (node.type.name === "atMention") {
      return `@${(node.attrs as { label?: string }).label ?? ""}`;
    }
    if (node.type.name === "hardBreak") {
      return "\n";
    }
    return "";
  });
}
