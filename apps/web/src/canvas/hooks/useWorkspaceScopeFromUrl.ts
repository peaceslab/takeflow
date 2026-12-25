'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@canvas/i18n/navigation';
import { useTeams } from '@canvas/hooks/api/useTeams';
import { useContextStore, type Workspace } from '@canvas/stores/contextStore';

export type WorkspaceScopeBasePath = '/flow' | '/flow/activity';

/** 列表 Tab：personal / team 画布 */
export type ListScope = Workspace;

export function parseWorkspaceScope(raw: string | null): Workspace {
  return raw === 'team' ? 'team' : 'personal';
}

export function parseListScope(raw: string | null): ListScope {
  if (raw === 'team') return 'team';
  return 'personal';
}

/** 列表页链接：始终带 scope，可与 folderId 等 query 并存 */
export function buildScopedListUrl(
  basePath: WorkspaceScopeBasePath,
  scope: ListScope,
  extra?: Record<string, string | undefined>,
): string {
  const params = new URLSearchParams();
  params.set('scope', scope);
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value) params.set(key, value);
    }
  }
  return `${basePath}?${params.toString()}`;
}

function isListScopeParamValid(raw: string | null): raw is ListScope {
  return raw === 'personal' || raw === 'team';
}

export function useWorkspaceScopeFromUrl(basePath: WorkspaceScopeBasePath) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const scopeParam = searchParams.get('scope');

  const workspace = useContextStore((s) => s.workspace);
  const setWorkspace = useContextStore((s) => s.setWorkspace);
  const currentTeamId = useContextStore((s) => s.currentTeamId);
  const setCurrentTeamId = useContextStore((s) => s.setCurrentTeamId);

  const { data: teams, isPending: teamsPending, isSuccess: teamsReady } =
    useTeams();
  const showTeamTab = (teams?.length ?? 0) > 0;

  /** setListScope 已更新，但 router.replace 尚未反映到 searchParams 时 */
  const [pendingScope, setPendingScope] = useState<ListScope | null>(null);
  const lastScopeParamRef = useRef<string | null>(null);

  const replaceScopeInUrl = useCallback(
    (nextScope: ListScope) => {
      const next = new URLSearchParams(searchParams.toString());
      next.set('scope', nextScope);
      // 切换 Tab 时留在旧文件夹会触发「文件夹与当前空间不匹配」
      next.delete('folderId');
      const query = next.toString();
      router.replace(query ? `${basePath}?${query}` : basePath);
    },
    [basePath, router, searchParams],
  );

  const ensureTeamId = useCallback(() => {
    if (!currentTeamId && teams?.[0]?.id) {
      setCurrentTeamId(teams[0].id);
    }
  }, [currentTeamId, teams, setCurrentTeamId]);

  const ensureTeamIdForTeamWorkspace = useCallback(
    (targetWorkspace: Workspace) => {
      if (targetWorkspace === 'team') ensureTeamId();
    },
    [ensureTeamId],
  );

  const activeOnPage = pathname === basePath;

  useEffect(() => {
    if (!activeOnPage) return;

    queueMicrotask(() => {
      if (teamsReady && !showTeamTab && scopeParam === 'team') {
        setPendingScope(null);
        replaceScopeInUrl('personal');
        return;
      }

      if (!isListScopeParamValid(scopeParam)) {
        setPendingScope(null);
        if (teamsPending) return;
        replaceScopeInUrl('personal');
        return;
      }

      if (scopeParam === 'team' && teamsPending) {
        if (workspace !== 'team') {
          setWorkspace('team');
        }
        ensureTeamIdForTeamWorkspace('team');
        return;
      }

      // Tab 点击后 URL 仍滞后
      if (pendingScope !== null) {
        if (scopeParam === pendingScope) {
          setPendingScope(null);
        } else {
          if (workspace !== pendingScope) {
            setWorkspace(pendingScope);
          }
          ensureTeamIdForTeamWorkspace(pendingScope);
          return;
        }
      }

      const scopeParamChanged = lastScopeParamRef.current !== scopeParam;
      lastScopeParamRef.current = scopeParam;

      if (scopeParamChanged) {
        const urlScope = parseWorkspaceScope(scopeParam);
        if (workspace !== urlScope) {
          setWorkspace(urlScope);
        }
        ensureTeamIdForTeamWorkspace(urlScope);
      } else {
        ensureTeamIdForTeamWorkspace(parseWorkspaceScope(scopeParam));
      }
    });
  }, [
    activeOnPage,
    scopeParam,
    showTeamTab,
    teams,
    teamsPending,
    teamsReady,
    currentTeamId,
    workspace,
    pendingScope,
    setWorkspace,
    setCurrentTeamId,
    replaceScopeInUrl,
    ensureTeamId,
    ensureTeamIdForTeamWorkspace,
  ]);

  const setListScope = useCallback(
    (nextScope: ListScope) => {
      if (nextScope === 'team' && !showTeamTab) {
        return;
      }

      if (nextScope === 'team' && !currentTeamId && teams?.[0]?.id) {
        setCurrentTeamId(teams[0].id);
      }

      setPendingScope(nextScope);
      setWorkspace(nextScope);
      replaceScopeInUrl(nextScope);
    },
    [
      showTeamTab,
      currentTeamId,
      teams,
      setCurrentTeamId,
      setWorkspace,
      replaceScopeInUrl,
    ],
  );

  /** 兼容旧调用：仅 personal/team */
  const setScope = useCallback(
    (nextScope: Workspace) => {
      setListScope(nextScope);
    },
    [setListScope],
  );

  const listScope: ListScope =
    pendingScope !== null ? pendingScope : parseListScope(scopeParam);

  const activeScope = workspace;

  const scopeReady =
    pendingScope === null
      ? parseWorkspaceScope(scopeParam) === workspace
      : workspace === pendingScope;

  const folderViewStale =
    pendingScope !== null && Boolean(searchParams.get('folderId'));

  return {
    scope: parseWorkspaceScope(scopeParam),
    listScope,
    activeScope,
    workspace,
    setScope,
    setListScope,
    showTeamTab,
    scopeReady,
    pendingScope,
    folderViewStale,
  };
}
