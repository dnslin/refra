// 正式 Refra 插件「最多交叉讨论轮数」纯视图与校验辅助模块。
// 无 DOM 依赖、无 demo 数据；仅做输入校验、简洁设置折叠组渲染与轮次进度文案映射，绝不推导投票或伪造历史上限。

import {
  defaultMaxDiscussionRounds,
  discussionRoundRange,
  type DiscussionRound
} from './shared/plugin-contract.ts';

export const DEFAULT_MAX_DISCUSSION_ROUNDS = defaultMaxDiscussionRounds;
export const MIN_DISCUSSION_ROUNDS = discussionRoundRange.min;
export const MAX_DISCUSSION_ROUNDS = discussionRoundRange.max;

export type RoundLimitParseResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly message: string };

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * 严格校验用户输入的最多交叉讨论轮数：仅接受十进制整数且在 [min, max] 范围内。
 * 绝不静默截断小数或钳位越界值，避免误导用户。
 */
export function parseDiscussionRoundLimitInput(
  rawValue: string,
  min = MIN_DISCUSSION_ROUNDS,
  max = MAX_DISCUSSION_ROUNDS
): RoundLimitParseResult {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: `请输入 ${min}–${max} 之间的整数。` };
  }
  if (!/^[+-]?\d+$/.test(trimmed)) {
    return { ok: false, message: `请输入整数（不允许小数或非数字），范围 ${min}–${max}。` };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return { ok: false, message: `最多交叉讨论轮数需在 ${min}–${max} 之间。` };
  }
  return { ok: true, value: parsed };
}

/**
 * 格式化进行中/已结束会议的交叉轮次展示。
 * 若旧会议未冻结上限（undefined / null），仅展示实际轮次，绝不编造“/3 轮”。
 */
export function formatDiscussionRoundLabel(
  roundNumber: number,
  maxRounds?: number | null
): string {
  if (typeof maxRounds === 'number' && Number.isSafeInteger(maxRounds) && maxRounds >= 1) {
    return `交叉第 ${roundNumber}/${maxRounds} 轮`;
  }
  return `交叉第 ${roundNumber} 轮`;
}

export function formatDiscussionRoundGroupTitle(
  roundNumber: number,
  candidateRevision: number,
  maxRounds?: number | null
): string {
  const roundPart =
    typeof maxRounds === 'number' && Number.isSafeInteger(maxRounds) && maxRounds >= 1
      ? `第 ${roundNumber}/${maxRounds} 轮`
      : `第 ${roundNumber} 轮`;
  return `交叉讨论 · ${roundPart}（第 ${candidateRevision} 版）`;
}

export function isAtDiscussionRoundLimit(
  roundNumber: number | undefined,
  maxRounds?: number | null
): boolean {
  return (
    typeof roundNumber === 'number' &&
    typeof maxRounds === 'number' &&
    Number.isSafeInteger(maxRounds) &&
    maxRounds >= 1 &&
    roundNumber >= maxRounds
  );
}

/**
 * 计算本轮交叉讨论的真实可用调用上限：原有预算划拨（allocatedCallLimit）+ 本轮新增追加（additionalCallLimit）。
 * 历史快照缺少 allocatedCallLimit 时按 0 兼容，累计预算仍严格以服务端 panel.budget 为准。
 */
export function getDiscussionRoundBudgetLimit(
  discussion: Pick<DiscussionRound, 'allocatedCallLimit' | 'additionalCallLimit'>
): number {
  return (discussion.allocatedCallLimit ?? 0) + discussion.additionalCallLimit;
}

export interface DiscussionSettingsFoldInput {
  readonly fieldName: string;
  readonly rawInputValue: string;
  readonly effectiveValue: number | null;
  readonly errorHtml: string;
  readonly disabled: boolean;
  readonly open: boolean;
  readonly min?: number;
  readonly max?: number;
}

/**
 * 渲染紧凑的「讨论设置」折叠组：折叠态标题直接显示当前轮数，展开后可修改并附一条简短说明。
 */
export function renderDiscussionSettingsFold(input: DiscussionSettingsFoldInput): string {
  const min = input.min ?? MIN_DISCUSSION_ROUNDS;
  const max = input.max ?? MAX_DISCUSSION_ROUNDS;
  const hasError = input.errorHtml.length > 0;
  const summaryBadge =
    input.effectiveValue !== null ? `最多 ${input.effectiveValue} 轮` : '需修正';

  return `<details class="constraints-fold discussion-settings-fold" ${
    input.open || hasError ? 'open' : ''
  }>
    <summary class="discussion-settings-summary">
      <span>讨论设置</span>
      <span class="discussion-settings-value ${hasError ? 'is-invalid' : ''}" id="discussion-rounds-summary">${escapeHtml(
        summaryBadge
      )}</span>
    </summary>
    <div class="field-group constraints-fold-body">
      <div class="round-limit-row">
        <label class="field-label" for="config-max-rounds">最多交叉讨论轮数</label>
        <input class="orca-input round-limit-input ${hasError ? 'is-invalid' : ''}" id="config-max-rounds" name="${escapeHtml(
          input.fieldName
        )}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${escapeHtml(
          input.rawInputValue
        )}" aria-describedby="config-max-rounds-help" aria-invalid="${String(hasError)}" ${
          input.disabled ? 'disabled' : ''
        }>
      </div>
      <p class="field-help" id="config-max-rounds-help">首轮独立提案不计入；仅作本场讨论轮数上限，不等于模型调用预算。</p>
      <span class="field-error-slot" data-error-for="${escapeHtml(input.fieldName)}">${
        input.errorHtml
      }</span>
    </div>
  </details>`;
}
