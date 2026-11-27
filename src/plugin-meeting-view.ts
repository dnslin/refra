// 正式 Refra 插件「阶段映射、横向轮次步骤条与精简摘要列表行」纯视图渲染模块。
// 无 DOM 依赖、无 demo 示例数据，采用 Orca 原生统一分组列表替代高密度 420 字瀑布流。

import type {
  DiscussionStance,
  MeetingPhase,
  ProposalSeatStatus
} from './shared/plugin-contract.ts';
import { formatSeatRoleSummary, resolveAgentIconId } from './plugin-roles.ts';
import { extractStatementDigest } from './plugin-statement-reader.ts';

export type SeatProposalDisplayKind = 'undispatched' | 'waiting' | 'submitted' | 'attention';

export type MeetingViewTab = 'discussion' | 'conclusion';

export type RoundStepStatus = 'done' | 'warn' | 'working' | 'pending';

export interface RoundStepItem {
  readonly key: string;
  readonly shortLabel: string;
  readonly fullLabel: string;
  readonly status: RoundStepStatus;
  readonly active: boolean;
  readonly disabled?: boolean;
}

export interface MeetingSeatViewItem {
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly displayName: string;
  readonly role: string;
  readonly statusKind: SeatProposalDisplayKind;
  readonly statusText: string;
}

export interface ProposalStatementViewItem {
  readonly statementId: string;
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly authorName: string;
  readonly role: string;
  readonly kind: 'proposal' | 'discussion' | 'followup_answer';
  readonly stance?: DiscussionStance;
  readonly candidateRevision?: number;
  readonly highlighted?: boolean;
  readonly targetedForFollowup?: boolean;
  readonly canAskFollowup?: boolean;
  readonly followupDisabledNote?: string | null;
  /** 定向回答卡片的上下文（提问正文 + 被引用发言跳转） */
  readonly followupContextHtml?: string;
  /** 列表接口返回的简短预览 */
  readonly preview: string;
  /** 已通过 readStatement 分页读取并无损拼接的完整正文（未读取时为 null） */
  readonly loadedText: string | null;
  /** 讨论发言中由后端返回的明确修改建议 */
  readonly suggestion?: string;
  /** 后端 readStatement 返回的下一页偏移量（null 表示已读完或尚未读取） */
  readonly nextOffset: number | null;
  readonly expanded: boolean;
  readonly loadingFullText: boolean;
  readonly textLoadError: string | null;
}

export const DEFAULT_COLLAPSED_PREVIEW_UNITS = 160;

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

function renderAgentBadge(agentId: string, label: string, compact = true): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge${compact ? ' is-sm' : ''}" aria-hidden="true" title="${escapeHtml(
    label
  )}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

/**
 * 将后端权威 ProposalSeatStatus 映射为简洁中文席位状态。
 * 只有 answered 才视为“已提交”，reserved/dispatched 为“等待回报”，failed/unknown 为“需要处理”。
 */
export function mapProposalSeatStatus(status: ProposalSeatStatus | undefined): {
  readonly kind: SeatProposalDisplayKind;
  readonly text: string;
} {
  switch (status) {
    case 'answered':
      return { kind: 'submitted', text: '已提交' };
    case 'reserved':
    case 'dispatched':
      return { kind: 'waiting', text: '等待回报' };
    case 'failed':
    case 'unknown':
      return { kind: 'attention', text: '需要处理' };
    case 'waiting':
    default:
      return { kind: 'undispatched', text: '未派发' };
  }
}

export function mapDiscussionStance(stance: DiscussionStance): {
  readonly badgeClass: string;
  readonly label: string;
} {
  switch (stance) {
    case 'endorse':
      return { badgeClass: 'is-ok', label: '认可' };
    case 'object':
      return { badgeClass: 'is-error', label: '反对' };
    case 'abstain':
    default:
      return { badgeClass: 'is-muted', label: '弃权' };
  }
}

