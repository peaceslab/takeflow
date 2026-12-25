import { $get, $post } from "./fetch";

/**
 * 获取当前上下文积分余额（`$get` 会按 localStorage 中的团队选择附带 `X-Team-Id`；无则个人）
 */
export async function getCredits(): Promise<{
  balance: number;
  frozen: number;
  available: number;
  totalEarned: number;
  totalSpent: number;
}> {
  return $get("/credits");
}

/** 指定团队的积分子账户（显式 X-Team-Id，与 workspace 无关） */
export async function getCreditsForTeam(teamId: string): Promise<{
  balance: number;
  frozen: number;
  available: number;
  totalEarned: number;
  totalSpent: number;
}> {
  return $get('/credits', { teamIdHeaderOverride: teamId });
}

/** 个人账户积分（忽略当前侧栏团队上下文，不携带 X-Team-Id） */
export async function getCreditsPersonal(): Promise<{
  balance: number;
  frozen: number;
  available: number;
  totalEarned: number;
  totalSpent: number;
}> {
  return $get("/credits", { omitTeamContext: true });
}

/** GET /credits/payment-unlock — 个人是否已通过任意一次付费解锁（与团队上下文无关） */
export async function getPaymentUnlock(): Promise<{ unlockedByPayment: boolean }> {
  return $get("/credits/payment-unlock", { omitTeamContext: true });
}

/**
 * 定价规则（五维：provider + model + generationMode + resolution + hasSound）
 */
export interface PricingRule {
  provider: string;
  model: string;
  generationMode: string;
  resolution: string;
  hasSound: boolean;
  creditsPerUnit: number;
  unitType:
    | "per_task"
    | "per_item"
    | "per_second"
    | "per_million_tokens"
    | "per_character_tier"
    | "per_llm_tokens"
    | "per_minimax_h3"
    | "per_video_enhance"
    | "per_video_interpolation";
  tierConfig?: {
    countMode?: "all_chars" | "no_whitespace";
    maxChars?: number;
    overflowPolicy?: "reject";
    /** 字符阶梯定价（per_character_tier）；LLM token 定价不使用 */
    tiers?: Array<{ min: number; max: number; creditsCents: number }>;
    /** per_llm_tokens：输出侧百万 token 单价（积分分） */
    outputCreditsPerMillion?: number;
  };
}

/**
 * 获取所有定价规则
 */
export async function getCreditsPricing(): Promise<PricingRule[]> {
  return $get("/credits/pricing");
}

/**
 * 查询积分流水（分页）
 * @param teamId 选中团队时传入，仅返回该团队下本人子账户流水；不传为个人账户
 */
export async function getCreditsTransactions(
  page = 1,
  limit = 20,
  teamId?: string | null,
): Promise<{
  data: Array<{
    id: string;
    amount: number;
    balanceAfter: number;
    type: string;
    referenceType?: string;
    referenceId?: string;
    projectId?: string;
    description?: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
  }>;
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (teamId) {
    params.set("teamId", teamId);
  }
  return $get(`/credits/transactions?${params.toString()}`, {
    omitTeamContext: true,
  });
}

/** POST /credits/transfer-to-team — 须带目标团队 X-Team-Id；amountCents 为积分分 */
export async function transferPersonalToTeam(
  amountCents: number,
  teamId: string,
): Promise<{
  personalBalanceAfter: number;
  teamBalanceAfter: number;
  amount: number;
}> {
  return $post(
    "/credits/transfer-to-team",
    { amountCents },
    { teamIdHeaderOverride: teamId, omitTeamContext: true },
  );
}

/** POST /credits/transfer-to-personal — 须带目标团队 X-Team-Id；amountCents 为积分分 */
export async function transferTeamToPersonal(
  amountCents: number,
  teamId: string,
): Promise<{
  personalBalanceAfter: number;
  teamBalanceAfter: number;
  amount: number;
}> {
  return $post(
    "/credits/transfer-to-personal",
    { amountCents },
    { teamIdHeaderOverride: teamId, omitTeamContext: true },
  );
}
