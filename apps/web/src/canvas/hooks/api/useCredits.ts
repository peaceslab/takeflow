import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  getCredits,
  getCreditsForTeam,
  getCreditsPersonal,
  getCreditsPricing,
  getCreditsTransactions,
  getPaymentUnlock,
  transferPersonalToTeam,
  transferTeamToPersonal,
} from "@canvas/lib/api/credits";
import { useContextStore } from "@canvas/stores/contextStore";

/** 与 GET /credits 返回结构一致（供 setQueryData 使用） */
type CreditsBalanceCache = {
  balance: number;
  frozen: number;
  available: number;
  totalEarned: number;
  totalSpent: number;
};

/**
 * 获取当前上下文积分余额（30 秒缓存）
 * 团队上下文由 `fetch` 自动带 `X-Team-Id`，后端按头返回对应 `credit_accounts` 余额
 */
/** 当前工作空间下的积分余额（仅 workspace===team 时查团队子账户） */
export function useCredits() {
  const workspace = useContextStore((s) => s.workspace);
  const currentTeamId = useContextStore((s) => s.currentTeamId);

  return useQuery({
    queryKey: ["credits", workspace, currentTeamId ?? "-"],
    queryFn: getCredits,
    enabled: workspace !== "team" || Boolean(currentTeamId),
    staleTime: 30_000,
  });
}

/** 个人账户可用积分（与侧栏是否选中团队无关） */
export function useCreditsPersonal() {
  return useQuery({
    queryKey: ["credits", "personal", "omit-team"],
    queryFn: getCreditsPersonal,
    staleTime: 30_000,
  });
}

/** 个人是否已付费解锁受控 Seedance 模型（与团队上下文无关） */
export function usePaymentUnlock(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["credits", "payment-unlock"],
    queryFn: getPaymentUnlock,
    staleTime: 60_000,
    enabled: options?.enabled ?? true,
  });
}

/** 指定团队钱包余额（Popover 左栏 / CR1，绑定 currentTeamId） */
export function useCreditsForTeam(
  teamId: string | null,
  options?: { enabled?: boolean },
) {
  const enabled =
    Boolean(teamId) && (options?.enabled === undefined ? true : options.enabled);

  return useQuery({
    queryKey: ["credits", "team", teamId ?? "-"],
    queryFn: () => getCreditsForTeam(teamId!),
    enabled,
    staleTime: 30_000,
  });
}

/**
 * 获取定价表（5 分钟缓存）
 */
export function usePricing() {
  return useQuery({
    queryKey: ["credits", "pricing"],
    queryFn: getCreditsPricing,
    staleTime: 5 * 60_000,
  });
}

/**
 * 获取积分流水（分页）
 * @param teamId 与全局上下文一致：有值时查该团队本人子账户，否则查个人账户
 */
export function useCreditsTransactions(
  page: number,
  limit: number,
  teamId?: string | null,
  options?: { enabled?: boolean },
) {
  const scope = teamId ?? "personal";
  return useQuery({
    queryKey: ["credits", "transactions", scope, page, limit],
    queryFn: () => getCreditsTransactions(page, limit, teamId ?? undefined),
    enabled: options?.enabled ?? true,
  });
}

/** 个人 → 当前团队本人子账户划转（依赖请求头 X-Team-Id） */
export function useTransferPersonalToTeam() {
  const queryClient = useQueryClient();
  const t = useTranslations("accountMenu");

  return useMutation({
    mutationFn: (amountCents: number) => {
      const teamId = useContextStore.getState().currentTeamId;
      if (!teamId) {
        return Promise.reject(new Error(t("pickTeamFirst")));
      }
      return transferPersonalToTeam(amountCents, teamId);
    },
    onSuccess: (result) => {
      const teamId = useContextStore.getState().currentTeamId;

      queryClient.setQueryData<CreditsBalanceCache>(
        ["credits", "personal", "omit-team"],
        (old) => {
          if (!old) return old;
          const frozen = old.frozen ?? 0;
          const amt = result.amount;
          return {
            ...old,
            balance: result.personalBalanceAfter,
            available: result.personalBalanceAfter - frozen,
            totalSpent: old.totalSpent + amt,
          };
        },
      );

      if (teamId) {
        queryClient.setQueryData<CreditsBalanceCache>(
          ["credits", "team", teamId],
          (old) => {
            if (!old) return old;
            const frozen = old.frozen ?? 0;
            const amt = result.amount;
            return {
              ...old,
              balance: result.teamBalanceAfter,
              available: result.teamBalanceAfter - frozen,
              totalEarned: old.totalEarned + amt,
            };
          },
        );
      }

      void queryClient.invalidateQueries({ queryKey: ["credits", "transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["teams"] });
    },
  });
}

/** 团队子账户 → 个人账户（依赖请求头 X-Team-Id） */
export function useTransferTeamToPersonal(teamId: string | null) {
  const queryClient = useQueryClient();
  const t = useTranslations("accountMenu");

  return useMutation({
    mutationFn: (amountCents: number) => {
      if (!teamId) {
        return Promise.reject(new Error(t("pickTeamFirst")));
      }
      return transferTeamToPersonal(amountCents, teamId);
    },
    onSuccess: (result) => {
      const tid = teamId ?? useContextStore.getState().currentTeamId;

      queryClient.setQueryData<CreditsBalanceCache>(
        ["credits", "personal", "omit-team"],
        (old) => {
          if (!old) return old;
          const frozen = old.frozen ?? 0;
          const amt = result.amount;
          return {
            ...old,
            balance: result.personalBalanceAfter,
            available: result.personalBalanceAfter - frozen,
            totalEarned: old.totalEarned + amt,
          };
        },
      );

      if (tid) {
        queryClient.setQueryData<CreditsBalanceCache>(
          ["credits", "team", tid],
          (old) => {
            if (!old) return old;
            const frozen = old.frozen ?? 0;
            const amt = result.amount;
            return {
              ...old,
              balance: result.teamBalanceAfter,
              available: result.teamBalanceAfter - frozen,
              totalSpent: old.totalSpent + amt,
            };
          },
        );
      }

      void queryClient.invalidateQueries({ queryKey: ["credits", "transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["teams"] });
    },
  });
}
