/**
 * Client-side Skill Import helpers — preflight only; server re-validates everything.
 * Frontmatter policy matches Agent: only name + description are required/used;
 * other YAML keys are ignored (not saved / hashed / executed).
 */

import { parse as parseYaml } from "yaml";

export const SKILL_IMPORT_CLIENT_LIMITS = {
  maxFileCount: 50,
  maxPackageBytes: 2 * 1024 * 1024,
  maxResourceBytes: 256 * 1024,
  /** Aligned with Agent SKILL_NAME_MAX / DESCRIPTION / INSTRUCTIONS. */
  maxNameChars: 100,
  maxDescriptionChars: 1024,
  maxInstructionsChars: 20_000,
} as const;

export type SkillImportSourceKind = "single_file" | "folder";

export type SkillImportLocalFile = {
  relativePath: string;
  size: number;
  file: File;
};

export type SkillImportPreflight = {
  ok: boolean;
  sourceKind: SkillImportSourceKind;
  fileCount: number;
  totalBytes: number;
  hasRootSkillMd: boolean;
  rootSkillMdPath: string | null;
  errors: string[];
};

function normalizeClientPath(raw: string): string {
  return raw.normalize("NFC").replace(/\\/g, "/").replace(/^\/+/, "");
}

export function collectSkillImportFiles(
  fileList: FileList | File[],
  sourceKind: SkillImportSourceKind,
): SkillImportLocalFile[] {
  const files = Array.from(fileList);
  return files
    .map((file) => {
      const relativePath =
        sourceKind === "folder"
          ? normalizeClientPath(
              (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
                file.name,
            )
          : "SKILL.md";
      return { relativePath, size: file.size, file };
    })
    .filter((entry) => {
      // Automatically ignore OS hidden files (e.g. .DS_Store, Thumbs.db) when selecting folders
      const segments = entry.relativePath.split("/");
      return !segments.some(
        (seg) =>
          seg.startsWith(".") ||
          seg === "Thumbs.db" ||
          seg.toLowerCase() === "desktop.ini",
      );
    });
}

/**
 * Client frontmatter check aligned with Agent parseSkillMdDocument:
 * safe YAML parse, top-level must be object; require non-empty name + description;
 * ignore other keys.
 */
export function validateSkillMdFrontmatterClient(raw: string): string[] {
  const errors: string[] = [];
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) {
    errors.push("SKILL.md 必须以 YAML Frontmatter 开头");
    return errors;
  }
  const end = text.indexOf("\n---", 3);
  if (end < 0) {
    errors.push("SKILL.md Frontmatter 未正确闭合");
    return errors;
  }
  const yamlBlock = text.slice(3, end).replace(/^\n/, "");
  const instructions = text.slice(end + 4).replace(/^\n/, "").trim();
  if (!instructions) {
    errors.push("SKILL.md 正文（instructions）不能为空");
  } else if (instructions.length > SKILL_IMPORT_CLIENT_LIMITS.maxInstructionsChars) {
    errors.push(
      `instructions 过长（最多 ${SKILL_IMPORT_CLIENT_LIMITS.maxInstructionsChars} 字符）`,
    );
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(yamlBlock, {
      strict: true,
      uniqueKeys: true,
      maxAliasCount: 0,
      schema: "core",
      prettyErrors: false,
    });
  } catch {
    errors.push("SKILL.md Frontmatter YAML 非法");
    return errors;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    errors.push("SKILL.md Frontmatter 必须是对象");
    return errors;
  }

  const obj = parsed as Record<string, unknown>;
  // Extra keys intentionally ignored — only validate required name/description.
  if (typeof obj.name !== "string" || !obj.name.trim()) {
    errors.push("Frontmatter name 必填且为非空字符串");
  } else if (obj.name.trim().length > SKILL_IMPORT_CLIENT_LIMITS.maxNameChars) {
    errors.push(`name 过长（最多 ${SKILL_IMPORT_CLIENT_LIMITS.maxNameChars} 字符）`);
  }
  if (typeof obj.description !== "string" || !obj.description.trim()) {
    errors.push("Frontmatter description 必填且为非空字符串");
  } else if (obj.description.trim().length > SKILL_IMPORT_CLIENT_LIMITS.maxDescriptionChars) {
    errors.push(
      `description 过长（最多 ${SKILL_IMPORT_CLIENT_LIMITS.maxDescriptionChars} 字符）`,
    );
  }
  return errors;
}