export function mapMeetingPhaseHeader(
  phase: MeetingPhase,
  roundNumber?: number,
  maxRounds?: number
): {
  readonly pillText: string;
  readonly pillClass: string;
  readonly footerMeta: string;
} {
  const hasMax =
    typeof maxRounds === 'number' && Number.isSafeInteger(maxRounds) && maxRounds >= 1;
  switch (phase) {
    case 'proposals_running':
      return {
        pillText: '首轮提案中',
        pillClass: 'status-pill is-working',
        footerMeta: '首轮独立提案进行中'
      };
    case 'proposals_complete':
      return {
        pillText: '首轮已收齐',
        pillClass: 'status-pill is-ok',
        footerMeta: '待进入交叉讨论'
      };
    case 'discussion_running': {
      const roundLabel = roundNumber
        ? hasMax
          ? `${roundNumber}/${maxRounds}`
          : `${roundNumber}`
        : '';
      return {
        pillText: roundLabel ? `交叉第 ${roundLabel} 轮` : '交叉讨论中',
        pillClass: 'status-pill is-working',
        footerMeta: roundLabel ? `交叉讨论第 ${roundLabel} 轮进行中` : '交叉讨论进行中'
      };
    }
    case 'consensus':
      return {
        pillText: '已达成共识',
        pillClass: 'status-pill is-ok',
        footerMeta: '全体在场成员已认可'
      };
    case 'disagreement':
      return {
        pillText: '存在分歧',
        pillClass: 'status-pill is-warn',
        footerMeta: '未达成全员共识'
      };
    case 'needs_attention':
      return {
        pillText: '需要处理',
        pillClass: 'status-pill is-warn',
        footerMeta: '部分席位待原主持核对'
      };
    case 'stopped':
      return {
        pillText: '已停止',
        pillClass: 'status-pill',
        footerMeta: '会议已停止（只读）'
      };
    case 'awaiting_dispatch':
    default:
      return {
        pillText: '待派发',
        pillClass: 'status-pill',
        footerMeta: '成员尚未派发'
      };
  }
}

/**
 * 按 UTF-16 code units 安全切片，不拆断代理对（emoji / 扩展汉字）。
 * 仅用于折叠态展示预览，不修改任何持久化正文。
 */
export function sliceUtf16Safe(text: string, maxUnits: number): {
  readonly preview: string;
  readonly truncated: boolean;
} {
  if (maxUnits <= 0) {
    return { preview: '', truncated: text.length > 0 };
  }
  if (text.length <= maxUnits) {
    return { preview: text, truncated: false };
  }
  let end = maxUnits;
  const lastCode = text.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return {
    preview: text.slice(0, end),
    truncated: true
  };
}

export function getSeatStatusDotClass(kind: SeatProposalDisplayKind): string {
  switch (kind) {
    case 'submitted':
      return 'status-ok';
    case 'waiting':
      return 'status-working';
    case 'attention':
      return 'status-warn';
    default:
      return 'status-idle';
  }
}

export function renderRoundStepper(steps: readonly RoundStepItem[]): string {
  if (steps.length === 0) return '';
  return `<nav class="round-stepper" aria-label="会议轮次进度">${steps
    .map((step, idx) => {
      const sep = idx > 0 ? '<span class="step-line" aria-hidden="true"></span>' : '';
      const dotCls =
        step.status === 'done'
          ? 'is-done'
          : step.status === 'warn'
            ? 'is-warn'
            : step.status === 'working'
              ? 'is-working'
              : '';
      const idAttr =
        step.key === 'conclusion'
          ? ' id="tab-conclusion"'
          : idx === 0
            ? ' id="tab-discussion"'
            : '';
      return `${sep}<button type="button" class="step-btn"${idAttr} data-action="select-round-step" data-round-key="${escapeHtml(
        step.key
      )}" ${step.active ? 'aria-current="step"' : ''} ${
        step.disabled ? 'disabled' : ''
      } title="${escapeHtml(step.fullLabel)}">
        <span class="step-dot ${dotCls}" aria-hidden="true"></span>
        <span>${escapeHtml(step.shortLabel)}</span>
      </button>`;
    })
    .join('')}</nav>`;
}

export function renderCompactMemberPills(seats: readonly MeetingSeatViewItem[]): string {
  return `<div class="member-compact-pills" role="list" aria-label="会议成员状态">${seats
    .map(
      (seat) => `<span class="member-compact-pill" role="listitem" title="${escapeHtml(
        `${seat.displayName} · ${seat.statusText}`
      )}">
        <span class="status-dot ${getSeatStatusDotClass(seat.statusKind)}" aria-hidden="true"></span>
        <span>${escapeHtml(seat.displayName)}</span>
      </span>`
    )
    .join('')}</div>`;
}

export function renderWaitingSeatDigestRow(seat: MeetingSeatViewItem): string {
  const roleSummary = formatSeatRoleSummary(seat.role);
  const pillCls =
    seat.statusKind === 'attention'
      ? 'is-warn'
      : seat.statusKind === 'waiting'
        ? 'is-working'
        : 'is-muted';
  const subText =
    seat.statusKind === 'attention'
      ? '派发失败或回报状态不明，请在原主持终端核对。'
      : seat.statusKind === 'waiting'
        ? '正在准备正式发言，入库后将自动显示摘要。'
        : '尚未派发任务。';
  const skeletonHtml =
    seat.statusKind === 'waiting'
      ? '<div class="skeleton-line"></div><div class="skeleton-line is-short"></div>'
      : '';

  return `<article class="digest-row is-waiting" data-meeting-seat-id="${escapeHtml(seat.seatId)}">
    <div class="digest-head">
      <div class="digest-author">
        ${renderAgentBadge(seat.agentId, seat.agentLabel, true)}
        <div class="digest-author-info">
          <span class="digest-name">${escapeHtml(seat.displayName || seat.agentLabel)}</span>
          <span class="digest-role">${escapeHtml(roleSummary.badgeLabel)}</span>
        </div>
      </div>
      <span class="stance-pill ${pillCls}">${escapeHtml(seat.statusText)}</span>
    </div>
    ${skeletonHtml}
    <p class="digest-excerpt">${escapeHtml(subText)}</p>
  </article>`;
}

