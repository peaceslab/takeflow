import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import {
  batchAllocateCredits,
  createTeam,
  createTeamInvite,
  getTeams,
  getTeamCreditTransactions,
  getTeamMembers,
  getTeamMembersPage,
  getTeamSummary,
  removeTeamMember,
  updateTeam,
  updateTeamMemberRole,
} from '@canvas/lib/api/teams';
import type {
  BatchAllocateCreditsPayload,
  CreateTeamInvitePayload,
  TeamMember,
} from '@canvas/lib/api/teams';

export function useTeams(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['teams'],
    queryFn: getTeams,
    staleTime: 10_000,
    enabled: options?.enabled ?? true,
  });
}

export function useCreateTeam() {
  const queryClient = useQueryClient();
  const t = useTranslations('accountMenu');

  return useMutation({
    mutationFn: createTeam,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : t('createFailed');
      toast(message);
    },
  });
}

export function useUpdateTeam() {
  const queryClient = useQueryClient();
  const t = useTranslations('notices');

  return useMutation({
    mutationFn: async (params: {
      teamId: string;
      name?: string;
      avatarUrl?: string;
    }) =>
      updateTeam(params.teamId, {
        ...(params.name !== undefined ? { name: params.name } : {}),
        ...(params.avatarUrl !== undefined ? { avatarUrl: params.avatarUrl } : {}),
      }),
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['teams'] });
      if (variables.avatarUrl !== undefined && variables.name === undefined) {
        toast.success(t('teamAvatarUpdated'));
      } else {
        toast.success(t('teamNameUpdated'));
      }
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : t('teamUpdateFailed');
      toast.error(message);
    },
  });
}

export function useTeamCreditTransactions(
  teamId: string | null,
  page: number,
  limit: number,
  memberUserId: string | null,
  type: string | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [
      'teams',
      teamId,
      'credit-transactions',
      page,
      limit,
      memberUserId ?? '-',
      type ?? '-',
    ],
    queryFn: async () => {
      if (!teamId) throw new Error('teamId is required');
      return getTeamCreditTransactions(teamId, {
        page,
        limit,
        memberUserId: memberUserId ?? undefined,
        type: type ?? undefined,
      });
    },
    enabled: enabled && !!teamId,
    staleTime: 10_000,
  });
}

export function useTeamSummary(teamId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['teams', teamId, 'summary'],
    queryFn: async () => {
      if (!teamId) throw new Error('teamId is required');
      return getTeamSummary(teamId);
    },
    enabled: enabled && !!teamId,
    staleTime: 10_000,
  });
}

export function useTeamMembers(teamId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['teams', teamId, 'members'],
    queryFn: async () => {
      if (!teamId) throw new Error('teamId is required');
      return getTeamMembers(teamId);
    },
    enabled: enabled && !!teamId,
    staleTime: 10_000,
  });
}

const TEAM_MEMBERS_PAGE_SIZE = 30;

/**
 * 团队成员下滑分页（与 GET /teams/:id/members?limit&offset 一致）
 */
export function useTeamMembersInfinite(
  teamId: string | null,
  enabled: boolean,
  q?: string,
) {
  const keyword = q?.trim() ?? '';
  return useInfiniteQuery({
    queryKey: ['teams', teamId, 'members', 'infinite', TEAM_MEMBERS_PAGE_SIZE, keyword],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (!teamId) throw new Error('teamId is required');
      return getTeamMembersPage(teamId, {
        limit: TEAM_MEMBERS_PAGE_SIZE,
        offset: pageParam as number,
        q: keyword || undefined,
      });
    },
    getNextPageParam: (last) => (last.hasMore ? last.nextOffset : undefined),
    enabled: enabled && !!teamId,
    staleTime: 60_000,
  });
}

export function flattenTeamMembersPages(
  data: { pages: Array<{ items: TeamMember[] }> } | undefined,
): TeamMember[] {
  return data?.pages.flatMap((p) => p.items) ?? [];
}

export function useCreateTeamInvite() {
  return useMutation({
    mutationFn: async (params: { teamId: string; body?: CreateTeamInvitePayload }) =>
      createTeamInvite(params.teamId, params.body),
  });
}

export function useBatchAllocateCredits(teamId: string | null) {
  const queryClient = useQueryClient();
  const t = useTranslations('notices');

  return useMutation({
    mutationFn: async (payload: BatchAllocateCreditsPayload) => {
      if (!teamId) {
        throw new Error('teamId is required');
      }
      return batchAllocateCredits(teamId, payload);
    },
    onSuccess: async () => {
      if (!teamId) return;
      // v5 会 await 整个 onSuccess 后才结束 isPending；全量 await 四个 query 会拖很久。
      // 本页展示依赖 members（列表+管理员余额条）与 summary（人数等），等这两处 refetch 完成再松按钮；
      // 团队列表 / 个人积分流水 后台刷新即可。
      await Promise.all([
        queryClient.invalidateQueries({
          predicate: (q) =>
            Array.isArray(q.queryKey) &&
            q.queryKey[0] === 'teams' &&
            q.queryKey[1] === teamId &&
            q.queryKey[2] === 'members',
        }),
        queryClient.invalidateQueries({ queryKey: ['teams', teamId, 'summary'] }),
      ]);
      void queryClient.invalidateQueries({ queryKey: ['teams'] });
      void queryClient.invalidateQueries({ queryKey: ['credits'] });
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : t('teamAllocateFailed');
      toast.error(message);
    },
  });
}

export function useUpdateTeamMemberRole(teamId: string | null) {
  const queryClient = useQueryClient();
  const t = useTranslations('notices');

  return useMutation({
    mutationFn: async (params: {
      memberUserId: string;
      role: 'admin' | 'member' | 'collaborator';
    }) => {
      if (!teamId) {
        throw new Error('teamId is required');
      }
      return updateTeamMemberRole(teamId, params.memberUserId, params.role);
    },
    onSuccess: async () => {
      if (!teamId) return;
      await queryClient.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === 'teams' &&
          q.queryKey[1] === teamId &&
          q.queryKey[2] === 'members',
      });
      void queryClient.invalidateQueries({ queryKey: ['teams'] });
      toast.success(t('teamRoleUpdated'));
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : t('teamRoleUpdateFailed');
      toast.error(message);
    },
  });
}

export function useRemoveTeamMember(teamId: string | null) {
  const queryClient = useQueryClient();
  const t = useTranslations('notices');

  return useMutation({
    mutationFn: async (memberUserId: string) => {
      if (!teamId) {
        throw new Error('teamId is required');
      }
      return removeTeamMember(teamId, memberUserId);
    },
    onSuccess: async () => {
      if (!teamId) return;
      await Promise.all([
        queryClient.invalidateQueries({
          predicate: (q) =>
            Array.isArray(q.queryKey) &&
            q.queryKey[0] === 'teams' &&
            q.queryKey[1] === teamId &&
            q.queryKey[2] === 'members',
        }),
        queryClient.invalidateQueries({ queryKey: ['teams', teamId, 'summary'] }),
      ]);
      void queryClient.invalidateQueries({ queryKey: ['teams'] });
      void queryClient.invalidateQueries({ queryKey: ['credits'] });
      toast.success(t('teamMemberRemoved'));
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : t('teamMemberRemoveFailed');
      toast.error(message);
    },
  });
}

