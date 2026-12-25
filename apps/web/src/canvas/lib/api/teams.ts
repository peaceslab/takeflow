import { $delete, $get, $patch, $post } from './fetch';

export type TeamRole = 'super_admin' | 'admin' | 'member' | 'collaborator';

export const TEAM_ROLE_LABEL: Record<TeamRole, string> = {
  super_admin: '超管',
  admin: '管理员',
  member: '成员',
  collaborator: '协作者',
};

export function parseTeamRole(role: string | undefined | null): TeamRole | null {
  if (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'member' ||
    role === 'collaborator'
  ) {
    return role;
  }
  return null;
}

export function canManageTeamSettings(myRole: string | undefined | null): boolean {
  const r = parseTeamRole(myRole);
  return r === 'super_admin' || r === 'admin';
}

/** 超管或管理员可生成团队邀请链接（移除成员仍仅超管） */
export function canInviteTeamMembers(myRole: string | undefined | null): boolean {
  return canManageTeamSettings(myRole);
}

/** CR2：超管或管理员可查看团队维度消耗流水 */
export function canViewTeamConsumption(myRole: string | undefined | null): boolean {
  return canManageTeamSettings(myRole);
}

/** CR3：是否可将团队子账户划回个人 */
export function canTransferTeamToPersonal(
  myRole: string | undefined | null,
): boolean {
  return parseTeamRole(myRole) != null;
}

export function isTeamSuperAdmin(myRole: string | undefined | null): boolean {
  return parseTeamRole(myRole) === 'super_admin';
}

/** 是否可使用批量分配（super_admin 或 admin） */
export function canAllocateTeamCredits(
  myRole: string | undefined | null,
): boolean {
  const r = parseTeamRole(myRole);
  return r === 'super_admin' || r === 'admin';
}

export interface TeamInfo {
  id: string;
  name: string;
  created_by: string;
  creatorUsername: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
  myRole: TeamRole | string;
  joinedAt: string;
  /** 当前用户在该团队下的可用积分（分）；GET /teams 列表返回 */
  availableCredits?: number;
}

export interface TeamSummary {
  teamId: string;
  memberCount: number;
  totalCredits: number;
  /** 全员团队子账户可用积分（balance - frozen） */
  availableCredits?: number;
  /** 全员团队子账户累计消耗 */
  totalSpent?: number;
  /** 团队人数上限；缺省时前端只展示当前人数 */
  maxMembers?: number | null;
}

export interface TeamMember {
  userId: string;
  role: TeamRole | string;
  joinedAt: string;
  email: string;
  username: string | null;
  avatarUrl: string | null;
  /** 脱敏手机号，无手机时为 null；接口不返回明文 phone */
  phoneMasked: string | null;
  /** 团队账户余额（积分分，与 credit_accounts.balance 一致） */
  creditsBalance: number;
  /** 可用积分（balance - frozen） */
  creditsAvailable?: number;
  /** 该成员团队子账户累计消耗 */
  totalSpent?: number;
}

/** GET /teams/:id/members 分页响应 */
export interface TeamMembersPage {
  items: TeamMember[];
  hasMore: boolean;
  nextOffset: number;
}

export async function getTeams(): Promise<TeamInfo[]> {
  return $get('/teams');
}

export async function createTeam(input: {
  name: string;
  /** OSS 公网 URL，可选 */
  avatarUrl?: string;
}): Promise<TeamInfo> {
  return $post('/teams', input);
}

export async function updateTeam(
  teamId: string,
  input: {
    name?: string;
    avatarUrl?: string;
  },
): Promise<TeamInfo> {
  return $patch(`/teams/${teamId}`, input);
}

export async function getTeamSummary(teamId: string): Promise<TeamSummary> {
  return $get(`/teams/${teamId}/summary`);
}

export interface TeamCreditTransaction {
  id: string;
  userId: string;
  memberDisplayName: string;
  amount: number;
  balanceAfter: number;
  type: string;
  description?: string;
  createdAt: string;
}

/** GET /teams/:teamId/credit-transactions — 团队维度流水（仅 super_admin / admin） */
export async function getTeamCreditTransactions(
  teamId: string,
  params?: { page?: number; limit?: number; memberUserId?: string; type?: string },
): Promise<{
  data: TeamCreditTransaction[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  const query: Record<string, string | number> = {};
  if (params?.page != null) query.page = params.page;
  if (params?.limit != null) query.limit = params.limit;
  if (params?.memberUserId) query.memberUserId = params.memberUserId;
  if (params?.type) query.type = params.type;
  return $get(`/teams/${teamId}/credit-transactions`, { params: query });
}

const TEAM_LEDGER_EXPORT_TIMEOUT_MS = 180_000;

function filenameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const encoded = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return header.match(/filename="([^"]*)"/i)?.[1] ?? null;
}

