import { createElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { cn } from "@canvas/lib/utils";

const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function isSafeUrl(href: string): boolean {
  try {
    const u = new URL(href, "https://example.invalid");
    if (href.startsWith("/") && !href.startsWith("//")) return true;
    return SAFE_PROTOCOLS.has(u.protocol);
  } catch {
    return false;
  }
}

/** Strip / reject dangerous URL schemes for tests and media URL sanitization. */
export function sanitizeMarkdownHref(href: string): string | null {
  return isSafeUrl(href) ? href : null;
}

/** Visible plain text that would be shown for a raw HTML-looking string (no entities). */
export function plainTextPreview(source: string): string {
  return source;
}

/** Allow common chat Markdown tags; keep raw HTML stripped via rehype-sanitize. */
const agentMarkdownSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "ul",
    "ol",
    "li",
    "pre",
    "code",
    "blockquote",
    "hr",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "del",
    "input",
  ],
  attributes: {
    ...defaultSchema.attributes,
    a: [...(defaultSchema.attributes?.a ?? []), "href", "title", "target", "rel"],
    code: [...(defaultSchema.attributes?.code ?? []), "className"],
    th: [...(defaultSchema.attributes?.th ?? []), "align"],
    td: [...(defaultSchema.attributes?.td ?? []), "align"],
    input: ["type", "checked", "disabled"],
  },
};

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h3 className="mt-3 mb-1.5 text-base font-semibold leading-snug first:mt-0">{children}</h3>
  ),
  h2: ({ children }) => (
    <h3 className="mt-3 mb-1.5 text-base font-semibold leading-snug first:mt-0">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-2.5 mb-1 text-sm font-semibold leading-snug first:mt-0">{children}</h4>
  ),
  h4: ({ children }) => (
    <h4 className="mt-2 mb-1 text-sm font-semibold leading-snug first:mt-0">{children}</h4>
  ),
  h5: ({ children }) => (
    <h5 className="mt-2 mb-1 text-sm font-medium leading-snug first:mt-0">{children}</h5>
  ),
  h6: ({ children }) => (
    <h6 className="mt-2 mb-1 text-sm font-medium leading-snug first:mt-0">{children}</h6>
  ),
  p: ({ children }) => <p className="mb-2 whitespace-pre-wrap wrap-break-word last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0 marker:text-muted-foreground">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0 marker:text-muted-foreground">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="wrap-break-word leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-muted-foreground line-through">{children}</del>,
  blockquote: ({ children }) => (
    <blockquote className="mb-2 border-l-2 border-border pl-3 text-muted-foreground last:mb-0">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-border" />,
  a: ({ href, children }) => {
    const safe = href ? sanitizeMarkdownHref(href) : null;
    if (!safe) {
      return <span className="break-all">{children}</span>;
    }
    return (
      <a
        href={safe}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all underline underline-offset-2"
      >
        {children}
      </a>
    );
  },
  code: ({ className, children, ...props }) => {
    const isBlock = Boolean(className?.includes("language-")) || String(children).includes("\n");
    if (isBlock) {
      return (
        <code className={cn("font-mono text-[0.8rem] leading-relaxed", className)} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.8rem] break-all"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="mb-2 max-w-full overflow-x-auto rounded-md bg-background/70 p-2.5 text-[0.8rem] leading-relaxed last:mb-0">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="mb-2 max-w-full overflow-x-auto last:mb-0">
      <table className="w-full min-w-48 border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-border">{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="border-b border-border/60 last:border-0">{children}</tr>,
  th: ({ children }) => <th className="px-2 py-1.5 font-semibold">{children}</th>,
  td: ({ children }) => <td className="px-2 py-1.5 align-top">{children}</td>,
};

/**
 * Safe Markdown for Agent assistant bubbles.
 * Renders CommonMark + GFM via react-markdown; raw HTML is stripped by rehype-sanitize.
 * Links are further filtered by sanitizeMarkdownHref (no javascript:/data:).
 */
export function renderSafeMarkdown(source: string): ReactNode {
  const text = source ?? "";
  if (!text) return null;

  return createElement(
    "div",
    { className: "agent-md min-w-0 max-w-full wrap-break-word [&_:first-child]:mt-0" },
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [[rehypeSanitize, agentMarkdownSchema]],
        components: markdownComponents,
      },
      text,
    ),
  );
}
