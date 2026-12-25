"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useProviders } from "@canvas/hooks/api/useProviders";
import type { ApiProviderInfo } from "@canvas/types/api";

export interface ProvidersContextValue {
  providers: ApiProviderInfo[];
  isLoading: boolean;
}

export const ProvidersContext = createContext<ProvidersContextValue | undefined>(undefined);

/**
 * 提供商数据 Provider
 * 在画布页面级别调用一次 API，所有节点共享数据
 * 
 * 优势：
 * 1. 集中管理：数据获取逻辑在画布页面，节点组件更纯粹
 * 2. 易于扩展：未来可以添加错误处理、加载状态等统一逻辑
 * 3. 解耦合：节点组件不直接依赖 API hook
 * 4. React Query 仍然处理去重和缓存，不会重复请求
 */
export function ProvidersProvider({ children }: { children: ReactNode }) {
  const { data: providers = [], isLoading } = useProviders();

  return (
    <ProvidersContext.Provider value={{ providers, isLoading }}>
      {children}
    </ProvidersContext.Provider>
  );
}

/**
 * 获取提供商数据的 Hook
 * 只能在 ProvidersProvider 内部使用
 */
export function useProvidersContext() {
  const context = useContext(ProvidersContext);
  if (context === undefined) {
    throw new Error("useProvidersContext must be used within ProvidersProvider");
  }
  return context;
}
