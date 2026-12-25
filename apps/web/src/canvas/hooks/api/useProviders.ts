import { useMemo, useContext, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CHANNELS_CHANGED_EVENT } from "@/lib/settings-store";
import { useLocale } from "next-intl";
import { getProviders } from "@canvas/lib/api/client";
import type { ApiProviderInfo, GenerateType } from "@canvas/types/api";
import { ProvidersContext } from "@canvas/providers/ProvidersProvider";

/**
 * 获取 API 提供商列表
 */
export function useProviders() {
  const locale = useLocale();
  const queryClient = useQueryClient();
  // 模型列表来自设置里启用的模型，设置一变就重新读。
  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["providers"] });
    window.addEventListener(CHANNELS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CHANNELS_CHANGED_EVENT, refresh);
  }, [queryClient]);
  return useQuery<ApiProviderInfo[]>({
    queryKey: ["providers", locale],
    queryFn: () => getProviders(),
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * 根据类型获取提供商列表
 * 优先从 Context 获取（如果在 ProvidersProvider 中），否则直接调用 API
 * 
 * 注意：React Query 会自动处理去重和缓存，即使多个组件调用也不会重复请求
 * 
 * @param type 生成类型：'text' | 'image' | 'video' | 'audio'
 * @returns 过滤后的提供商选项和属性
 */
export function useProvidersByType(type: GenerateType) {
  // 总是调用 useProviders（符合 Hook 规则）
  // React Query 会处理去重，即使 Context 中也调用了，也不会重复请求
  const queryResult = useProviders();
  
  // 总是调用 useContext（符合 Hook 规则）
  // 如果不在 ProvidersProvider 中，contextValue 为 undefined
  const contextValue = useContext(ProvidersContext);
  
  // 优先使用 Context 的数据，如果不存在则使用直接调用的结果
  const providers = useMemo(
    () => contextValue?.providers ?? queryResult.data ?? [],
    [contextValue?.providers, queryResult.data],
  );
  const isLoading = contextValue?.isLoading ?? queryResult.isLoading ?? false;

  // 过滤出支持指定类型的提供商
  const filteredProviders = useMemo(
    () => providers.filter((p) => p.supportedTypes.includes(type)),
    [providers, type],
  );

  return {
    providers: filteredProviders, // 过滤后的提供商列表
    isLoading,
  };
}
