// 正式 Refra 插件「左→右扇入充能总线与双向粘性色块矩阵」纯视图模块。
// 无 DOM 依赖、无 demo 数据、严格忠实呈现服务端席位进度与立场事实，适配 2–12 席位与 1–10 轮次。

import type { DiscussionStance, ProposalSeatStatus } from './shared/plugin-contract.ts';
import { resolveAgentIconId } from './plugin-roles.ts';

export type VisualGraphMode = 'bus' | 'matrix';

export type VisualNodeStateKey =
  | 'endorse'
  | 'object'
  | 'abstain'
  | 'submitted'
  | 'waiting'
  | 'attention'
  | 'pending'
  | 'empty';

export interface VisualSeatInfo {
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly displayName: string;
  readonly roleLabel: string;
}

export interface VisualBusSeatNode {
  readonly seat: VisualSeatInfo;
  readonly stateKey: VisualNodeStateKey;
  readonly stateLabel: string;
  readonly statementId?: string;
}

export interface VisualBusInput {
  readonly roundKey: string;
  readonly roundLabel: string;
  readonly coreRatioText: string;
  readonly coreSubLabel: string;
  readonly seats: readonly VisualBusSeatNode[];
  readonly selectedSeatId: string | null;
  readonly chargeEpoch: number;
}

export interface VisualMatrixCell {
  readonly roundKey: string;
  readonly roundLabel: string;
  readonly stateKey: VisualNodeStateKey;
  readonly stateLabel: string;
  readonly statementId?: string;
  readonly inspectText: string;
  readonly flipped?: boolean;
}

export interface VisualMatrixColumn {
  readonly roundKey: string;
  readonly shortLabel: string;
  readonly isActive: boolean;
  readonly counts: Readonly<Record<VisualNodeStateKey, number>>;
}

export interface VisualMatrixRow {
  readonly seat: VisualSeatInfo;
  readonly cells: readonly VisualMatrixCell[];
}

export interface VisualMatrixInput {
  readonly columns: readonly VisualMatrixColumn[];
  readonly rows: readonly VisualMatrixRow[];
  readonly selectedSeatId: string | null;
  readonly defaultInspectHtml: string;
  readonly hasUnloadedStatements: boolean;
}

