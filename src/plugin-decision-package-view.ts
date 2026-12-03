// 正式 Refra 插件「已闭会议完整决策包」纯视图渲染模块。
// 无 DOM 依赖、无剪贴板调用、无虚构数据；默认阅读态隐藏裸技术 ID 与英文状态枚举，
// 原文 / JSON 视图原样呈现后端单次返回的 Markdown 与 JSON 数据。

import type {
  AvailableAgent,
  DecisionPackage,
  DecisionPackageResult,
  DecisionRound,
  DecisionStatement,
  DiscussionStance,
  FollowupPhase,
  MeetingHistory,
  MeetingPhase,
  PluginFailureCode,
  ProposalSeatStatus
} from './shared/plugin-contract.ts';
import type { ClientError } from './orca-bridge.ts';
import { formatClosedAtTime } from './plugin-history-view.ts';
import { resolveAgentIconId } from './plugin-roles.ts';
import { renderSafeMarkdown } from './plugin-statement-reader.ts';

export type DecisionPackageLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type DecisionPackageViewMode = 'read' | 'raw-md' | 'raw-json';

export interface DecisionPackageViewInput {
  readonly status: DecisionPackageLoadStatus;
  readonly result: DecisionPackageResult | null;
  readonly jsonText: string;
  readonly error: ClientError | null;
  readonly viewMode: DecisionPackageViewMode;
  readonly tocOpen: boolean;
  readonly rawSelected?: boolean;
  readonly availableAgents: readonly AvailableAgent[];
}

export interface SelectableRawTextControl {
  readonly value: string;
  focus(): void;
  setSelectionRange(start: number, end: number): void;
  select(): void;
}

/**
 * 仅聚焦并选中完整原文文本框，不读取或写入系统剪贴板，不改动文本内容。
 */
