import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { parseSkillDocument, SKILL_LIMITS, type SkillDocument } from "./skill-document";

const FETCH_TIMEOUT_MS = 12_000;
const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "TakeFlow",
};

type GitHubTarget = {
  owner: string;
  repo: string;
  kind: "repo" | "tree" | "file";
  ref?: string;
  path?: string;
};

function ipv4ToInt(ip: string) {
  return ip.split(".").reduce((sum, part) => (sum << 8) + Number(part), 0) >>> 0;
}

function isPrivateIp(ip: string) {
  if (ip === "::1" || ip === "0.0.0.0") return true;
  if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (!isIP(ip) || ip.includes(":")) return ip === "::1";
  const value = ipv4ToInt(ip);
  const ranges: Array<[number, number]> = [
    [ipv4ToInt("0.0.0.0"), ipv4ToInt("0.255.255.255")],
    [ipv4ToInt("10.0.0.0"), ipv4ToInt("10.255.255.255")],
    [ipv4ToInt("127.0.0.0"), ipv4ToInt("127.255.255.255")],
    [ipv4ToInt("169.254.0.0"), ipv4ToInt("169.254.255.255")],
    [ipv4ToInt("172.16.0.0"), ipv4ToInt("172.31.255.255")],
    [ipv4ToInt("192.168.0.0"), ipv4ToInt("192.168.255.255")],
  ];
  return ranges.some(([start, end]) => value >= start && value <= end);
}

function parseGitHubTarget(url: URL): GitHubTarget | null {
  const host = url.hostname.replace(/^www\./, "");
  if (host !== "github.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (!owner || !repo) return null;
  if (parts.length === 2) return { owner, repo, kind: "repo" };
  if ((parts[2] === "blob" || parts[2] === "raw") && parts.length >= 5) {
    return { owner, repo, kind: "file", ref: parts[3], path: parts.slice(4).join("/") };
  }
  if (parts[2] === "tree" && parts[3]) {
    return { owner, repo, kind: "tree", ref: parts[3], path: parts.slice(4).join("/") };
  }
  return { owner, repo, kind: "repo" };
}

export function normalizeSkillSourceUrl(raw: string) {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error("请填写完整的 http 或 https 链接");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("只支持 http 或 https 链接");
  }

  const github = parseGitHubTarget(url);
  if (github?.kind === "file" && github.ref && github.path) {
    return new URL(`https://raw.githubusercontent.com/${github.owner}/${github.repo}/${github.ref}/${github.path}`);
  }
  return url;
}

async function assertPublicHost(hostname: string) {
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new Error("不能从本机或内网地址获取技能");
  }
  if (isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error("不能从本机或内网地址获取技能");
  }
  const records = await lookup(hostname, { all: true });
  if (!records.length || records.some((item) => isPrivateIp(item.address))) {
    throw new Error("不能从本机或内网地址获取技能");
  }
}

async function fetchText(url: URL, headers?: Record<string, string>) {
  await assertPublicHost(url.hostname);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: headers || { Accept: "text/plain, text/markdown, text/*;q=0.9, */*;q=0.1" },
    });
    const finalUrl = new URL(response.url || url.toString());
    await assertPublicHost(finalUrl.hostname);
    const buffer = Buffer.from(await response.arrayBuffer());
    return { ok: response.ok, status: response.status, finalUrl, buffer };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("获取超时，请稍后重试");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function githubJson<T>(path: string): Promise<T> {
  const result = await fetchText(new URL(`https://api.github.com${path}`), GITHUB_HEADERS);
  if (!result.ok) throw new Error(`读取 GitHub 仓库失败（${result.status}）`);
  return JSON.parse(result.buffer.toString("utf8")) as T;
}

function skillMdCandidates(target: GitHubTarget, ref: string) {
  const prefix = target.path ? `${target.path.replace(/\/+$/, "")}/` : "";
  const names = [
    `${prefix}SKILL.md`,
    `${target.repo}/SKILL.md`,
    `skills/${target.repo}/SKILL.md`,
    "SKILL.md",
  ];
  return [...new Set(names)].map(
    (path) => new URL(`https://raw.githubusercontent.com/${target.owner}/${target.repo}/${ref}/${path}`),
  );
}

async function resolveGitHubSkillUrl(target: GitHubTarget) {
  const repo = await githubJson<{ default_branch?: string }>(`/repos/${target.owner}/${target.repo}`);
  const ref = target.ref || repo.default_branch || "main";

  if (target.kind === "tree" && target.path?.endsWith("SKILL.md")) {
    return new URL(`https://raw.githubusercontent.com/${target.owner}/${target.repo}/${ref}/${target.path}`);
  }

  for (const candidate of skillMdCandidates(target, ref)) {
    const probe = await fetchText(candidate);
    if (probe.ok && probe.buffer.toString("utf8").replace(/^\uFEFF/, "").trimStart().startsWith("---")) {
      return candidate;
    }
  }

  const tree = await githubJson<{ tree?: Array<{ path?: string; type?: string }> }>(
    `/repos/${target.owner}/${target.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
  );
  const prefix = target.path ? `${target.path.replace(/\/+$/, "")}/` : "";
  const matches = (tree.tree || [])
    .filter((item) => item.type === "blob" && typeof item.path === "string")
    .map((item) => item.path as string)
    .filter((path) => path === "SKILL.md" || path.endsWith("/SKILL.md"))
    .filter((path) => !prefix || path === `${prefix}SKILL.md` || path.startsWith(prefix));

  if (matches.length === 1) {
    return new URL(`https://raw.githubusercontent.com/${target.owner}/${target.repo}/${ref}/${matches[0]}`);
  }
  if (matches.length > 1) {
    throw new Error(`这个仓库里有多个技能：${matches.slice(0, 5).join("、")}。请改贴其中一个 SKILL.md 链接`);
  }
  throw new Error("这个 GitHub 地址里没有找到 SKILL.md");
}

function parseFetchedSkill(buffer: Buffer) {
  if (buffer.byteLength > SKILL_LIMITS.documentBytes) throw new Error("技能文件过大");
  const text = buffer.toString("utf8");
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("<!") || /^<html[\s>]/i.test(trimmed)) {
    throw new Error("这个链接打开的是网页。请贴 GitHub 仓库地址，或直接贴 SKILL.md 文件链接");
  }
  const parsed = parseSkillDocument(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.skill;
}

export async function fetchSkillDocument(rawUrl: string): Promise<SkillDocument & { sourceUrl: string }> {
  const input = normalizeSkillSourceUrl(rawUrl);
  const github = parseGitHubTarget(new URL(rawUrl.trim()));
  const url =
    github && github.kind !== "file"
      ? await resolveGitHubSkillUrl(github)
      : input;

  const result = await fetchText(url);
  if (!result.ok) throw new Error(`获取失败（${result.status}）`);
  return { ...parseFetchedSkill(result.buffer), sourceUrl: result.finalUrl.toString() };
}