export interface VisualStageInput {
  readonly mode: VisualGraphMode;
  readonly bus: VisualBusInput;
  readonly matrix: VisualMatrixInput;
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

function renderAgentBadge(agentId: string, label: string, size: 'sm' | 'xs' = 'sm'): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge is-${size}" aria-hidden="true" title="${escapeHtml(label)}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

export function mapProposalStatusToVisualState(status: ProposalSeatStatus | undefined): {
  readonly key: VisualNodeStateKey;
  readonly label: string;
} {
  switch (status) {
    case 'answered':
      return { key: 'submitted', label: '已提交' };
    case 'reserved':
    case 'dispatched':
      return { key: 'waiting', label: '思考中' };
    case 'failed':
    case 'unknown':
      return { key: 'attention', label: '需处理' };
    case 'waiting':
    default:
      return { key: 'pending', label: '未派发' };
  }
}

export function mapStanceToVisualState(stance: DiscussionStance): {
  readonly key: VisualNodeStateKey;
  readonly label: string;
} {
  switch (stance) {
    case 'endorse':
      return { key: 'endorse', label: '认可' };
    case 'object':
      return { key: 'object', label: '反对' };
    case 'abstain':
    default:
      return { key: 'abstain', label: '弃权' };
  }
}

function iconForMatrixState(key: VisualNodeStateKey): string {
  switch (key) {
    case 'endorse':
      return 'check';
    case 'object':
      return 'x';
    case 'submitted':
      return 'dot';
    case 'waiting':
      return 'loader';
    case 'attention':
      return 'alert';
    case 'abstain':
    case 'pending':
    case 'empty':
    default:
      return 'minus';
  }
}

const METER_ORDER: readonly VisualNodeStateKey[] = [
  'endorse',
  'submitted',
  'waiting',
  'object',
  'attention',
  'abstain',
  'pending'
];

export function renderChargingBus(input: VisualBusInput): string {
  const seatCount = input.seats.length;
  if (seatCount === 0) return '';

  // 3 档密度自适应，确保 2–12 席位全部一屏可见、不重叠、不产生嵌套滚动条
  const densityCls = seatCount >= 7 ? 'is-ultra' : seatCount >= 5 ? 'is-dense' : '';
  const badgeSize: 'sm' | 'xs' = seatCount >= 7 ? 'xs' : 'sm';

  const counts: Record<VisualNodeStateKey, number> = {
    endorse: 0,
    object: 0,
    abstain: 0,
    submitted: 0,
    waiting: 0,
    attention: 0,
    pending: 0,
    empty: 0
  };
  for (const item of input.seats) {
    counts[item.stateKey] += 1;
  }

  const meterHtml = METER_ORDER.filter((k) => counts[k] > 0)
    .map((k) => `<span class="hub-meter-seg is-${k}" style="flex-grow:${counts[k]}"></span>`)
    .join('');

  const seatsHtml = input.seats
    .map((item) => {
      const { seat, stateKey, stateLabel } = item;
      const isSelected = input.selectedSeatId === seat.seatId;
      const isDim = Boolean(input.selectedSeatId && !isSelected);
      const titleText = `${seat.displayName}${seat.roleLabel ? `（${seat.roleLabel}）` : ''} · ${stateLabel}`;
      return `<button type="button"
        class="bus-seat-node ${isSelected ? 'is-selected' : ''} ${isDim ? 'is-dim' : ''}"
        data-action="toggle-seat-filter"
        data-seat-id="${escapeHtml(seat.seatId)}"
        data-hover-seat="${escapeHtml(seat.seatId)}"
        data-wire-state="${stateKey}"
        title="${escapeHtml(titleText)}"
        aria-pressed="${String(isSelected)}">
        ${renderAgentBadge(seat.agentId, seat.agentLabel, badgeSize)}
        <span class="bus-seat-text">
          <span class="bus-seat-name">${escapeHtml(seat.displayName)}</span>
          <span class="bus-seat-state">
            <span class="mini-dot is-${stateKey}" aria-hidden="true"></span>
            <span class="bus-seat-state-label">${escapeHtml(stateLabel)}</span>
          </span>
        </span>
        <span class="mini-dot is-${stateKey} bus-right-dot" aria-hidden="true"></span>
      </button>`;
    })
    .join('');

  const selectedSeat = input.selectedSeatId
    ? input.seats.find((s) => s.seat.seatId === input.selectedSeatId)?.seat
    : undefined;
  const footLeft = selectedSeat
    ? `筛选中：${escapeHtml(selectedSeat.displayName)}`
    : `${seatCount} 个席位汇入核心 · 点击可按席位筛选`;
  const footRight = selectedSeat
    ? '<button type="button" class="filter-clear-btn" data-action="clear-seat-filter">恢复全部</button>'
    : '';

  return `<div class="bus-canvas ${densityCls}" id="refra-bus-canvas" data-round-key="${escapeHtml(
    input.roundKey
  )}" data-charge-epoch="${input.chargeEpoch}">
    <svg class="bus-wires" id="refra-bus-wires" aria-hidden="true"></svg>
    <div class="bus-seats-col">${seatsHtml}</div>
    <div class="hub-core-chip" id="refra-hub-core">
      <div class="hub-core-top">
        ${renderIcon('refra', 'hub-core-icon')}
        <span class="hub-core-num">${escapeHtml(input.coreRatioText)}</span>
      </div>
      <span class="hub-core-sub">${escapeHtml(input.coreSubLabel)}</span>
      <div class="hub-charge-meter" aria-hidden="true">${meterHtml}</div>
    </div>
  </div>
  <div class="hub-foot-bar">
    <span>${footLeft}</span>
    ${footRight}
  </div>`;
}

export function renderStanceMatrix(input: VisualMatrixInput): string {
  if (input.rows.length === 0 || input.columns.length === 0) return '';

  const headHtml = `<div class="matrix-col-head is-first">席位（${input.rows.length}）</div>${input.columns
    .map((col) => {
      const segs = METER_ORDER.filter((k) => col.counts[k] > 0)
        .map((k) => `<span class="col-ratio-seg is-${k}" style="flex-grow:${col.counts[k]}"></span>`)
        .join('');
      return `<div class="matrix-col-head ${col.isActive ? 'is-active' : ''}">
        <span>${escapeHtml(col.shortLabel)}</span>
        <span class="col-ratio-bar" aria-hidden="true">${segs}</span>
      </div>`;
    })
    .join('')}`;

  const rowsHtml = input.rows
    .map((row) => {
      const { seat, cells } = row;
      const isSelected = input.selectedSeatId === seat.seatId;
      const isDim = Boolean(input.selectedSeatId && !isSelected);
      const seatCell = `<button type="button" class="matrix-seat-btn ${isSelected ? 'is-selected' : ''} ${
        isDim ? 'is-dim' : ''
      }" data-action="toggle-seat-filter" data-seat-id="${escapeHtml(seat.seatId)}" aria-pressed="${String(
        isSelected
      )}">
        ${renderAgentBadge(seat.agentId, seat.agentLabel, 'sm')}
        <span class="matrix-seat-meta">
          <span class="matrix-seat-name">${escapeHtml(seat.displayName)}</span>
          ${seat.roleLabel ? `<span class="matrix-seat-role">${escapeHtml(seat.roleLabel)}</span>` : ''}
        </span>
      </button>`;

      const cellsHtml = cells
        .map((cell, colIdx) => {
          const col = input.columns[colIdx];
          const isCurrentCol = Boolean(col?.isActive);
          const clickable = Boolean(cell.statementId);
          const iconName = iconForMatrixState(cell.stateKey);
          return `<button type="button"
            class="matrix-tile is-${cell.stateKey} ${isCurrentCol ? 'is-current-col' : ''} ${
              isDim ? 'is-dim' : ''
            }"
            ${
              clickable
                ? `data-action="open-reader" data-statement-id="${escapeHtml(cell.statementId!)}" data-round-key="${escapeHtml(cell.roundKey)}"`
                : 'disabled'
            }
            data-inspect="${escapeHtml(cell.inspectText)}"
            title="${escapeHtml(cell.inspectText)}"
            aria-label="${escapeHtml(cell.inspectText)}">
            ${renderIcon(iconName)}
            ${cell.flipped ? '<span class="tile-flip-dot" title="较上一轮改变立场"></span>' : ''}
          </button>`;
        })
        .join('');

      return seatCell + cellsHtml;
    })
    .join('');

  const clearBtn = input.selectedSeatId
    ? '<button type="button" class="filter-clear-btn" data-action="clear-seat-filter">恢复全部</button>'
    : input.hasUnloadedStatements
      ? '<button type="button" class="filter-clear-btn" data-action="load-more-statements">加载更多</button>'
      : '';

  return `<div class="matrix-shell">
    <div class="matrix-scroll">
      <div class="matrix-grid" style="--round-cols:${input.columns.length}">
        ${headHtml}
        ${rowsHtml}
      </div>
    </div>
    <div class="matrix-inspect-bar">
      <span class="matrix-inspect-text" id="refra-matrix-inspect" data-default="${escapeHtml(
        input.defaultInspectHtml
      )}">${input.defaultInspectHtml}</span>
      ${clearBtn}
    </div>
  </div>`;
}

export function renderVisualStage(input: VisualStageInput): string {
  if (input.bus.seats.length === 0) return '';
  const isBus = input.mode === 'bus';
  const titleText = isBus ? `${input.bus.roundLabel} · 扇入充能` : '跨轮立场矩阵';
  const replayHtml = isBus
    ? `<button type="button" class="replay-btn" data-action="replay-charge" title="重播充能动效">
        ${renderIcon('zap', 'replay-icon')}<span>重播</span>
      </button>`
    : '';

  return `<section class="visual-stage-card" aria-label="局势图形总览">
    <div class="visual-stage-head">
      <span class="visual-stage-title">${escapeHtml(titleText)}</span>
      <div class="visual-head-right">
        ${replayHtml}
        <div class="visual-mode-mini" role="group" aria-label="切换图形模式">
          <button type="button" class="visual-mode-btn" data-action="set-visual-mode" data-visual-mode="bus" aria-pressed="${String(
            isBus
          )}">拓扑</button>
          <button type="button" class="visual-mode-btn" data-action="set-visual-mode" data-visual-mode="matrix" aria-pressed="${String(
            !isBus
          )}">矩阵</button>
        </div>
      </div>
    </div>
    ${isBus ? renderChargingBus(input.bus) : renderStanceMatrix(input.matrix)}
  </section>`;
}
