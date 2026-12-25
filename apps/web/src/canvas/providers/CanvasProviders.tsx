"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { useState, type ReactNode } from "react";
import { Toaster } from "@canvas/components/ui/sonner";
import { installBrowserFlowStore } from "@canvas/lib/idb/install";
import zhMessages from "@canvas/messages/zh.json";
import { ProvidersProvider } from "./ProvidersProvider";

export function CanvasProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => {
    installBrowserFlowStore();
    return new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 5 * 60 * 1000,
          gcTime: 10 * 60 * 1000,
          retry: 1,
          refetchOnWindowFocus: false,
        },
        mutations: { retry: 1 },
      },
    });
  });

  return (
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="zh" messages={zhMessages} timeZone="Asia/Shanghai">
        <ProvidersProvider>{children}</ProvidersProvider>
        <Toaster position="top-center" />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
