// 正式 Refra 插件「定向追问输入区、队列卡片与引用回看」纯视图与草稿辅助模块。
// 无 DOM 依赖、无 demo 示例数据、不自建业务状态机，仅忠实渲染服务端队列/回答事实与本地草稿保护交互。

import {
  maxFollowupQuestion,
  type FollowupItem,
  type FollowupPhase,
  type FollowupReminder,
  type PluginFailureCode,
  type PreparationSeat
} from './shared/plugin-contract.ts';
import type { ClientErrorCode } from './orca-bridge.ts';
import { formatSeatRoleSummary, resolveAgentIconId } from './plugin-roles.ts';
import { sliceUtf16Safe } from './plugin-meeting-view.ts';

export const MAX_FOLLOWUP_QUESTION_LENGTH = maxFollowupQuestion;

export function describeFollowupReason(
  code: ClientErrorCode | PluginFailureCode | undefined,
  fallbackMessage?: string
): string {
  switch (code) {
    case 'permission_required':
      return '当前插件未获自动提醒原主持权限，暂不可直接追问（需获批候选包启用）。';
    case 'followup_scope_denied':
      return '本场会议未授予面板追问范围，不可在面板提交追问。';
    case 'discussion_not_ready':
      return '首轮独立提案尚未收齐，盲提阶段暂不可定向追问。';
    case 'input_version_stale':
      return '该发言属于较早版本，仅支持对当前版本的正式发言发起追问。';
    case 'meeting_closed':
      return '会议已关闭归档，历史记录仅供只读回看。';
    case 'meeting_stopped':
      return '会议已停止，不可再提交新的定向追问。';
    case 'budget_required':
    case 'budget_exhausted':
      return '当前调用预算已用尽或未授权，需在原主持对话确认后再继续。';
    case 'followup_pending':
    case 'meeting_in_flight':
      return '目标席位当前正在处理任务，请等待回报后再试。';
    case 'concurrency_limit':
      return '已达当前并发上限，需等待在途任务完成后再派发。';
    case 'reminder_unavailable':
      return '当前无法自动提醒原主持，请在原主持对话核对。';
    case 'host_binding_required':
    case 'host_binding_expired':
    case 'host_binding_unverified':
      return '原主持会话状态待核验，暂不可自动提醒。';
    case 'not_implemented':
      return '当前版本尚未启用面板定向追问。';
    case 'member_failed':
      return '目标席位执行失败，请在原主持终端核对。';
    case 'followup_timeout':
      return '提交或响应超时，状态不明；请先刷新核对，切勿新建请求重复提交。';
    case 'receipt_pending':
    case 'transport_error':
      return '提交结果不明，草稿与原请求已保留；请刷新核对或按原请求重试。';
    case 'request_id_conflict':
      return '该请求编号与历史内容冲突，请取消后重新发起。';
    default:
      return fallbackMessage || '当前暂不可提交定向追问，请刷新核对会议状态。';
  }
}