export function preflightSkillImport(
  files: SkillImportLocalFile[],
  sourceKind: SkillImportSourceKind,
): SkillImportPreflight {
  const errors: string[] = [];
  if (!files.length) errors.push("未选择文件");
  if (files.length > SKILL_IMPORT_CLIENT_LIMITS.maxFileCount) {
    errors.push(`文件数不能超过 ${SKILL_IMPORT_CLIENT_LIMITS.maxFileCount}`);
  }

  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size;
    if (f.size === 0) errors.push(`空文件：${f.relativePath}`);
    if (f.size > SKILL_IMPORT_CLIENT_LIMITS.maxResourceBytes) {
      errors.push(`单文件过大：${f.relativePath}`);
    }
  }
  if (totalBytes > SKILL_IMPORT_CLIENT_LIMITS.maxPackageBytes) {
    errors.push("整个 Skill 包过大");
  }

  if (sourceKind === "single_file") {
    if (files.length !== 1) errors.push("单文件模式只能选择一个 SKILL.md");
    const name = files[0]?.file.name ?? "";
    if (name !== "SKILL.md") errors.push("文件名必须为 SKILL.md");
  }

  const paths = files.map((f) => f.relativePath);
  const skillMdPaths = paths.filter((p) => {
    const base = p.split("/").pop();
    return base === "SKILL.md";
  });

  const hasRootSkillMd = skillMdPaths.length >= 1;
  let rootSkillMdPath: string | null = null;
  if (skillMdPaths.length) {
    rootSkillMdPath = [...skillMdPaths].sort(
      (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
    )[0]!;
  }
  if (!hasRootSkillMd) errors.push("缺少根目录 SKILL.md");

  return {
    ok: errors.length === 0,
    sourceKind,
    fileCount: files.length,
    totalBytes,
    hasRootSkillMd,
    rootSkillMdPath,
    errors,
  };
}

/** Merge sync package preflight with async SKILL.md frontmatter validation. */
export async function preflightSkillImportWithFrontmatter(
  files: SkillImportLocalFile[],
  sourceKind: SkillImportSourceKind,
): Promise<SkillImportPreflight> {
  const base = preflightSkillImport(files, sourceKind);
  if (!base.rootSkillMdPath) return base;
  const skillFile = files.find((f) => f.relativePath === base.rootSkillMdPath);
  if (!skillFile) return base;
  try {
    const text = await skillFile.file.text();
    const fmErrors = validateSkillMdFrontmatterClient(text);
    const errors = [...base.errors, ...fmErrors];
    return { ...base, errors, ok: errors.length === 0 };
  } catch {
    const errors = [...base.errors, "无法读取 SKILL.md 内容"];
    return { ...base, errors, ok: false };
  }
}

const SKILL_IMPORT_EXACT_KEYS: Record<string, string> = {
  "SKILL.md 必须以 YAML Frontmatter 开头": "skillImport.frontmatterStart",
  "SKILL.md Frontmatter 未正确闭合": "skillImport.frontmatterUnclosed",
  "SKILL.md 正文（instructions）不能为空": "skillImport.instructionsEmpty",
  "SKILL.md Frontmatter YAML 非法": "skillImport.yamlInvalid",
  "SKILL.md Frontmatter 必须是对象": "skillImport.frontmatterObject",
  "Frontmatter name 必填且为非空字符串": "skillImport.nameRequired",
  "Frontmatter description 必填且为非空字符串": "skillImport.descriptionRequired",
  "未选择文件": "skillImport.noFiles",
  "整个 Skill 包过大": "skillImport.packageTooLarge",
  "单文件模式只能选择一个 SKILL.md": "skillImport.singleFileOnly",
  "文件名必须为 SKILL.md": "skillImport.mustBeSkillMd",
  "缺少根目录 SKILL.md": "skillImport.missingRoot",
  "无法读取 SKILL.md 内容": "skillImport.unreadable",
};

/** Map a client preflight sentence to an agentUi key. Unknown text stays as-is. */
export function classifySkillImportError(
  message: string,
): { key: string; values?: Record<string, string | number> } | null {
  const exact = SKILL_IMPORT_EXACT_KEYS[message];
  if (exact) return { key: exact };
  const instructions = /^instructions 过长（最多 (\d+) 字符）$/.exec(message);
  if (instructions) return { key: "skillImport.instructionsTooLong", values: { max: Number(instructions[1]) } };
  const name = /^name 过长（最多 (\d+) 字符）$/.exec(message);
  if (name) return { key: "skillImport.nameTooLong", values: { max: Number(name[1]) } };
  const description = /^description 过长（最多 (\d+) 字符）$/.exec(message);
  if (description) {
    return { key: "skillImport.descriptionTooLong", values: { max: Number(description[1]) } };
  }
  const count = /^文件数不能超过 (\d+)$/.exec(message);
  if (count) return { key: "skillImport.tooManyFiles", values: { max: Number(count[1]) } };
  const empty = /^空文件：(.+)$/.exec(message);
  if (empty) return { key: "skillImport.emptyFile", values: { path: empty[1] ?? "" } };
  const large = /^单文件过大：(.+)$/.exec(message);
  if (large) return { key: "skillImport.fileTooLarge", values: { path: large[1] ?? "" } };
  return null;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}
