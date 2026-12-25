"use client";

import NextLink from "next/link";
import {
  usePathname as useNextPathname,
  useRouter as useNextRouter,
} from "next/navigation";
import { createElement, useMemo, type ComponentProps } from "react";

/** 画布代码沿用原项目的 /flow 路径，这里统一换成 TakeFlow 的路由。 */
export function canvasHref(href: string): string {
  const [path, query = ""] = href.split("?");
  if (path === "/flow" || path === "/flow/") {
    const params = new URLSearchParams(query);
    params.delete("scope");
    params.set("view", "canvas");
    return `/?${params.toString()}`;
  }
  if (path.startsWith("/flow/")) {
    const rest = path.slice("/flow/".length);
    return `/canvas/${rest}${query ? `?${query}` : ""}`;
  }
  return href;
}

export function useRouter() {
  const router = useNextRouter();
  return useMemo(
    () => ({
      ...router,
      push: (href: string, options?: Parameters<typeof router.push>[1]) =>
        router.push(canvasHref(href), options),
      replace: (href: string, options?: Parameters<typeof router.replace>[1]) =>
        router.replace(canvasHref(href), options),
      prefetch: (href: string) => router.prefetch(canvasHref(href)),
    }),
    [router],
  );
}

export function usePathname(): string {
  const pathname = useNextPathname() ?? "/";
  return pathname.startsWith("/canvas/")
    ? `/flow/${pathname.slice("/canvas/".length)}`
    : pathname;
}

type LinkProps = Omit<ComponentProps<typeof NextLink>, "href"> & { href: string };

export function Link({ href, ...props }: LinkProps) {
  return createElement(NextLink, { ...props, href: canvasHref(href) });
}