export function mapFollowupPhaseStatus(
  phase: FollowupPhase,
  reminder: FollowupReminder,
  reason?: PluginFailureCode
): {
  readonly label: string;
  readonly detail: string;
  readonly reminderWarning: string | null;
} {
  if (phase === 'queued') {
    if (reminder === 'sent') {
      return {
        label: '已排队',
        detail: '已持久化排队；提醒信件已送达 Orca 收件箱，待原主持读取后按序派发（尚未派发给成员）。',
        reminderWarning: null
      };
    }
    if (reminder === 'failed') {
      return {
        label: '已排队',
        detail: '已持久化排队，等待原主持按序派发。',
        reminderWarning: '自动提醒原主持失败，请在原主持对话核对排队记录。'
      };
    }
    if (reminder === 'unknown') {
      return {
        label: '已排队',
        detail: '已持久化排队，等待原主持按序派发。',
        reminderWarning: '提醒原主持结果不明，请在原主持对话核对，切勿重复提交。'
      };
    }
    return {
      label: '已排队',
      detail: reason
        ? `已持久化排队（${describeFollowupReason(reason)}）`
        : '已持久化排队，等待原主持受理并按序派发。',
      reminderWarning: null
    };
  }
  if (phase === 'reserved') {
    return {
      label: '等待派发',
      detail: '原主持已受理并预留额度，正在准备向目标席位派发。',
      reminderWarning: null
    };
  }
  if (phase === 'dispatched') {
    return {
      label: '已派发',
      detail: '目标席位已正式收到任务，等待校验正式回答入库。',
      reminderWarning: null
    };
  }
  if (phase === 'answered') {
    return {
      label: '已回答',
      detail: '正式回答已入库（不替代常规发言或共识认可票）。',
      reminderWarning: null
    };
  }
  if (phase === 'unknown') {
    return {
      label: '需要处理',
      detail: reason
        ? describeFollowupReason(reason)
        : '派发或回报结果不明，已暂停自动重试；请在原主持终端核对。',
      reminderWarning: null
    };
  }
  if (phase === 'failed') {
    return {
      label: '需要处理',
      detail: reason ? describeFollowupReason(reason) : '成员执行失败，原追问记录已保留。',
      reminderWarning: null
    };
  }
  return {
    label: '已取消',
    detail: '该定向追问已取消，不再派发。',
    reminderWarning: null
  };
}

export function isActivePendingFollowup(item: Pick<FollowupItem, 'phase'>): boolean {
  return item.phase === 'queued' || item.phase === 'reserved' || item.phase === 'dispatched';
}

export interface FollowupDraftScope {
  readonly projectId: string;
  readonly meetingId: string;
  readonly inputVersion: number;
  readonly referenceStatementId: string;
}

export interface FollowupSubmitError {
  readonly code: string;
  readonly message: string;
  readonly retrySameRequest: boolean;
}

export interface FollowupDraftState {
  readonly scope: FollowupDraftScope;
  readonly requestId: string;
  readonly targetSeatId: string;
  readonly question: string;
  readonly open: boolean;
  readonly pendingSwitchStatementId: string | null;
  readonly submitting: boolean;
  readonly submitError: FollowupSubmitError | null;
}

export interface FollowupQuoteRefView {
  readonly statementId: string;
  readonly authorName: string;
  readonly preview: string;
}

export interface FollowupSeatOptionView {
  readonly seatId: string;
  readonly displayName: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly role: string;
  readonly busy?: boolean;
}

export interface FollowupComposerViewInput {
  readonly draft: FollowupDraftState | null;
  readonly seats: readonly FollowupSeatOptionView[];
  readonly referenceQuote: FollowupQuoteRefView | null;
  readonly pendingSwitchQuote: FollowupQuoteRefView | null;
  readonly capabilityDisabledReason: string | null;
}

export type FollowupCardStatusKind =
  | 'queued'
  | 'reserved'
  | 'dispatched'
  | 'answered'
  | 'failed'
  | 'unknown'
  | 'cancelled';

export interface FollowupQueueCardView {
  readonly followupId: string;
  readonly targetSeatName: string;
  readonly targetAgentId: string;
  readonly targetAgentLabel: string;
  readonly statusKind: FollowupCardStatusKind;
  readonly statusLabel: string;
  readonly statusDetail: string;
  readonly question: string;
  readonly quoteRef: FollowupQuoteRefView | null;
  readonly answerStatementId?: string | null;
  readonly reminderWarning?: string | null;
}

export interface CompactMemberPillItem {
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly displayName: string;
  readonly statusKind: 'undispatched' | 'waiting' | 'submitted' | 'attention';
  readonly statusText: string;
}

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

