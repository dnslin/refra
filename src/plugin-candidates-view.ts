// 正式 Refra 插件「候选方案与成员表态」纯视图渲染模块。
// 纯无 DOM、无 demo 数据、不自行投票或推断态度，仅忠实呈现服务返回的候选修订与成员表态事实。

import { resolveAgentIconId } from './plugin-roles.ts';

export type CandidateStanceKind = 'endorse' | 'oppose' | 'reserve' | 'abstain' | 'missing';

export interface CandidateSeatPositionView {
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly seatName: string;
  readonly stance: CandidateStanceKind;
  readonly stanceLabel: string;
  readonly reason?: string;
  readonly suggestion?: string;
  readonly sourceStatementId?: string;
}

export interface CandidateSourceRefView {
  readonly statementId: string;
  readonly label: string;
}

export interface CandidateRevisionView {
  readonly candidateId: string;
  /** 面向用户的友好标识，例如“候选方案” */
  readonly title: string;
  /** 面向用户的修订序号（如 1、2），展示为“第 N 版”而非数据库 UUID */
  readonly revisionNumber: number;
  readonly summary: string;
  readonly isCurrent: boolean;
  readonly isSuperseded?: boolean;
  readonly sources?: readonly CandidateSourceRefView[];
  readonly positions: readonly CandidateSeatPositionView[];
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

function renderAgentBadge(agentId: string, label: string): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge is-sm" aria-hidden="true" title="${escapeHtml(label)}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

export function getStanceBadgeClass(stance: CandidateStanceKind): string {
  switch (stance) {
    case 'endorse':
      return 'is-ok';
    case 'oppose':
      return 'is-error';
    case 'reserve':
      return 'is-warn';
    case 'abstain':
    case 'missing':
    default:
      return 'is-muted';
  }
}

export function renderCandidateCard(candidate: CandidateRevisionView): string {
  const revLabel = `第 ${candidate.revisionNumber} 版`;
  const statusTag = candidate.isSuperseded
    ? '<span class="candidate-rev-tag is-superseded">已被新版本替代</span>'
    : candidate.isCurrent
      ? '<span class="candidate-rev-tag is-current">当前讨论版</span>'
      : '';

  const positionsHtml =
    candidate.positions.length === 0
      ? '<p class="candidate-empty-note">尚无针对此版本的明确表态记录。</p>'
      : `<div class="position-list">${candidate.positions
          .map((pos) => {
            const cls = getStanceBadgeClass(pos.stance);
            const jumpHtml = pos.sourceStatementId
              ? `<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${escapeHtml(
                  pos.sourceStatementId
                )}">查看依据</button>`
              : '';
            return `<div class="position-row" data-seat-id="${escapeHtml(pos.seatId)}">
              <div class="position-row-head">
                <span class="position-seat">
                  ${renderAgentBadge(pos.agentId, pos.agentLabel)}
                  <span class="position-seat-name">${escapeHtml(pos.seatName)}</span>
                </span>
                <span class="position-right">
                  <span class="stance-pill ${cls}">${escapeHtml(pos.stanceLabel)}</span>
                  ${jumpHtml}
                </span>
              </div>
              ${pos.reason ? `<p class="position-reason">${escapeHtml(pos.reason)}</p>` : ''}
              ${
                pos.suggestion
                  ? `<p class="position-suggestion"><strong>建议：</strong>${escapeHtml(pos.suggestion)}</p>`
                  : ''
              }
            </div>`;
          })
          .join('')}</div>`;

  const sourcesHtml =
    candidate.sources && candidate.sources.length > 0
      ? `<div class="candidate-sources" aria-label="来源发言">
          <span class="candidate-sources-label">来源：</span>
          ${candidate.sources
            .map(
              (src) =>
                `<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${escapeHtml(
                  src.statementId
                )}">${escapeHtml(src.label)}</button>`
            )
            .join('')}
        </div>`
      : '';

  return `<article class="candidate-card ${candidate.isSuperseded ? 'is-superseded' : ''}" data-candidate-revision="${candidate.revisionNumber}">
    <header class="candidate-head">
      <div class="candidate-title-group">
        <strong class="candidate-title">${escapeHtml(candidate.title)}</strong>
        <span class="candidate-rev-badge">${escapeHtml(revLabel)}</span>
        ${statusTag}
      </div>
    </header>
    ${candidate.summary ? `<p class="candidate-summary">${escapeHtml(candidate.summary)}</p>` : ''}
    ${sourcesHtml}
    ${positionsHtml}
  </article>`;
}

export function renderCandidatesSection(candidates: readonly CandidateRevisionView[]): string {
  if (candidates.length === 0) {
    return `<section class="candidates-section" aria-label="候选方案">
      <div class="section-divider">候选方案</div>
      <div class="empty-timeline-card" role="status">
        <p>当前尚未形成明确的候选方案修订。</p>
      </div>
    </section>`;
  }

  return `<section class="candidates-section" aria-label="候选方案">
    <div class="section-divider">候选方案（${candidates.length}）</div>
    <div class="candidate-list">${candidates.map(renderCandidateCard).join('')}</div>
  </section>`;
}
