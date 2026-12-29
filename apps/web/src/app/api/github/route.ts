import { NextResponse } from "next/server";

const REPO = "peaceslab/takeflow";
const REPO_URL = `https://github.com/${REPO}`;
/** 星标数不会天天变，缓存十分钟，避免频繁打到 GitHub 触发限流。 */
const CACHE_MS = 10 * 60 * 1000;

type RepoPayload =
  | { ok: true; url: string; fullName: string; stars: number; forks: number }
  | { ok: false; url: string };

let cache: { at: number; data: RepoPayload } | null = null;

/** 读取仓库的星标 / fork 数，失败时只返回仓库地址，前端据此退化成纯链接。 */
export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return NextResponse.json(cache.data);
  }
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "TakeFlow" },
      cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ ok: false, url: REPO_URL } satisfies RepoPayload);
    const raw = (await response.json()) as {
      full_name?: string;
      stargazers_count?: number;
      forks_count?: number;
    };
    const data: RepoPayload = {
      ok: true,
      url: REPO_URL,
      fullName: typeof raw.full_name === "string" && raw.full_name ? raw.full_name : REPO,
      stars: typeof raw.stargazers_count === "number" ? raw.stargazers_count : 0,
      forks: typeof raw.forks_count === "number" ? raw.forks_count : 0,
    };
    cache = { at: Date.now(), data };
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ ok: false, url: REPO_URL } satisfies RepoPayload);
  }
}