function renderIcon(name: string, cls = ''): string {
  return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function renderAgentBadge(agentId: string, label: string, compact = false): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge${compact ? ' is-sm' : ''}" aria-hidden="true" title="${escapeHtml(
    label
  )}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

let fallbackSeq = 0;

/**
 * 为一次新建追问草稿生成稳定的客户端 requestId（提交结果不明时原样复用，绝不盲目换新 ID）。
 */
export function createFollowupRequestId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `fu-${cryptoObj.randomUUID()}`;
  }
  fallbackSeq += 1;
  return `fu-${Date.now().toString(36)}-${fallbackSeq.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

/**
 * 从当前场次席位中选择合理默认追问目标：优先选择与被引用发言作者不同的首位席位，
 * 若本场仅一个席位或无法区分则选中该席位。绝不从全局 Agent 目录挑选。
 */
export function selectDefaultFollowupTargetSeat(
  seats: readonly Pick<PreparationSeat, 'seatId'>[],
  referenceAuthorSeatId?: string | null
): string {
  if (seats.length === 0) return '';
  if (referenceAuthorSeatId) {
    const other = seats.find((seat) => seat.seatId !== referenceAuthorSeatId);
    if (other) return other.seatId;
  }
  return seats[0]!.seatId;
}

export function isFollowupDraftScopeMatching(
  draft: FollowupDraftState | null,
  projectId: string,
  meetingId: string,
  inputVersion: number
): boolean {
  if (!draft) return false;
  return (
    draft.scope.projectId === projectId &&
    draft.scope.meetingId === meetingId &&
    draft.scope.inputVersion === inputVersion
  );
}

export function hasNonEmptyFollowupDraft(draft: FollowupDraftState | null): boolean {
  return Boolean(draft && draft.question.trim().length > 0);
}

export function createFollowupDraft(
  scope: FollowupDraftScope,
  targetSeatId: string,
  requestId = createFollowupRequestId()
): FollowupDraftState {
  return {
    scope,
    requestId,
    targetSeatId,
    question: '',
    open: true,
    pendingSwitchStatementId: null,
    submitting: false,
    submitError: null
  };
}

export function renderFollowupQuoteRef(ref: FollowupQuoteRefView): string {
  const sliced = sliceUtf16Safe(ref.preview, 110);
  const previewText = sliced.truncated ? `${sliced.preview}…` : sliced.preview;
  return `<button type="button" class="quote-ref" data-action="locate-statement" data-statement-id="${escapeHtml(
    ref.statementId
  )}">
    <span class="quote-ref-head">
      <span>引用 ${escapeHtml(ref.authorName)}</span>
      <span class="quote-ref-jump">定位原文</span>
    </span>
    <span class="quote-ref-excerpt">${escapeHtml(previewText)}</span>
  </button>`;
}

export function renderFollowupAnswerContext(
  question: string | undefined,
  quoteRef: FollowupQuoteRefView | null
): string {
  const parts: string[] = [];
  if (quoteRef) {
    parts.push(renderFollowupQuoteRef(quoteRef));
  }
  if (question) {
    parts.push(
      `<div class="msg-question-prompt"><strong>追问：</strong><span>${escapeHtml(question)}</span></div>`
    );
  }
  return parts.join('');
}

export function renderCompactMemberPills(seats: readonly CompactMemberPillItem[]): string {
  if (seats.length === 0) return '';
  return `<div class="member-compact-pills">${seats
    .map((seat) => {
      const dotCls =
        seat.statusKind === 'submitted'
          ? 'status-ok'
          : seat.statusKind === 'waiting'
            ? 'status-working'
            : seat.statusKind === 'attention'
              ? 'status-warn'
              : 'status-idle';
      return `<span class="member-pill" data-meeting-seat-id="${escapeHtml(seat.seatId)}">${renderAgentBadge(
        seat.agentId,
        seat.agentLabel,
        true
      )}<span class="member-pill-name">${escapeHtml(
        seat.displayName || seat.agentLabel
      )}</span><span class="status-dot ${dotCls}" aria-hidden="true"></span><small>${escapeHtml(
        seat.statusText
      )}</small></span>`;
    })
    .join('')}</div>`;
}

function getFollowupStatusPillClass(kind: FollowupCardStatusKind): string {
  switch (kind) {
    case 'answered':
      return 'is-ok';
    case 'dispatched':
    case 'reserved':
      return 'is-working';
    case 'failed':
    case 'unknown':
      return 'is-warn';
    case 'queued':
    case 'cancelled':
    default:
      return 'is-muted';
  }
}

export function renderFollowupQueueCard(item: FollowupQueueCardView): string {
  const pillCls = getFollowupStatusPillClass(item.statusKind);
  const statusIcon =
    item.statusKind === 'answered'
      ? 'check'
      : item.statusKind === 'failed' || item.statusKind === 'unknown'
        ? 'alert'
        : item.statusKind === 'dispatched' || item.statusKind === 'reserved'
          ? 'reply'
          : 'clock';
  const answerJumpHtml = item.answerStatementId
    ? `<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${escapeHtml(
        item.answerStatementId
      )}">查看回答</button>`
    : '';
  const reminderHtml = item.reminderWarning
    ? `<p class="followup-reminder-warn" role="status">${renderIcon('alert')}<span>${escapeHtml(
        item.reminderWarning
      )}</span></p>`
    : '';

  return `<article class="followup-card is-${item.statusKind}" tabindex="-1">
    <header class="followup-card-head">
      <span class="followup-target-group">
        ${renderAgentBadge(item.targetAgentId, item.targetAgentLabel, true)}
        <span class="followup-target-name">追问 → ${escapeHtml(item.targetSeatName)}</span>
      </span>
      <span class="followup-head-right">
        <span class="stance-pill ${pillCls}">${renderIcon(statusIcon)}<span>${escapeHtml(
          item.statusLabel
        )}</span></span>
        ${answerJumpHtml}
      </span>
    </header>
    ${item.quoteRef ? renderFollowupQuoteRef(item.quoteRef) : ''}
    <div class="followup-question">${escapeHtml(item.question)}</div>
    ${item.statusDetail ? `<p class="followup-meta">${escapeHtml(item.statusDetail)}</p>` : ''}
    ${reminderHtml}
  </article>`;
}