/**
 * 渲染 Orca 原生统一分组列表中的单条发言摘要行（2–3 行精炼提要，无左侧彩条）。
 * 点击主体进入单篇沉浸阅读层，底栏保留「阅读全文」与「请成员回应」快捷入口。
 */
export function renderProposalStatementCard(item: ProposalStatementViewItem): string {
  const roleSummary = formatSeatRoleSummary(item.role);
  const sourceText = item.loadedText !== null ? item.loadedText : item.preview;
  const digest = extractStatementDigest(sourceText);

  let kindMetaHtml: string;
  if (item.kind === 'discussion' && item.stance) {
    const stanceInfo = mapDiscussionStance(item.stance);
    const revHtml =
      item.candidateRevision !== undefined
        ? `<span class="proposal-rev-tag">第 ${item.candidateRevision} 版</span>`
        : '';
    kindMetaHtml = `<div class="proposal-meta-group">
      ${revHtml}
      <span class="stance-pill ${stanceInfo.badgeClass}">${escapeHtml(stanceInfo.label)}</span>
    </div>`;
  } else if (item.kind === 'followup_answer') {
    const revHtml =
      item.candidateRevision !== undefined
        ? `<span class="proposal-rev-tag">第 ${item.candidateRevision} 版</span>`
        : '';
    kindMetaHtml = `<div class="proposal-meta-group">
      ${revHtml}
      <span class="stance-pill is-info">定向回答</span>
    </div>`;
  } else {
    kindMetaHtml = '<span class="stance-pill">首轮提案</span>';
  }

  const suggestionHtml = item.suggestion
    ? `<div class="digest-suggestion-strip"><strong>建议</strong><span>${escapeHtml(
        item.suggestion
      )}</span></div>`
    : '';

  const askBtnHtml = item.canAskFollowup
    ? `<button type="button" class="proposal-ask-btn ${
        item.targetedForFollowup ? 'is-targeted' : ''
      }" data-action="ask-followup" data-statement-id="${escapeHtml(item.statementId)}">
        ${renderIcon('reply')}
        <span>${item.targetedForFollowup ? '正在引用此发言' : '请成员回应'}</span>
      </button>`
    : item.followupDisabledNote
      ? `<span class="proposal-disabled-note">${escapeHtml(item.followupDisabledNote)}</span>`
      : '';

  return `<article class="digest-row ${item.highlighted ? 'is-highlighted' : ''} ${
    item.targetedForFollowup ? 'is-targeted' : ''
  }" id="stmt-${escapeHtml(item.statementId)}" data-statement-id="${escapeHtml(
    item.statementId
  )}" data-seat-id="${escapeHtml(item.seatId)}" data-statement-kind="${item.kind}" tabindex="-1">
    <button type="button" class="digest-row-trigger" data-action="open-reader" data-statement-id="${escapeHtml(
      item.statementId
    )}">
      <div class="digest-head">
        <div class="digest-author">
          ${renderAgentBadge(item.agentId, item.agentLabel, true)}
          <div class="digest-author-info">
            <span class="digest-name">${escapeHtml(item.authorName || item.agentLabel)}</span>
            <span class="digest-role ${
              roleSummary.presetId === 'custom' ? 'is-custom' : ''
            }">${escapeHtml(roleSummary.badgeLabel)}</span>
          </div>
        </div>
        ${kindMetaHtml}
      </div>
      <p class="digest-headline">${escapeHtml(digest.headline)}</p>
      ${digest.excerpt ? `<p class="digest-excerpt">${escapeHtml(digest.excerpt)}</p>` : ''}
      ${suggestionHtml}
    </button>
    ${item.followupContextHtml ?? ''}
    <div class="digest-foot">
      <button type="button" class="digest-read-btn" data-action="open-reader" data-statement-id="${escapeHtml(
        item.statementId
      )}">
        <span>阅读全文</span>
        ${renderIcon('chevron', 'digest-read-arrow')}
      </button>
      ${askBtnHtml}
    </div>
  </article>`;
}
