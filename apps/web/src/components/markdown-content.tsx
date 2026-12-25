"use client";

import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const components: Components = {
  h1: ({ children }) => (
    <h1 className="mt-5 mb-2 text-[22px] font-semibold tracking-tight text-zinc-50">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-5 mb-2 text-[18px] font-semibold tracking-tight text-zinc-50">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-1.5 text-[16px] font-semibold text-zinc-100">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-3 mb-1 text-[15px] font-medium text-zinc-100">{children}</h4>
  ),
  p: ({ children }) => <p className="my-2 leading-7 text-zinc-200">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-zinc-50">{children}</strong>,
  em: ({ children }) => <em className="italic text-zinc-200">{children}</em>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-zinc-100 underline decoration-white/30 underline-offset-2 hover:decoration-white/70"
    >
      {children}
    </a>
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5 marker:text-zinc-500">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 marker:text-zinc-500">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-7 text-zinc-200">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-white/16 pl-3 text-zinc-400">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-white/10" />,
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-xl bg-black/50 p-3 text-[13px] leading-6 text-zinc-200">
      {children}
    </pre>
  ),
  code: ({ className, children }) => {
    const isBlock = Boolean(className);
    if (isBlock) {
      return <code className={`font-mono ${className || ""}`}>{children}</code>;
    }
    return (
      <code className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[13px] text-zinc-100">
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-white/10 text-zinc-100">{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="border-b border-white/6">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-2 font-medium">{children}</th>,
  td: ({ children }) => <td className="px-3 py-2 text-zinc-300">{children}</td>,
  img: ({ src, alt }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt || ""} className="my-3 max-w-full rounded-xl" />
  ),
};

export function MarkdownContent({ children }: { children: string }) {
  return (
    <div className="tf-markdown text-sm leading-7 text-zinc-200">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