export function renderFollowupComposer(input: FollowupComposerViewInput): string {
  const { draft, seats, referenceQuote, pendingSwitchQuote, capabilityDisabledReason } = input;
  if (!draft) return '';
  const retryingOriginal = Boolean(draft.submitError?.retrySameRequest);
  const locked = draft.submitting || retryingOriginal;

  // 收起但保留非空草稿时展示紧凑单行恢复条，避免草稿静默丢失或被误绑到新引用
  if (!draft.open) {
    if (!hasNonEmptyFollowupDraft(draft)) return '';
    const sliced = sliceUtf16Safe(draft.question.trim(), 48);
    const preview = sliced.truncated ? `${sliced.preview}…` : sliced.preview;
    const authorLabel = referenceQuote ? referenceQuote.authorName : '原发言';
    return `<div class="draft-restore-bar" id="followup-draft-restore" role="region" aria-label="已保留的追问草稿">
      <span class="draft-restore-text">草稿已保留（引用 ${escapeHtml(authorLabel)}）：${escapeHtml(
        preview
      )}</span>
      <div class="draft-restore-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="resume-followup-draft">继续编辑</button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="discard-followup-draft" ${locked ? 'disabled' : ''}>丢弃</button>
      </div>
    </div>`;
  }

  let guardHtml = '';
  if (
    draft.pendingSwitchStatementId &&
    draft.pendingSwitchStatementId !== draft.scope.referenceStatementId
  ) {
    const oldAuthor = referenceQuote ? referenceQuote.authorName : '原发言';
    const newAuthor = pendingSwitchQuote ? pendingSwitchQuote.authorName : '新发言';
    guardHtml = `<div class="composer-switch-guard" role="alert">
      <p>当前草稿绑定在「${escapeHtml(oldAuthor)}」的发言。切换引用至「${escapeHtml(
        newAuthor
      )}」会清空未提交内容：</p>
      <div class="composer-switch-actions">
        <button type="button" class="orca-btn orca-btn-solid is-compact" data-action="confirm-switch-followup">清空草稿并切换</button>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="cancel-switch-followup">留在原引用</button>
      </div>
    </div>`;
  }

  const disabledBlockReason = retryingOriginal ? null : capabilityDisabledReason;
  const errorHtml = draft.submitError
    ? `<div class="composer-inline-error" role="alert">
        <span>${escapeHtml(draft.submitError.message)}</span>
      </div>`
    : disabledBlockReason
      ? `<div class="composer-inline-note" role="status">
          <span>${escapeHtml(disabledBlockReason)}</span>
        </div>`
      : '';

  const quotePreview = referenceQuote
    ? (() => {
        const sliced = sliceUtf16Safe(referenceQuote.preview, 90);
        return `<strong>引用 ${escapeHtml(referenceQuote.authorName)}：</strong><span>${escapeHtml(
          sliced.truncated ? `${sliced.preview}…` : sliced.preview
        )}</span>`;
      })()
    : '<strong>已引用所选正式发言</strong>';

  const targetDisabled = locked;
  const seatChipsHtml = seats
    .map((seat) => {
      const roleSummary = formatSeatRoleSummary(seat.role);
      const isSelected = draft.targetSeatId === seat.seatId;
      const displayLabel = seat.displayName || seat.agentLabel;
      const showAgent =
        seat.displayName.trim() !== '' && seat.displayName.trim() !== seat.agentLabel.trim();
      const titleText = `${displayLabel}${showAgent ? ` · ${seat.agentLabel}` : ''}（${
        roleSummary.badgeLabel
      }）${seat.busy ? ' · 忙碌' : ''}`;
      return `<button type="button" class="target-seat-chip ${
        isSelected ? 'is-selected' : ''
      }" data-action="select-followup-target" data-seat-id="${escapeHtml(
        seat.seatId
      )}" aria-pressed="${String(isSelected)}" title="${escapeHtml(titleText)}" ${
        targetDisabled ? 'disabled' : ''
      }>
        ${renderAgentBadge(seat.agentId, seat.agentLabel, true)}
        <span class="target-seat-name">${escapeHtml(displayLabel)}</span>
        <span class="target-seat-role">${escapeHtml(roleSummary.badgeLabel)}</span>
        ${seat.busy ? '<span class="target-seat-busy">忙碌</span>' : ''}
      </button>`;
    })
    .join('');

  const canSubmit =
    !draft.submitting &&
    !disabledBlockReason &&
    draft.targetSeatId.length > 0 &&
    draft.question.trim().length > 0;

  const submitLabel = draft.submitting
    ? '提交中…'
    : draft.submitError?.retrySameRequest
      ? '重试原请求'
      : '提交追问';

  return `<form class="composer" id="followup-form" aria-label="定向追问" novalidate>
    <div class="composer-head">
      <span class="composer-title">${renderIcon('reply')}<span>定向追问</span></span>
      <div class="composer-head-actions">
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="collapse-followup" title="收起并保留草稿（Esc）" ${
          draft.submitting ? 'disabled' : ''
        }>收起</button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="cancel-followup" title="取消并清空草稿" ${
          locked ? 'disabled' : ''
        }>取消</button>
      </div>
    </div>
    ${guardHtml}
    ${errorHtml}
    <div class="composer-quote">${quotePreview}</div>
    <div class="composer-target-section">
      <span class="composer-target-label" id="followup-target-label">点名目标</span>
      <div class="composer-target-chips" id="followup-target-seat" role="group" aria-labelledby="followup-target-label">
        ${seatChipsHtml}
      </div>
    </div>
    <textarea class="orca-textarea composer-textarea" id="followup-question-input" name="question" rows="2" maxlength="${MAX_FOLLOWUP_QUESTION_LENGTH}" aria-label="追问内容" placeholder="输入具体追问内容…" ${
      locked || Boolean(disabledBlockReason) ? 'disabled' : ''
    }>${escapeHtml(draft.question)}</textarea>
    <div class="composer-foot">
      <span class="composer-hint">仅目标席位回应 · Cmd/Ctrl+Enter · Esc 收起</span>
      <button type="submit" class="orca-btn orca-btn-solid is-compact" id="followup-submit-btn" ${
        canSubmit ? '' : 'disabled'
      }>${renderIcon('arrow')}<span>${submitLabel}</span></button>
    </div>
  </form>`;
}
