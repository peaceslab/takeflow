import type { ReactNode } from "react";

function glyph(content: ReactNode) {
  return function WorkspaceIcon({ className = "size-4" }: { className?: string }) {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={"tf-glyph shrink-0 " + className}
      >
        {content}
      </svg>
    );
  };
}

export const ComposeIcon = glyph(
  <>
    <path d="M12 4H8.2C4.8 4 3 5.8 3 9.2v6.6C3 19.2 4.8 21 8.2 21h6.6c3.4 0 5.2-1.8 5.2-5.2V12" />
    <path className="tf-ink" d="m9 15 1-3.9 8-8a2.05 2.05 0 0 1 2.9 2.9l-8 8L9 15Z" />
  </>
);

export const BoardsIcon = glyph(
  <>
    <path className="tf-ink" d="m3.3 7.4 7.4-4a2.8 2.8 0 0 1 2.6 0l7.4 4a.95.95 0 0 1 0 1.7l-7.4 4a2.8 2.8 0 0 1-2.6 0l-7.4-4a.95.95 0 0 1 0-1.7Z" />
    <path d="m2.8 12.6 7.9 4.2a2.8 2.8 0 0 0 2.6 0l7.9-4.2M2.8 16.8l7.9 4.1a2.8 2.8 0 0 0 2.6 0l7.9-4.1" />
  </>
);

export const LibraryIcon = glyph(
  <>
    <path d="M6.5 3.2h11" />
    <rect x="2.7" y="6.6" width="18.6" height="14.2" rx="3.6" />
    <circle cx="8" cy="11.4" r="1.3" fill="currentColor" stroke="none" />
    <path d="m5 20 7.8-7.3a2.6 2.6 0 0 1 3.6 0l4.8 4.5" />
  </>
);

export const SkillsIcon = glyph(
  <>
    <rect x="3" y="3" width="7" height="7" rx="2.2" />
    <rect x="3" y="14" width="7" height="7" rx="2.2" />
    <rect x="14" y="14" width="7" height="7" rx="2.2" />
    <path className="tf-ink" d="M17.6 2.2q.75 3.55 4.3 4.3-3.55.75-4.3 4.3-.75-3.55-4.3-4.3 3.55-.75 4.3-4.3Z" />
  </>
);

export const PreferencesIcon = glyph(
  <>
    <path d="M10 3a4 4 0 0 1 4 0l5 2.9a4 4 0 0 1 2 3.46v5.28a4 4 0 0 1-2 3.46L14 21a4 4 0 0 1-4 0l-5-2.9a4 4 0 0 1-2-3.46V9.36A4 4 0 0 1 5 5.9Z" />
    <circle className="tf-ink" cx="12" cy="12" r="3.5" />
  </>
);

export const AssistantIcon = glyph(
  <>
    <path className="tf-ink" d="M10 3.5C11.3 10 12.5 11.2 19 12.5 12.5 13.8 11.3 15 10 21.5 8.7 15 7.5 13.8 1 12.5 7.5 11.2 8.7 10 10 3.5Z" />
    <path d="M18.5 2v5m-2.5-2.5h5" />
  </>
);
