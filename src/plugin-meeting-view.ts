// 正式 Refra 插件「讨论时间线与阶段映射」纯视图渲染模块。
// 无 DOM 依赖、无 demo 示例数据，区分首轮独立提案与交叉讨论各轮，支持来源引用、态度标签与长文无损分页。

import type {
  DiscussionStance,
  MeetingPhase,
  ProposalSeatStatus
} from './shared/plugin-contract.ts';
import { formatSeatRoleSummary, resolveAgentIconId } from './plugin-roles.ts';

export type SeatProposalDisplayKind = 'undispatched' | 'waiting' | 'submitted' | 'attention';

export type MeetingViewTab = 'discussion' | 'conclusion';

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

export const DEFAULT_COLLAPSED_PREVIEW_UNITS = 420;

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

function renderAgentBadge(agentId: string, label: string): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge" aria-hidden="true" title="${escapeHtml(label)}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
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

export function renderMeetingSeatRow(seat: MeetingSeatViewItem): string {
  const roleSummary = formatSeatRoleSummary(seat.role);
  const dotClass = getSeatStatusDotClass(seat.statusKind);
  return `<div class="member-row" data-meeting-seat-id="${escapeHtml(seat.seatId)}">
    <div class="member-id">
      ${renderAgentBadge(seat.agentId, seat.agentLabel)}
      <span class="member-name">${escapeHtml(seat.displayName || seat.agentLabel)}</span>
      <span class="seat-role-badge ${
        roleSummary.presetId === 'custom' ? 'is-custom' : ''
      }">${escapeHtml(roleSummary.badgeLabel)}</span>
    </div>
    <span class="member-state is-${seat.statusKind}">
      <span class="status-dot ${dotClass}" aria-hidden="true"></span>
      <span>${escapeHtml(seat.statusText)}</span>
    </span>
  </div>`;
}

export function renderMeetingTabs(
  activeTab: MeetingViewTab,
  conclusionTabLabel: string
): string {
  return `<div class="panel-tabs" role="tablist" aria-label="会议视图">
    <button type="button" role="tab" class="panel-tab" id="tab-discussion" aria-selected="${String(
      activeTab === 'discussion'
    )}" data-action="switch-meeting-tab" data-meeting-tab="discussion">讨论记录</button>
    <button type="button" role="tab" class="panel-tab" id="tab-conclusion" aria-selected="${String(
      activeTab === 'conclusion'
    )}" data-action="switch-meeting-tab" data-meeting-tab="conclusion">${escapeHtml(
      conclusionTabLabel
    )}</button>
  </div>`;
}

/**
 * 渲染单条真实发言卡片（支持首轮独立提案与交叉讨论表态发言，延续 UI-v2 层级，无假“请成员回应”按钮）。
 */
export function renderProposalStatementCard(
  item: ProposalStatementViewItem,
  previewLimit = DEFAULT_COLLAPSED_PREVIEW_UNITS
): string {
  const roleSummary = formatSeatRoleSummary(item.role);
  const displaySource = item.expanded && item.loadedText !== null ? item.loadedText : item.preview;
  const sliced = item.expanded
    ? { preview: displaySource, truncated: false }
    : sliceUtf16Safe(displaySource, previewLimit);
  const visibleText = sliced.truncated ? `${sliced.preview}…` : sliced.preview;
  const hasMorePages = item.expanded && item.loadedText !== null && item.nextOffset !== null;

  let kindMetaHtml: string;
  if (item.kind === 'discussion' && item.stance) {
    const stanceInfo = mapDiscussionStance(item.stance);
    const revHtml =
      item.candidateRevision !== undefined
        ? `<span class="proposal-rev-tag">第 ${item.candidateRevision} 版</span>`
        : '';
    kindMetaHtml = `<div class="proposal-meta-group">
      <span class="stance-pill ${stanceInfo.badgeClass}">${escapeHtml(stanceInfo.label)}</span>
      ${revHtml}
    </div>`;
  } else if (item.kind === 'followup_answer') {
    const revHtml =
      item.candidateRevision !== undefined
        ? `<span class="proposal-rev-tag">第 ${item.candidateRevision} 版</span>`
        : '';
    kindMetaHtml = `<div class="proposal-meta-group">
      <span class="stance-pill is-info">定向回答</span>
      ${revHtml}
    </div>`;
  } else {
    kindMetaHtml = '<span class="proposal-kind-tag">首轮提案</span>';
  }

  const suggestionHtml =
    item.expanded && item.suggestion
      ? `<div class="proposal-suggestion"><strong>修改建议：</strong><span>${escapeHtml(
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

  return `<article class="proposal-card ${item.highlighted ? 'is-highlighted' : ''} ${
    item.targetedForFollowup ? 'is-targeted' : ''
  }" id="stmt-${escapeHtml(
    item.statementId
  )}" data-statement-id="${escapeHtml(item.statementId)}" data-seat-id="${escapeHtml(
    item.seatId
  )}" data-statement-kind="${item.kind}" tabindex="-1">
    <header class="proposal-head">
      <div class="proposal-author-group">
        ${renderAgentBadge(item.agentId, item.agentLabel)}
        <div class="proposal-author-text">
          <span class="proposal-author">${escapeHtml(item.authorName || item.agentLabel)}</span>
          <span class="proposal-author-role ${
            roleSummary.presetId === 'custom' ? 'is-custom' : ''
          }">${escapeHtml(roleSummary.badgeLabel)}</span>
        </div>
      </div>
      ${kindMetaHtml}
    </header>
    ${item.followupContextHtml ?? ''}
    <div class="proposal-body">
      <div class="proposal-text">${escapeHtml(visibleText)}</div>
      ${suggestionHtml}
      ${
        item.loadingFullText && item.loadedText === null
          ? `<p class="proposal-loading">正在读取完整发言…</p>`
          : ''
      }
      ${
        item.textLoadError
          ? `<div class="proposal-inline-error" role="alert">
              <span>${escapeHtml(item.textLoadError)}</span>
              <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(
                item.statementId
              )}">重试</button>
            </div>`
          : ''
      }
      <div class="proposal-actions">
        <button type="button" class="proposal-expand-btn" data-action="toggle-statement" data-statement-id="${escapeHtml(
          item.statementId
        )}" aria-expanded="${String(item.expanded)}" ${
          item.loadingFullText && !item.expanded ? 'disabled' : ''
        }>
          ${renderIcon('chevron', item.expanded ? 'is-rotated' : '')}
          <span>${item.expanded ? '收起' : '查看全文'}</span>
        </button>
        ${
          hasMorePages
            ? `<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(
                item.statementId
              )}" ${item.loadingFullText ? 'disabled' : ''}>
                ${renderIcon('refresh')}<span>${item.loadingFullText ? '加载中…' : '加载后续正文'}</span>
              </button>`
            : ''
        }
        ${askBtnHtml}
      </div>
    </div>
  </article>`;
}
