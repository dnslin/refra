// 正式 Refra 插件「结论与分歧收口」纯视图渲染模块。
// 纯无 DOM、无 demo 数据、绝不由前端推导共识，严格以服务端返回的结论类型、分歧项、待办与原主持总结为准。

import { resolveAgentIconId } from './plugin-roles.ts';

export type ConclusionOutcomeKind =
  | 'consensus'
  | 'diverged'
  | 'in_progress'
  | 'paused_at_round'
  | 'stopped'
  | 'needs_attention';

export interface EndorsingSeatView {
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly seatName: string;
}

export interface ConclusionEvidenceItemView {
  readonly text: string;
  readonly sourceStatementId?: string;
  readonly sourceLabel?: string;
}

export interface ConclusionViewModel {
  readonly outcome: ConclusionOutcomeKind;
  readonly bannerTitle: string;
  readonly bannerDetail: string;
  /** 仅当服务端明确返回最终/当前方案时展示 */
  readonly finalCandidateTitle?: string;
  readonly finalCandidateRevision?: number;
  readonly finalCandidateSummary?: string;
  /** 仅在 consensus 或存在明确认可记录时由服务端提供 */
  readonly endorsingSeats?: readonly EndorsingSeatView[];
  readonly unresolvedDisagreements: readonly ConclusionEvidenceItemView[];
  readonly actionItems: readonly ConclusionEvidenceItemView[];
  readonly hostSummary?: string;
  readonly roundStopNote?: string;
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

function renderIcon(name: string): string {
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function renderAgentBadge(agentId: string, label: string): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge is-sm" aria-hidden="true" title="${escapeHtml(label)}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

function renderEvidenceList(items: readonly ConclusionEvidenceItemView[]): string {
  return `<ul class="conclusion-list">${items
    .map((item) => {
      const sourceHtml = item.sourceStatementId
        ? `<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${escapeHtml(
            item.sourceStatementId
          )}">${escapeHtml(item.sourceLabel ?? '查看来源')}</button>`
        : item.sourceLabel
          ? `<span class="conclusion-source-tag">${escapeHtml(item.sourceLabel)}</span>`
          : '';
      return `<li><span>${escapeHtml(item.text)}</span>${sourceHtml}</li>`;
    })
    .join('')}</ul>`;
}

export function renderConclusionPanel(model: ConclusionViewModel): string {
  let bannerClass = 'conclusion-banner is-info';
  let bannerIcon = 'round';
  if (model.outcome === 'consensus') {
    bannerClass = 'conclusion-banner is-ok';
    bannerIcon = 'check';
  } else if (model.outcome === 'diverged' || model.outcome === 'needs_attention') {
    bannerClass = 'conclusion-banner is-warn';
    bannerIcon = 'alert';
  } else if (model.outcome === 'stopped') {
    bannerClass = 'conclusion-banner is-muted';
    bannerIcon = 'lock';
  }

  const endorsingHtml =
    model.endorsingSeats && model.endorsingSeats.length > 0
      ? `<div class="endorsement-list">${model.endorsingSeats
          .map(
            (seat) =>
              `<span class="endorsement-chip">${renderAgentBadge(seat.agentId, seat.agentLabel)}${renderIcon(
                'check'
              )}<span>${escapeHtml(seat.seatName)}</span></span>`
          )
          .join('')}</div>`
      : '';

  const finalProposalHtml = model.finalCandidateTitle
    ? `<section class="conclusion-block">
        <h3>${model.outcome === 'consensus' ? '最终方案' : '当前聚焦方案'} · ${escapeHtml(
          model.finalCandidateTitle
        )}${
          model.finalCandidateRevision !== undefined
            ? `（第 ${model.finalCandidateRevision} 版）`
            : ''
        }</h3>
        ${
          model.finalCandidateSummary
            ? `<p class="conclusion-candidate-summary">${escapeHtml(model.finalCandidateSummary)}</p>`
            : ''
        }
        ${endorsingHtml}
      </section>`
    : '';

  const disagreementsHtml =
    model.unresolvedDisagreements.length > 0
      ? `<section class="conclusion-block">
          <h3>未解决分歧</h3>
          ${renderEvidenceList(model.unresolvedDisagreements)}
        </section>`
      : '';

  const todosHtml =
    model.actionItems.length > 0
      ? `<section class="conclusion-block">
          <h3>实施待办</h3>
          ${renderEvidenceList(model.actionItems)}
        </section>`
      : '';

  const hostSummaryHtml = model.hostSummary
    ? `<section class="conclusion-block">
        <h3>原主持总结</h3>
        <div class="conclusion-host-summary">${escapeHtml(model.hostSummary)}</div>
      </section>`
    : '';

  const roundStopHtml = model.roundStopNote
    ? `<p class="conclusion-footnote">${escapeHtml(model.roundStopNote)}</p>`
    : '';

  return `<div class="conclusion-panel">
    <section class="${bannerClass}" role="${
      model.outcome === 'needs_attention' || model.outcome === 'diverged' ? 'alert' : 'status'
    }">
      <div class="conclusion-banner-title">${renderIcon(bannerIcon)}<strong>${escapeHtml(
        model.bannerTitle
      )}</strong></div>
      <p>${escapeHtml(model.bannerDetail)}</p>
    </section>
    ${finalProposalHtml}
    ${disagreementsHtml}
    ${todosHtml}
    ${hostSummaryHtml}
    ${roundStopHtml}
  </div>`;
}