export function selectDecisionPackageRawElement(
  control: SelectableRawTextControl | null | undefined
): { readonly selected: boolean; readonly selectionStart: number; readonly selectionEnd: number } {
  if (!control) {
    return { selected: false, selectionStart: 0, selectionEnd: 0 };
  }
  const length = control.value.length;
  control.focus();
  control.setSelectionRange(0, length);
  control.select();
  return { selected: true, selectionStart: 0, selectionEnd: length };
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

function renderAgentBadge(agentId: string, label: string): string {
  const iconId = resolveAgentIconId(agentId);
  return `<span class="agent-badge is-sm" title="${escapeHtml(label)}"><svg class="agent-icon" aria-hidden="true"><use href="#${iconId}"/></svg></span>`;
}

function renderMarkdownBlock(raw: string): string {
  return `<div class="md-content">${renderSafeMarkdown(raw)}</div>`;
}

function formatByteSize(text: string): string {
  const bytes = new TextEncoder().encode(text).byteLength;
  return bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
}

interface SeatDisplayInfo {
  readonly name: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly role: string;
}

function resolveAgentLabel(
  availableAgents: readonly AvailableAgent[],
  agentId: string
): string {
  const catalogName = availableAgents.find((item) => item.id === agentId)?.name.trim();
  if (catalogName) return catalogName;
  const trimmedId = agentId.trim();
  return trimmedId || '未命名席位';
}

/**
 * 席位展示名（含重名自动按序追加 #1/#2 消歧；生成名同时避开全部原始展示名与已分配名，
 * 按配置席位顺序稳定生成，绝不回退显示裸 seatId）。
 */
function buildSeatDisplayMap(
  pkg: DecisionPackage,
  availableAgents: readonly AvailableAgent[]
): Map<string, SeatDisplayInfo> {
  const seats = pkg.meeting.configuration.seats;
  const baseCounts = new Map<string, number>();
  const reservedNames = new Set<string>();
  const baseNames = seats.map((seat) => {
    const agentLabel = resolveAgentLabel(availableAgents, seat.agent);
    const baseName = seat.displayName.trim() || agentLabel;
    baseCounts.set(baseName, (baseCounts.get(baseName) ?? 0) + 1);
    reservedNames.add(baseName);
    return { seat, agentLabel, baseName };
  });

  const nextIndexByBase = new Map<string, number>();
  const assignedNames = new Set<string>();
  const map = new Map<string, SeatDisplayInfo>();
  for (const entry of baseNames) {
    const total = baseCounts.get(entry.baseName) ?? 1;
    let displayName = entry.baseName;
    if (total > 1) {
      let seq = (nextIndexByBase.get(entry.baseName) ?? 0) + 1;
      let candidate = `${entry.baseName} #${seq}`;
      while (reservedNames.has(candidate) || assignedNames.has(candidate)) {
        seq += 1;
        candidate = `${entry.baseName} #${seq}`;
      }
      nextIndexByBase.set(entry.baseName, seq);
      displayName = candidate;
    }
    assignedNames.add(displayName);
    map.set(entry.seat.seatId, {
      name: displayName,
      agentId: entry.seat.agent,
      agentLabel: entry.agentLabel,
      role: entry.seat.role
    });
  }
  return map;
}

function getSeatDisplay(
  seatMap: ReadonlyMap<string, SeatDisplayInfo>,
  seatId: string
): SeatDisplayInfo {
  return (
    seatMap.get(seatId) ?? {
      name: '未知席位',
      agentId: '',
      agentLabel: '',
      role: ''
    }
  );
}

function mapRoundPhaseLabel(phase: MeetingPhase): string {
  switch (phase) {
    case 'consensus':
      return '达成共识';
    case 'disagreement':
      return '存在分歧';
    case 'stopped':
      return '已停止';
    case 'proposals_complete':
      return '首轮已收齐';
    case 'awaiting_dispatch':
      return '未派发';
    case 'proposals_running':
      return '首轮进行中';
    case 'discussion_running':
      return '讨论未收口';
    case 'needs_attention':
      return '存在待核对席位';
    default:
      return '已归档';
  }
}

function mapStanceMeta(stance: DiscussionStance): {
  readonly label: string;
  readonly cls: string;
} {
  switch (stance) {
    case 'endorse':
      return { label: '认可', cls: 'is-ok' };
    case 'object':
      return { label: '反对', cls: 'is-warn' };
    case 'abstain':
      return { label: '弃权', cls: 'is-muted' };
    default:
      return { label: '未标明', cls: 'is-muted' };
  }
}

function mapSeatStatusLabel(status: ProposalSeatStatus): string {
  switch (status) {
    case 'answered':
      return '已提交';
    case 'waiting':
      return '未派发';
    case 'reserved':
      return '已预占';
    case 'dispatched':
      return '已派发';
    case 'failed':
      return '未完成';
    case 'unknown':
      return '待核实';
    default:
      return '已归档';
  }
}

function mapFollowupPhaseMeta(phase: FollowupPhase): {
  readonly label: string;
  readonly cls: string;
} {
  switch (phase) {
    case 'answered':
      return { label: '已回答', cls: 'is-ok' };
    case 'cancelled':
      return { label: '已取消', cls: 'is-muted' };
    case 'failed':
      return { label: '未完成', cls: 'is-error' };
    case 'unknown':
      return { label: '待核实', cls: 'is-warn' };
    case 'queued':
      return { label: '未执行', cls: 'is-muted' };
    case 'reserved':
    case 'dispatched':
      return { label: '未完成', cls: 'is-warn' };
    default:
      return { label: '未完成', cls: 'is-muted' };
  }
}

function mapFollowupReasonLabel(reason: PluginFailureCode | undefined): string | null {
  if (!reason) return null;
  switch (reason) {
    case 'meeting_stopped':
      return '会议已停止';
    case 'meeting_closed':
      return '会议已结束';
    case 'followup_timeout':
      return '等待超时未完成';
    case 'budget_exhausted':
      return '本场调用额度已用完';
    case 'concurrency_limit':
      return '受并发上限限制';
    case 'agent_unavailable':
      return '目标 Agent 当前不可用';
    case 'member_failed':
      return '成员执行失败';
    case 'receipt_pending':
      return '回执待核实';
    case 'permission_required':
      return '未获追问授权';
    case 'followup_scope_denied':
      return '超出允许的追问范围';
    case 'input_version_stale':
      return '会议已进入新版本';
    case 'reminder_unavailable':
      return '提醒通道不可用';
    default:
      return '未记录原因';
  }
}

/**
 * 完整决策包领域抬头映射：明确区分「会议停止」生命周期与服务端已形成的正式结论（conclusion）。
 * 即使会议在形成结论后经 stop 关闭，也如实呈现共识/分歧，绝不掩盖已有正式结论。
 */
export function mapDecisionPackageHeader(
  meeting: Pick<MeetingHistory, 'phase' | 'conclusion' | 'dispatchedCount' | 'answeredCount'>
): {
  readonly pillText: string;
  readonly pillClass: string;
  readonly footerMeta: string;
} {
  const isStopped = meeting.phase === 'stopped';
  if (meeting.conclusion?.outcome === 'consensus') {
    return isStopped
      ? {
          pillText: '已停止 · 共识',
          pillClass: 'status-pill is-ok',
          footerMeta: '完整决策包（已停止 · 已达成共识）'
        }
      : {
          pillText: '已结束 · 共识',
          pillClass: 'status-pill is-ok',
          footerMeta: '完整决策包（已达成共识）'
        };
  }
  if (meeting.conclusion?.outcome === 'disagreement') {
    return isStopped
      ? {
          pillText: '已停止 · 存在分歧',
          pillClass: 'status-pill is-warn',
          footerMeta: '完整决策包（已停止 · 存在分歧）'
        }
      : {
          pillText: '已结束 · 存在分歧',
          pillClass: 'status-pill is-warn',
          footerMeta: '完整决策包（存在分歧）'
        };
  }
  if (
    meeting.phase === 'awaiting_dispatch' &&
    meeting.dispatchedCount === 0 &&
    meeting.answeredCount === 0
  ) {
    return {
      pillText: '已结束 · 未讨论',
      pillClass: 'status-pill',
      footerMeta: '完整决策包（零派发关闭 · 无结论）'
    };
  }
  if (isStopped) {
    return {
      pillText: '已结束 · 已停止',
      pillClass: 'status-pill',
      footerMeta: '完整决策包（已停止 · 无结论）'
    };
  }
  if (meeting.phase === 'proposals_complete') {
    return {
      pillText: '已结束 · 首轮收齐',
      pillClass: 'status-pill',
      footerMeta: '完整决策包（未交叉讨论 · 无结论）'
    };
  }
  return {
    pillText: '已结束 · 未收口',
    pillClass: 'status-pill is-warn',
    footerMeta: '完整决策包（无结论）'
  };
}

function mapDecisionRoundOutcome(dr: DecisionRound): {
  readonly label: string;
  readonly shortLabel: string;
  readonly cls: string;
} {
  if (dr.conclusion?.outcome === 'consensus') {
    return { label: '达成共识', shortLabel: '达成共识', cls: 'is-ok' };
  }
  if (dr.conclusion?.outcome === 'disagreement') {
    return { label: '存在分歧', shortLabel: '存在分歧', cls: 'is-warn' };
  }
  if (dr.phase === 'stopped') {
    return { label: '已停止 · 无结论', shortLabel: '无结论', cls: 'is-muted' };
  }
  return {
    label: `${mapRoundPhaseLabel(dr.phase)} · 无结论`,
    shortLabel: '无结论',
    cls: 'is-muted'
  };
}

function buildConclusionSummary(pkg: DecisionPackage): string {
  const m = pkg.meeting;
  const seatCount = m.configuration.seats.length;
  const isStopped = m.phase === 'stopped';

  if (m.conclusion?.outcome === 'consensus') {
    const rev = m.conclusion.candidateRevision;
    const roundNo = pkg.rounds.find(
      (dr) => dr.round.roundId === m.conclusion!.roundId
    )?.round.roundNumber;
    const targetLabel =
      roundNo !== undefined ? `第 ${roundNo} 轮候选方案第 ${rev} 版` : `候选方案第 ${rev} 版`;
    if (isStopped) {
      return `已针对${targetLabel}形成全体一致共识（${seatCount}/${seatCount}）。后续会议已停止并正式归档，原有正式结论保持不变。`;
    }
    return `全体在场席位（${seatCount}/${seatCount}）在交叉评审中一致认可${targetLabel}。`;
  }

  if (m.conclusion?.outcome === 'disagreement') {
    const rev = m.conclusion.candidateRevision;
    const roundNo = pkg.rounds.find(
      (dr) => dr.round.roundId === m.conclusion!.roundId
    )?.round.roundNumber;
    const targetLabel =
      roundNo !== undefined ? `第 ${roundNo} 轮候选方案第 ${rev} 版` : `候选方案第 ${rev} 版`;
    if (isStopped) {
      return `围绕${targetLabel}已形成存在分歧的正式结论。后续会议已停止并正式归档，原有正式结论保持不变。各席意见均原样保留在下方记录中。`;
    }
    return `围绕${targetLabel}未达成全员一致认可，已按存在分歧关闭归档。各席意见均原样保留在下方记录中。`;
  }

  if (m.phase === 'awaiting_dispatch' && m.dispatchedCount === 0 && m.answeredCount === 0) {
    return '本场会议在零派发状态下关闭，未进行首轮提案或交叉评审，未形成正式结论。';
  }
  if (isStopped) {
    return '本场会议已停止并正式归档，未形成正式结论。';
  }
  return '本场会议归档时未形成正式结论。';
}

function describePackageReadErrorDetail(error: ClientError): string {
  if (error.code === 'meeting_not_closed') {
    return '完整决策包仅对已正式闭会归档的会议开放；停止派发不等于正式闭会。';
  }
  return '为保证完整决策包准确无缺，不会用截断摘要或旧占位文本替代。读取失败不代表本场没有该记录。';
}

export function renderDecisionPackageView(input: DecisionPackageViewInput): string {
  if (input.status === 'loading') {
    return `<section class="pkg-reader" aria-label="正在读取完整决策包">
      <div class="reader-topbar">
        <button type="button" class="reader-back-btn" data-action="close-decision-package">
          ${renderIcon('chevron-left')}<span>返回会议</span>
        </button>
      </div>
      <div class="pkg-state-body">
        <div class="orca-callout is-info" role="status" aria-live="polite">
          <div class="callout-title">${renderIcon('package')}<span>正在读取完整决策包…</span></div>
          <p>正在独立读取本场会议的议题约束、全部轮次候选方案、成员发言全文与定向追问记录。</p>
        </div>
        <div class="skeleton-line is-mid"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line is-short"></div>
      </div>
    </section>`;
  }

  if (input.status !== 'ready' || !input.result) {
    const err = input.error ?? {
      code: 'storage_unavailable',
      message: '未能读取完整决策包，请重新读取。'
    };
    const detail = describePackageReadErrorDetail(err);
    return `<section class="pkg-reader" aria-label="完整决策包读取失败">
      <div class="reader-topbar">
        <button type="button" class="reader-back-btn" data-action="close-decision-package">
          ${renderIcon('chevron-left')}<span>返回会议</span>
        </button>
      </div>
      <div class="pkg-state-body">
        <div class="orca-callout is-error" role="alert">
          <div class="callout-title">${renderIcon('alert')}<span>读取失败，无法生成完整决策包</span></div>
          <p>${escapeHtml(err.message)}</p>
          <p class="pkg-error-detail">${escapeHtml(detail)}</p>
          <div class="callout-actions">
            <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-decision-package">
              ${renderIcon('refresh')}<span>重新读取</span>
            </button>
            <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="close-decision-package">
              <span>返回会议</span>
            </button>
          </div>
        </div>
      </div>
    </section>`;
  }

  const result = input.result;
  const pkg = result.package;
  const m = pkg.meeting;
  const cfg = m.configuration;
  const seatMap = buildSeatDisplayMap(pkg, input.availableAgents);
  const roundNumberById = new Map(pkg.rounds.map((dr) => [dr.round.roundId, dr.round.roundNumber]));

  // 原文 / JSON 查看视图（原样展示完整 Markdown 或 JSON，仅提供全选原文供手动复制）
  if (input.viewMode === 'raw-md' || input.viewMode === 'raw-json') {
    const isJson = input.viewMode === 'raw-json';
    const activeLabel = isJson ? 'JSON' : 'Markdown';
    const activeText = isJson ? input.jsonText : result.markdown;
    const rawSelected = input.rawSelected === true;

    return `<section class="pkg-reader" aria-label="${activeLabel} 原文">
      <div class="reader-topbar">
        <button type="button" class="reader-back-btn" data-action="set-decision-package-view" data-mode="read">
          ${renderIcon('chevron-left')}<span>返回阅读</span>
        </button>
        <div class="visual-mode-mini" role="group" aria-label="原文格式">
          <button type="button" class="visual-mode-btn" data-action="set-decision-package-view" data-mode="raw-md" aria-pressed="${String(
            !isJson
          )}">Markdown</button>
          <button type="button" class="visual-mode-btn" data-action="set-decision-package-view" data-mode="raw-json" aria-pressed="${String(
            isJson
          )}">JSON</button>
        </div>
      </div>
      <div class="pkg-raw-body">
        <div class="pkg-raw-hint">${
          isJson
            ? 'JSON 完整数据（保留来源标识，与 Markdown 来自同一次读取；可手工选中部分文本）'
            : 'Markdown 完整原文（保留原始排版与来源标识；可手工选中部分文本）'
        }</div>
        <textarea id="pkg-raw-textarea" class="pkg-raw-textarea" readonly aria-label="${activeLabel} 完整原文">${escapeHtml(
          activeText
        )}</textarea>
      </div>
      <div class="pkg-footer-wrap">
        <div class="pkg-footer">
          ${
            rawSelected
              ? `<span class="pkg-footer-info is-selected" role="status" aria-live="polite">${renderIcon(
                  'check'
                )}<span>已全选，请按 ⌘C / Ctrl+C 复制</span></span>`
              : `<span class="pkg-footer-info">${activeLabel} · ${formatByteSize(activeText)}</span>`
          }
          <div class="pkg-footer-actions">
            <button type="button" class="orca-btn orca-btn-solid is-compact" id="pkg-select-raw-btn" data-action="select-decision-package-raw">
              ${renderIcon('package')}<span>全选原文</span>
            </button>
          </div>
        </div>
      </div>
    </section>`;
  }

  // 默认正常文档阅读视图（单层连续排版，隐藏裸技术 ID 与英文状态枚举）
  const header = mapDecisionPackageHeader(m);
  const closedText = formatClosedAtTime(m.closedAt);

  // 用连续序号生成锚点 ID，确保默认阅读视图中不出现任何裸数据库 ID
  const stmtIndexById = new Map<string, number>();
  const stmtById = new Map<string, DecisionStatement>();
  pkg.statements.forEach((stmt, idx) => {
    stmtIndexById.set(stmt.statementId, idx);
    stmtById.set(stmt.statementId, stmt);
  });

  const followupIndexByRequestId = new Map<string, number>();
  pkg.followups.forEach((fup, idx) => {
    followupIndexByRequestId.set(fup.requestId, idx);
  });

  const readableStatementLabel = (statementId: string): string => {
    const stmt = stmtById.get(statementId);
    if (!stmt) return '原发言记录';
    const seat = getSeatDisplay(seatMap, stmt.seatId);
    if (stmt.kind === 'proposal') {
      return `${seat.name} · 首轮提案`;
    }
    if (stmt.kind === 'discussion') {
      const roundNo = roundNumberById.get(stmt.roundId) ?? stmt.candidateRevision;
      return `${seat.name} · 第 ${roundNo} 轮表态`;
    }
    const fIdx = followupIndexByRequestId.get(stmt.requestId);
    return fIdx !== undefined ? `${seat.name} · 追问 #${fIdx + 1} 回答` : `${seat.name} · 定向回答`;
  };

  const renderSourceChip = (statementId: string): string => {
    const stmt = stmtById.get(statementId);
    const label = readableStatementLabel(statementId);
    if (!stmt) {
      return `<span class="meta-tag">${escapeHtml(label)}</span>`;
    }
    let targetId: string | null = null;
    if (stmt.kind === 'followup_answer') {
      const fIdx = followupIndexByRequestId.get(stmt.requestId);
      if (fIdx !== undefined) {
        targetId = `pkg-entry-f-${fIdx}`;
      }
    } else {
      const sIdx = stmtIndexById.get(stmt.statementId);
      if (sIdx !== undefined) {
        targetId = `pkg-entry-s-${sIdx}`;
      }
    }
    if (!targetId) {
      return `<span class="meta-tag">${escapeHtml(label)}</span>`;
    }
    return `<button type="button" class="source-jump-link" data-action="locate-decision-package-entry" data-target="${targetId}" title="点击定位对应原文">${escapeHtml(
      label
    )}</button>`;
  };

  const proposals = pkg.statements.filter(
    (s): s is Extract<DecisionStatement, { kind: 'proposal' }> => s.kind === 'proposal'
  );
  const discussions = pkg.statements.filter(
    (s): s is Extract<DecisionStatement, { kind: 'discussion' }> => s.kind === 'discussion'
  );

  const hasHostSummary = typeof m.hostSummary === 'string' && m.hostSummary.trim().length > 0;

  const tocItems = [
    { id: 'sec-info', label: '会议信息', count: `${cfg.seats.length} 席` },
    {
      id: 'sec-conclusion',
      label: '会议结论',
      count: m.conclusion
        ? m.conclusion.outcome === 'consensus'
          ? '共识'
          : '分歧'
        : '无结论'
    },
    { id: 'sec-candidates', label: '候选方案', count: `${pkg.rounds.length} 版` },
    { id: 'sec-proposals', label: '首轮提案', count: `${proposals.length} 条` },
    { id: 'sec-reviews', label: '交叉评审', count: `${discussions.length} 条` },
    { id: 'sec-followups', label: '定向追问', count: `${pkg.followups.length} 条` },
    { id: 'sec-host', label: '原主持总结', count: hasHostSummary ? '有' : '无' }
  ];

  const tocDrawerHtml = input.tocOpen
    ? `<nav class="pkg-toc-drawer" aria-label="章节目录">
        ${tocItems
          .map(
            (item) => `<button type="button" class="pkg-toc-item" data-action="jump-decision-package-chapter" data-target="${item.id}">
              <span>${escapeHtml(item.label)}</span>
              <span class="pkg-toc-count">${escapeHtml(item.count)}</span>
            </button>`
          )
          .join('')}
      </nav>`
    : '';

  const seatsHtml = cfg.seats
    .map((seat) => {
      const display = getSeatDisplay(seatMap, seat.seatId);
      const prog = m.seatProgress.find((p) => p.seatId === seat.seatId);
      const statusLabel = mapSeatStatusLabel(prog ? prog.status : 'waiting');
      return `<div class="pkg-seat-row">
        <div class="pkg-seat-top">
          <span class="pkg-seat-who">
            ${renderAgentBadge(display.agentId, display.agentLabel)}
            <span class="pkg-seat-name">${escapeHtml(display.name)}</span>
            <span class="pkg-seat-agent">${escapeHtml(display.agentLabel)}</span>
          </span>
          <span class="meta-tag">${escapeHtml(statusLabel)}</span>
        </div>
        ${display.role ? `<div class="pkg-seat-role">${escapeHtml(display.role)}</div>` : ''}
      </div>`;
    })
    .join('');

  const conclusionSummary = buildConclusionSummary(pkg);
  const conclusionSourcesHtml =
    m.conclusion && m.conclusion.statementIds.length > 0
      ? `<div class="pkg-source-row">
          <span>依据表态：</span>
          ${m.conclusion.statementIds.map((id) => renderSourceChip(id)).join('')}
        </div>`
      : '';

  const candidatesHtml =
    pkg.rounds.length === 0
      ? `<p class="pkg-empty-fact">本场会议未进入交叉讨论，无候选方案记录。</p>`
      : `<div class="pkg-entry-list">
          ${pkg.rounds
            .map((dr, idx) => {
              const cand = dr.round.candidate;
              const isFinal = idx === pkg.rounds.length - 1;
              const outcome = mapDecisionRoundOutcome(dr);
              const badgeHtml = isFinal
                ? `<span class="pkg-entry-badges"><span class="candidate-rev-tag">终版候选</span><span class="stance-pill ${outcome.cls}">${escapeHtml(
                    outcome.label
                  )}</span></span>`
                : `<span class="stance-pill ${outcome.cls}">${escapeHtml(
                    dr.conclusion ? `当轮结论：${outcome.label}` : outcome.label
                  )}</span>`;
              return `<div class="pkg-entry">
                <div class="pkg-entry-head">
                  <span class="pkg-entry-title">第 ${dr.round.roundNumber} 轮 · 候选第 ${cand.revision} 版</span>
                  ${badgeHtml}
                </div>
                ${
                  dr.scopeConfirmation
                    ? `<div class="pkg-entry-meta">评审范围：${escapeHtml(dr.scopeConfirmation)}</div>`
                    : ''
                }
                ${renderMarkdownBlock(cand.text)}
                ${
                  cand.sourceStatementIds.length > 0
                    ? `<div class="pkg-source-row">
                        <span>参考来源：</span>
                        ${cand.sourceStatementIds.map((id) => renderSourceChip(id)).join('')}
                      </div>`
                    : ''
                }
              </div>`;
            })
            .join('')}
        </div>`;

  const proposalsHtml =
    proposals.length === 0
      ? `<p class="pkg-empty-fact">本场会议无首轮提案记录。</p>`
      : `<div class="pkg-entry-list">
          ${proposals
            .map((p) => {
              const seat = getSeatDisplay(seatMap, p.seatId);
              const sIdx = stmtIndexById.get(p.statementId) ?? 0;
              return `<div class="pkg-entry" id="pkg-entry-s-${sIdx}">
                <div class="pkg-entry-head">
                  <span class="pkg-entry-title">${renderAgentBadge(
                    seat.agentId,
                    seat.agentLabel
                  )}<span>${escapeHtml(seat.name)}</span><span class="pkg-seat-agent">${escapeHtml(
                    seat.agentLabel
                  )}</span></span>
                  <span class="meta-tag">首轮提案</span>
                </div>
                ${renderMarkdownBlock(p.text)}
              </div>`;
            })
            .join('')}
        </div>`;

  const reviewsHtml =
    pkg.rounds.length === 0
      ? `<p class="pkg-empty-fact">本场会议无交叉评审记录。</p>`
      : `<div class="pkg-entry-list">
          ${pkg.rounds
            .map((dr) => {
              const votes = discussions.filter((s) => s.roundId === dr.round.roundId);
              const outcome = mapDecisionRoundOutcome(dr);
              return `<div class="pkg-round-divider">
                  <span>第 ${dr.round.roundNumber} 轮 · 针对候选第 ${dr.round.candidate.revision} 版</span>
                  <span>${votes.length} 席表态 · ${escapeHtml(outcome.shortLabel)}</span>
                </div>
                ${
                  votes.length === 0
                    ? `<p class="pkg-empty-fact pkg-round-empty">本轮无成员表态记录。</p>`
                    : votes
                        .map((vote) => {
                          const seat = getSeatDisplay(seatMap, vote.seatId);
                          const st = mapStanceMeta(vote.stance);
                          const sIdx = stmtIndexById.get(vote.statementId) ?? 0;
                          return `<div class="pkg-entry" id="pkg-entry-s-${sIdx}">
                            <div class="pkg-entry-head">
                              <span class="pkg-entry-title">${renderAgentBadge(
                                seat.agentId,
                                seat.agentLabel
                              )}<span>${escapeHtml(seat.name)}</span></span>
                              <span class="stance-pill ${st.cls}">${escapeHtml(st.label)}</span>
                            </div>
                            ${renderMarkdownBlock(vote.text)}
                            ${
                              vote.suggestion
                                ? `<div class="pkg-suggestion-note">
                                    <span class="pkg-suggestion-head">修订建议（成员意见，非实施承诺）</span>
                                    ${renderMarkdownBlock(vote.suggestion)}
                                  </div>`
                                : ''
                            }
                          </div>`;
                        })
                        .join('')
                }`;
            })
            .join('')}
        </div>`;

  const followupsHtml =
    pkg.followups.length === 0
      ? `<p class="pkg-empty-fact">本场会议未发起过定向追问。</p>`
      : `<div class="pkg-entry-list">
          ${pkg.followups
            .map((fup, idx) => {
              const seat = getSeatDisplay(seatMap, fup.targetSeatId);
              const phaseMeta = mapFollowupPhaseMeta(fup.phase);
              const reasonLabel = mapFollowupReasonLabel(fup.reason);
              const answerStmt = fup.answerStatementId
                ? stmtById.get(fup.answerStatementId)
                : undefined;
              const candRoundNo = fup.candidate
                ? (roundNumberById.get(fup.candidate.roundId) ?? fup.candidate.candidateRevision)
                : null;
              return `<div class="pkg-entry" id="pkg-entry-f-${idx}">
                <div class="pkg-entry-head">
                  <span class="pkg-entry-title">追问 #${idx + 1} · 向 ${escapeHtml(seat.name)} 提问</span>
                  <span class="stance-pill ${phaseMeta.cls}">${escapeHtml(phaseMeta.label)}</span>
                </div>
                <div class="pkg-source-row">
                  <span>引用：</span>
                  ${renderSourceChip(fup.referenceStatementId)}
                  ${
                    fup.candidate
                      ? `<span>· 对应第 ${candRoundNo} 轮候选第 ${fup.candidate.candidateRevision} 版</span>`
                      : '<span>· 提问时尚无候选方案</span>'
                  }
                </div>
                <div>
                  <div class="pkg-field-label">问题</div>
                  ${renderMarkdownBlock(fup.question)}
                </div>
                ${
                  fup.phase === 'answered' && answerStmt
                    ? `<div>
                        <div class="pkg-field-label">${escapeHtml(seat.name)} 回答</div>
                        ${renderMarkdownBlock(answerStmt.text)}
                      </div>`
                    : `<div class="pkg-unanswered-fact">未产生回答：${escapeHtml(
                        phaseMeta.label
                      )}${reasonLabel ? `（${escapeHtml(reasonLabel)}）` : ''}</div>`
                }
              </div>`;
            })
            .join('')}
        </div>`;

  return `<section class="pkg-reader" aria-label="完整决策包">
    <div class="reader-topbar">
      <button type="button" class="reader-back-btn" data-action="close-decision-package">
        ${renderIcon('chevron-left')}<span>返回会议</span>
      </button>
      <div class="reader-top-actions">
        <button type="button" class="reader-util-btn" data-action="toggle-decision-package-toc" aria-expanded="${String(
          input.tocOpen
        )}">
          ${renderIcon('list')}<span>目录</span>
        </button>
        <button type="button" class="reader-util-btn" data-action="set-decision-package-view" data-mode="raw-md" title="查看 Markdown 原文或 JSON">
          ${renderIcon('code')}<span>原文 / JSON</span>
        </button>
      </div>
    </div>
    ${tocDrawerHtml}

    <article class="pkg-doc">
      <header class="pkg-doc-header">
        <h2 class="pkg-doc-title">${escapeHtml(cfg.topic || m.topic || '未命名议题')}</h2>
        <div class="pkg-doc-meta">
          <span class="${header.pillClass}">${escapeHtml(header.pillText)}</span>
          ${closedText ? `<span>归档于 ${escapeHtml(closedText)}</span>` : ''}
          <span>·</span>
          <span>${cfg.seats.length} 席位</span>
          ${pkg.rounds.length > 0 ? `<span>·</span><span>${pkg.rounds.length} 轮候选</span>` : ''}
        </div>
      </header>

      <section class="pkg-chapter" id="sec-info">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">会议信息</h3>
          ${
            cfg.maxDiscussionRounds !== undefined
              ? `<span class="pkg-chapter-note">交叉讨论上限 ${cfg.maxDiscussionRounds} 轮</span>`
              : ''
          }
        </div>
        <div class="pkg-info-list">
          <div>
            <div class="pkg-field-label">补充约束</div>
            ${
              cfg.constraints.trim()
                ? renderMarkdownBlock(cfg.constraints)
                : `<p class="pkg-empty-fact">无补充约束。</p>`
            }
          </div>
          <div>
            <div class="pkg-field-label">参会席位（${cfg.seats.length} 席）</div>
            <div class="pkg-seat-list">${seatsHtml}</div>
          </div>
        </div>
      </section>

      <section class="pkg-chapter" id="sec-conclusion">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">会议结论</h3>
          <span class="pkg-chapter-note">已派发 ${m.dispatchedCount} · 已提交 ${m.answeredCount}${
            m.budget ? ` · 额度 ${m.budget.reservedCount}/${m.budget.callLimit}` : ''
          }</span>
        </div>
        <div class="pkg-conclusion-lead">
          <p class="pkg-conclusion-summary">${escapeHtml(conclusionSummary)}</p>
          ${conclusionSourcesHtml}
        </div>
      </section>

      <section class="pkg-chapter" id="sec-candidates">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">候选方案</h3>
          <span class="pkg-chapter-note">${
            pkg.rounds.length > 0 ? `共 ${pkg.rounds.length} 版` : '无记录'
          }</span>
        </div>
        ${candidatesHtml}
      </section>

      <section class="pkg-chapter" id="sec-proposals">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">首轮提案</h3>
          <span class="pkg-chapter-note">${
            proposals.length > 0 ? `共 ${proposals.length} 条` : '无记录'
          }</span>
        </div>
        ${proposalsHtml}
      </section>

      <section class="pkg-chapter" id="sec-reviews">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">交叉评审</h3>
          <span class="pkg-chapter-note">${
            discussions.length > 0 ? `共 ${discussions.length} 条表态` : '无记录'
          }</span>
        </div>
        ${reviewsHtml}
      </section>

      <section class="pkg-chapter" id="sec-followups">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">定向追问</h3>
          <span class="pkg-chapter-note">${
            pkg.followups.length > 0 ? `共 ${pkg.followups.length} 条` : '无记录'
          }</span>
        </div>
        ${followupsHtml}
      </section>

      <section class="pkg-chapter" id="sec-host">
        <div class="pkg-chapter-head">
          <h3 class="pkg-chapter-title">原主持总结</h3>
          <span class="pkg-chapter-note">主持整理，非成员表态</span>
        </div>
        ${
          hasHostSummary
            ? renderMarkdownBlock(m.hostSummary!)
            : `<p class="pkg-empty-fact">本场正式闭会时未提交原主持总结。</p>`
        }
      </section>
    </article>

    <div class="pkg-footer-wrap">
      <div class="pkg-footer">
        <span class="pkg-footer-info">Markdown ${formatByteSize(result.markdown)} · JSON ${formatByteSize(
          input.jsonText
        )}</span>
        <div class="pkg-footer-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="set-decision-package-view" data-mode="raw-md">
            ${renderIcon('code')}<span>查看原文</span>
          </button>
        </div>
      </div>
    </div>
  </section>`;
}
