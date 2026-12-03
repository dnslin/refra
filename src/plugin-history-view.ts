// 正式 Refra 插件「历史会议列表与只读入口」纯视图渲染模块。
// 无 DOM 依赖、无 demo 数据、不暴露裸 DB ID、严格只读呈现后端有界历史列表。

import type {
  MeetingConclusion,
  MeetingHistory,
  MeetingHistoryCursor,
  MeetingHistoryListItem
} from './shared/plugin-contract.ts';
import type { ClientError } from './orca-bridge.ts';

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

export function formatClosedAtTime(closedAt: number | null): string {
  if (closedAt === null || !Number.isFinite(closedAt)) return '';
  const date = new Date(closedAt);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function mapHistoryOutcomeBadge(outcome: MeetingConclusion['outcome'] | null): {
  readonly badgeClass: string;
  readonly label: string;
} {
  if (outcome === 'consensus') {
    return { badgeClass: 'is-ok', label: '已达成共识' };
  }
  if (outcome === 'disagreement') {
    return { badgeClass: 'is-warn', label: '存在分歧' };
  }
  return { badgeClass: 'is-muted', label: '未形成结论' };
}

export function isZeroDispatchClosedMeeting(meeting: MeetingHistory): boolean {
  return (
    meeting.closedAt !== null &&
    meeting.phase === 'awaiting_dispatch' &&
    meeting.dispatchedCount === 0 &&
    meeting.answeredCount === 0
  );
}

export function mapClosedMeetingHeader(meeting: MeetingHistory): {
  readonly pillText: string;
  readonly pillClass: string;
  readonly footerMeta: string;
} {
  if (meeting.phase === 'consensus' && meeting.conclusion?.outcome === 'consensus') {
    return {
      pillText: '已结束 · 共识',
      pillClass: 'status-pill is-ok',
      footerMeta: '历史会议（只读 · 已达成共识）'
    };
  }
  if (meeting.phase === 'disagreement' || meeting.conclusion?.outcome === 'disagreement') {
    return {
      pillText: '已结束 · 存在分歧',
      pillClass: 'status-pill is-warn',
      footerMeta: '历史会议（只读 · 存在分歧）'
    };
  }
  if (isZeroDispatchClosedMeeting(meeting)) {
    return {
      pillText: '已结束 · 未讨论',
      pillClass: 'status-pill',
      footerMeta: '历史会议（只读 · 零派发关闭）'
    };
  }
  if (meeting.phase === 'stopped') {
    return {
      pillText: '已结束 · 已停止',
      pillClass: 'status-pill',
      footerMeta: '历史会议（只读 · 已停止）'
    };
  }
  if (meeting.phase === 'proposals_complete') {
    return {
      pillText: '已结束 · 首轮收齐',
      pillClass: 'status-pill',
      footerMeta: '历史会议（只读 · 未交叉讨论）'
    };
  }
  return {
    pillText: '已结束 · 未收口',
    pillClass: 'status-pill is-warn',
    footerMeta: '历史会议（只读）'
  };
}

export interface HistoryTopBarInput {
  readonly hasActiveMeeting: boolean;
  readonly hasUnsavedDraft: boolean;
  readonly historyCount: number;
  readonly hasMoreHistory: boolean;
  readonly drawerOpen: boolean;
  readonly closedAt: number | null;
  readonly canOpenDecisionPackage?: boolean;
}

export function renderHistoryTopBar(input: HistoryTopBarInput): string {
  const closedText = formatClosedAtTime(input.closedAt);
  const countText = input.hasMoreHistory ? `${input.historyCount}+` : String(input.historyCount);
  const decisionPackageBtnHtml =
    input.canOpenDecisionPackage === true && input.closedAt !== null
      ? `<button type="button" class="orca-btn orca-btn-solid is-compact" data-action="open-decision-package">
          ${renderIcon('package')}<span>完整决策包</span>
        </button>`
      : '';
  const listToggleHtml =
    input.historyCount > 0
      ? `<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="toggle-history-drawer" aria-expanded="${String(
          input.drawerOpen
        )}">
          ${renderIcon('history')}<span>${input.drawerOpen ? '收起列表' : `历史列表（${countText}）`}</span>
        </button>`
      : '';

  const returnBtnHtml = input.hasActiveMeeting
    ? `<button type="button" class="orca-btn ${
        decisionPackageBtnHtml ? 'orca-btn-outline' : 'orca-btn-solid'
      } is-compact" data-action="return-to-current">
        ${renderIcon('undo')}<span>返回当前会议</span>
      </button>`
    : `<button type="button" class="orca-btn orca-btn-outline is-compact" data-action="return-to-setup">
        ${renderIcon('edit')}<span>${input.hasUnsavedDraft ? '返回草稿配置' : '返回准备配置'}</span>
      </button>`;

  return `<section class="history-topbar" aria-label="历史会议导航">
    <div class="history-topbar-left">
      <span class="history-readonly-badge">${renderIcon('lock')}<span>历史只读</span></span>
      ${closedText ? `<span class="history-closed-time">结束于 ${escapeHtml(closedText)}</span>` : ''}
    </div>
    <div class="history-topbar-actions">
      ${decisionPackageBtnHtml}
      ${listToggleHtml}
      ${returnBtnHtml}
    </div>
  </section>`;
}

export function renderHistoryActiveMeetingNotice(): string {
  return `<section class="history-active-notice" role="status">
    ${renderIcon('info')}
    <span>当前有活动会议进行中，回看历史不会影响当前运行。</span>
  </section>`;
}

export interface HistoryListPanelInput {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly items: readonly MeetingHistoryListItem[];
  readonly nextCursor: MeetingHistoryCursor | null;
  readonly loadingMore: boolean;
  readonly error: ClientError | null;
  readonly selectedMeetingId: string | null;
  readonly hasActiveMeeting: boolean;
}

export function renderHistoryListPanel(input: HistoryListPanelInput): string {
  if (input.status === 'loading' && input.items.length === 0) {
    return `<section class="history-drawer" aria-label="历史会议列表">
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${renderIcon('history')}<span>正在读取历史会议…</span></div>
      </div>
    </section>`;
  }

  if (input.status === 'error' && input.items.length === 0) {
    return `<section class="history-drawer" aria-label="历史会议列表">
      <div class="orca-callout is-error" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>无法读取历史会议</span></div>
        <p>${escapeHtml(input.error?.message ?? '读取历史会议列表失败。')}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-history">
            ${renderIcon('refresh')}<span>重试</span>
          </button>
        </div>
      </div>
    </section>`;
  }

  if (input.items.length === 0) {
    return `<section class="history-drawer" aria-label="历史会议列表">
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${renderIcon('history')}<span>暂无历史会议记录</span></div>
        <p>当前项目还没有已结束的会议；结束归档后的会议结论与发言会在此只读保留。</p>
      </div>
    </section>`;
  }

  const itemsHtml = input.items
    .map((item, index) => {
      const badge = mapHistoryOutcomeBadge(item.outcome);
      const selected = item.meetingId === input.selectedMeetingId;
      const closedText = formatClosedAtTime(item.closedAt);
      return `<button type="button" class="history-item ${selected ? 'is-selected' : ''}" data-action="select-history-meeting" data-history-index="${index}" aria-current="${selected ? 'true' : 'false'}">
        <div class="history-item-head">
          <span class="history-item-topic">${escapeHtml(item.topic || '未命名议题')}</span>
          <span class="stance-pill ${badge.badgeClass}">${escapeHtml(badge.label)}</span>
        </div>
        <div class="history-item-meta">
          <span>${item.seatCount} 席位</span>
          ${closedText ? `<span class="stat-sep">·</span><span>${escapeHtml(closedText)}</span>` : ''}
        </div>
      </button>`;
    })
    .join('');

  const paginationErrorHtml =
    input.error && input.items.length > 0
      ? `<div class="proposal-inline-error" role="alert">
          <span>${escapeHtml(input.error.message)}</span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-history">重试</button>
        </div>`
      : '';

  const loadMoreHtml =
    input.nextCursor !== null
      ? `<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-history" ${
            input.loadingMore ? 'disabled' : ''
          }>
            ${renderIcon('refresh')}<span>${input.loadingMore ? '加载中…' : '加载更早历史'}</span>
          </button>
        </div>`
      : '';

  return `<section class="history-drawer" aria-label="历史会议列表">
    <div class="history-drawer-head">
      <span>历史会议（${input.items.length}${input.nextCursor ? '+' : ''}）</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="reload-history">
        ${renderIcon('refresh')}<span>刷新</span>
      </button>
    </div>
    <div class="history-list" role="list">${itemsHtml}</div>
    ${paginationErrorHtml}
    ${loadMoreHtml}
  </section>`;
}

export function renderRecentHistoryShortcutStrip(latest: MeetingHistoryListItem): string {
  const badge = mapHistoryOutcomeBadge(latest.outcome);
  const closedText = formatClosedAtTime(latest.closedAt);
  return `<section class="recent-history-strip" aria-label="最近历史会议">
    <div class="recent-history-info">
      <div class="recent-history-title-row">
        ${renderIcon('history')}
        <span class="recent-history-label">最近已结束会议</span>
        <span class="stance-pill ${badge.badgeClass}">${escapeHtml(badge.label)}</span>
      </div>
      <p class="recent-history-topic">${escapeHtml(latest.topic || '未命名议题')}${
        closedText ? ` · ${escapeHtml(closedText)}` : ''
      }</p>
    </div>
    <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="open-recent-history">
      <span>回看记录</span>
    </button>
  </section>`;
}

export function renderHistoryDetailError(error: ClientError): string {
  return `<div class="plugin-state-view">
    <section class="orca-callout is-error" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>无法读取历史会议详情</span></div>
      <p>${escapeHtml(error.message)}</p>
      <div class="callout-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-selected-history">
          ${renderIcon('refresh')}<span>重试</span>
        </button>
      </div>
    </section>
  </div>`;
}

export function renderHistoryDetailLoading(): string {
  return `<div class="plugin-state-view">
    <section class="orca-callout is-info" role="status" aria-live="polite">
      <div class="callout-title">${renderIcon('history')}<span>正在读取历史会议详情…</span></div>
      <p>正在加载该会议的结论、候选方案与正式发言记录。</p>
    </section>
  </div>`;
}
