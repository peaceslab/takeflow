import { NextResponse } from "next/server";
import { ProviderError, type ProviderAuth } from "./types";

export function readAuth(body: { baseUrl?: unknown; apiKey?: unknown }): ProviderAuth | null {
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (!apiKey) return null;
  return { apiKey, baseUrl: typeof body.baseUrl === "string" ? body.baseUrl.trim() : "" };
}

export function badRequest(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 400 });
}

export function providerFailure(error: unknown, fallback: string) {
  if (error instanceof ProviderError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  }
  return NextResponse.json(
    { ok: false, error: error instanceof Error ? error.message : fallback },
    { status: 502 },
  );
}