/** GET /teams/:teamId/credit-transactions/export — 后端生成当前筛选的 Excel */
export async function downloadTeamCreditLedger(
  teamId: string,
  params?: { memberUserId?: string; type?: string },
): Promise<{
  blob: Blob;
  filename: string | null;
  truncated: boolean;
  total: number;
  limit: number;
}> {
  const query: Record<string, string> = {};
  if (params?.memberUserId) query.memberUserId = params.memberUserId;
  if (params?.type) query.type = params.type;
  const result = await $get<{ blob: Blob; headers: Headers }>(
    `/teams/${teamId}/credit-transactions/export`,
    { params: query, blob: true, blobMeta: true, timeout: TEAM_LEDGER_EXPORT_TIMEOUT_MS },
  );
  const total = Number(result.headers.get('X-Export-Total') ?? '');
  const limit = Number(result.headers.get('X-Export-Limit') ?? '');
  return {
    blob: result.blob,
    filename: filenameFromContentDisposition(result.headers.get('Content-Disposition')),
    truncated: result.headers.get('X-Export-Truncated') === '1',
    total: Number.isFinite(total) ? total : 0,
    limit: Number.isFinite(limit) ? limit : 0,
  };
}

/**
 * 分页拉取团队成员（与团队设置「活跃成员」、分镜制作人员选人共用接口）
 */
export async function getTeamMembersPage(
  teamId: string,
  params?: { limit?: number; offset?: number; q?: string },
): Promise<TeamMembersPage> {
  const limit = params?.limit ?? 30;
  const offset = params?.offset ?? 0;
  const query: Record<string, string | number> = { limit, offset };
  const q = params?.q?.trim();
  if (q) query.q = q;
  return $get<TeamMembersPage>(`/teams/${teamId}/members`, {
    params: query,
  });
}

/**
 * 拉取团队全部成员（多页串行，供积分分配等需全量的页面）。
 * `q` 与成员列表搜索一致，只返回名称 / 账号匹配的成员。
 */
export async function getTeamMembers(teamId: string, q?: string): Promise<TeamMember[]> {
  const acc: TeamMember[] = [];
  let offset = 0;
  const limit = 80;
  const keyword = q?.trim();
  for (;;) {
    const page = await getTeamMembersPage(teamId, {
      limit,
      offset,
      q: keyword || undefined,
    });
    acc.push(...page.items);
    if (!page.hasMore) break;
    if (page.nextOffset <= offset) break;
    offset = page.nextOffset;
  }
  return acc;
}

export interface TeamInviteLink {
  token: string;
  inviteUrl: string;
  expiresAt: string;
  maxUses: number;
  ttlKey?: '1d' | '7d' | '14d';
  validityLabelZh?: string;
  maxUsesLabelZh?: string;
  validitySummaryZh?: string;
}

export type CreateTeamInvitePayload = {
  ttlKey?: '1d' | '7d' | '14d';
  maxUses?: number;
};

export async function createTeamInvite(
  teamId: string,
  body?: CreateTeamInvitePayload,
): Promise<TeamInviteLink> {
  return $post(`/teams/${teamId}/invites`, body ?? {});
}

export interface BatchAllocateCreditsItem {
  userId?: string;
  creditAccountId?: string;
  targetBalance?: number;
}

export interface BatchAllocateCreditsPayload {
  mode: 'set' | 'add';
  items: BatchAllocateCreditsItem[];
  increment?: number;
}

/** POST /teams/:teamId/allocate-credits — super_admin/admin；与 DB RPC `team_batch_allocate_credits` 对应（积分为积分分） */
export async function batchAllocateCredits(
  teamId: string,
  payload: BatchAllocateCreditsPayload,
): Promise<Record<string, unknown>> {
  return $post(`/teams/${teamId}/allocate-credits`, payload);
}

/** DELETE /teams/:teamId/members/:memberUserId — 仅 super_admin；与 DB RPC `team_remove_member_reclaim_to_admin` 对应 */
export async function removeTeamMember(
  teamId: string,
  memberUserId: string,
): Promise<Record<string, unknown>> {
  return $delete(`/teams/${teamId}/members/${encodeURIComponent(memberUserId)}`);
}

/** PATCH /teams/:teamId/members/:memberUserId — 仅 super_admin 可指派 admin/member/collaborator */
export async function updateTeamMemberRole(
  teamId: string,
  memberUserId: string,
  role: 'admin' | 'member' | 'collaborator',
): Promise<{
  team_id: string;
  user_id: string;
  role: string;
  joined_at: string;
}> {
  return $patch(`/teams/${teamId}/members/${encodeURIComponent(memberUserId)}`, { role });
}

