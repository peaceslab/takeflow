import type { JSONContent } from "@tiptap/core";

/** Tiptap JSON document stored on text node `data.richText`. */
export interface TextNodeRichTextDoc {
  type: "doc";
  content?: JSONContent[];
}

export function isValidRichTextDoc(value: unknown): value is TextNodeRichTextDoc {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return obj.type === "doc" && (obj.content === undefined || Array.isArray(obj.content));
}

/** Convert plain `result` text into a Tiptap doc of paragraph nodes (legacy fallback). */
export function plainTextToRichTextDoc(text: string): TextNodeRichTextDoc {
  const lines = text.split("\n");
  if (lines.length === 0) {
    return { type: "doc", content: [] };
  }

  return {
    type: "doc",
    content: lines.map((line) => {
      if (!line) {
        return { type: "paragraph" };
      }
      return {
        type: "paragraph",
        content: [{ type: "text", text: line }],
      };
    }),
  };
}

/** Prefer stored rich text; fall back to plain `result` paragraphs. */
export function resolveRichTextContent(
  result: string | undefined,
  richText: unknown,
): TextNodeRichTextDoc {
  if (
    isValidRichTextDoc(richText) &&
    (!result?.trim() || richTextDocHasVisibleText(richText))
  ) {
    return normalizeTextNodeRichTextDoc(richText);
  }
  return plainTextToRichTextDoc(result ?? "");
}

function blockHasVisibleText(node: JSONContent): boolean {
  if (node.type === "text") {
    return Boolean(node.text?.trim());
  }
  return node.content?.some(blockHasVisibleText) ?? false;
}

function richTextDocHasVisibleText(richText: unknown): boolean {
  if (!isValidRichTextDoc(richText) || !richText.content?.length) {
    return false;
  }
  return richText.content.some(blockHasVisibleText);
}

function isEmptyParagraphNode(node: JSONContent): boolean {
  return node.type === "paragraph" && !blockHasVisibleText(node);
}

/**
 * Remove trailing empty paragraphs once the document has real content.
 *
 * Tiptap/ProseMirror keeps an empty paragraph while editing so the caret has a
 * place to land. That is useful during editing, but it should not be persisted
 * after a text node already contains visible content.
 */
export function normalizeTextNodeRichTextDoc(
  richText: TextNodeRichTextDoc,
): TextNodeRichTextDoc {
  const content = richText.content ?? [];
  if (!content.some(blockHasVisibleText)) {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  let end = content.length;
  while (end > 0 && isEmptyParagraphNode(content[end - 1])) {
    end -= 1;
  }

  return {
    type: "doc",
    content: content.slice(0, end),
  };
}

/** True when there is no plain text and no non-empty text nodes in richText. */
export function isTextNodeContentEmpty(
  result: string | undefined,
  richText: unknown,
): boolean {
  if (result?.trim()) {
    return false;
  }
  return !richTextDocHasVisibleText(richText);
}

function nodeToPlainText(node: JSONContent): string {
  if (node.type === "text") {
    return node.text ?? "";
  }
  if (node.type === "hardBreak") {
    return "\n";
  }
  if (!node.content?.length) {
    return "";
  }
  return node.content.map(nodeToPlainText).join("");
}

/**
 * Deterministic plain-text extraction from a Tiptap doc (no JSON.stringify).
 * Top-level blocks are joined with `\n`, matching editor `getText()` line breaks.
 */
export function richTextDocToPlainText(richText: unknown): string {
  if (!isValidRichTextDoc(richText) || !richText.content?.length) {
    return "";
  }
  return richText.content.map(nodeToPlainText).join("\n");
}

/**
 * Authoritative text-node body for Agent canvas context / freeze.
 * Prefer stored `result` (same plain text TextNode saves from the editor);
 * otherwise extract from `richText`. Empty stays empty.
 */
export function extractTextNodePlainText(data: {
  result?: unknown;
  richText?: unknown;
}): string {
  if (typeof data.result === "string" && data.result.trim()) {
    return data.result;
  }
  return richTextDocToPlainText(data.richText);
}
