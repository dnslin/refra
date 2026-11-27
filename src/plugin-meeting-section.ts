// 正式 Refra 插件「会议主视图组装」纯模块：整合讨论时间线、候选修订与结论收口，保持 plugin-panel.ts 精简。

import type {
  AvailableAgent,
  BindingState,
  DiscussionStance,
  FollowupCapability,
  FollowupDetail,
  FollowupItem,
  MeetingHistory,
  MeetingSummary,
  PluginFailureCode,
  PreparationSeat,
  ProposalStatement,
  StatementsWindow
} from './shared/plugin-contract.ts';
import type { ClientError } from './orca-bridge.ts';
import {
  mapDiscussionStance,
  mapProposalSeatStatus,
  renderMeetingSeatRow,
  renderMeetingTabs,
  renderProposalStatementCard,
  type MeetingSeatViewItem,
  type MeetingViewTab,
  type ProposalStatementViewItem
} from './plugin-meeting-view.ts';
import {
  renderCandidatesSection,
  type CandidateRevisionView,
  type CandidateSeatPositionView,
  type CandidateSourceRefView
} from './plugin-candidates-view.ts';
import {
  renderConclusionPanel,
  type ConclusionEvidenceItemView,
  type ConclusionViewModel,
  type EndorsingSeatView
} from './plugin-conclusion-view.ts';
import {
  formatDiscussionRoundGroupTitle,
  formatDiscussionRoundLabel,
  getDiscussionRoundBudgetLimit,
  isAtDiscussionRoundLimit
} from './plugin-round-limit.ts';
import {
  describeFollowupReason,
  isActivePendingFollowup,
  mapFollowupPhaseStatus,
  renderCompactMemberPills,
  renderFollowupAnswerContext,
  renderFollowupQueueCard,
  type FollowupQueueCardView,
  type FollowupQuoteRefView
} from './plugin-followup-view.ts';

export type StatementSummaryItem = StatementsWindow['items'][number];

export interface LoadedStatementText {
  text: string;
  suggestion?: string;
  nextOffset: number | null;
  loading: boolean;
  statement?: ProposalStatement;
  error: ClientError | null;
}

export interface LoadedFollowupDetail {
  readonly detail?: FollowupDetail;
  readonly question?: string;
  readonly loading: boolean;
  readonly error: ClientError | null;
}

export interface MeetingSectionRenderInput {
  readonly panel: MeetingSummary & {
    readonly binding?: BindingState;
    readonly closedAt?: number | null;
  };
  readonly isReadOnlyHistory?: boolean;
  readonly availableAgents: readonly AvailableAgent[];
  readonly statementsStatus: 'idle' | 'loading' | 'ready' | 'error';
  readonly statements: readonly StatementSummaryItem[];
  readonly statementsNextCursor: number | null;
  readonly statementsLoadingMore: boolean;
  readonly statementsError: ClientError | null;
  readonly expandedStatements: Readonly<Record<string, boolean>>;
  readonly statementTexts: Readonly<Record<string, LoadedStatementText>>;
  readonly meetingHistory: MeetingHistory | null;
  readonly activeTab: MeetingViewTab;
  readonly highlightedStatementId: string | null;
  readonly followupsStatus?: 'idle' | 'loading' | 'ready' | 'error';
  readonly followups?: readonly FollowupItem[];
  readonly followupsNextCursor?: number | null;
  readonly followupsLoadingMore?: boolean;
  readonly followupsError?: ClientError | null;
  readonly followupDetails?: Readonly<Record<string, LoadedFollowupDetail>>;
  readonly meetingFollowupCapability?: FollowupCapability | null;
  readonly activeComposerSourceId?: string | null;
  readonly composerOpen?: boolean;
  readonly locatedStatement?: string | null;
}

const TARGET_SPECIFIC_FOLLOWUP_REASONS = new Set<PluginFailureCode>([
  'followup_pending',
  'meeting_in_flight',
  'concurrency_limit'
]);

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

function resolveAgentLabel(agents: readonly AvailableAgent[], agentId: string): string {
  const found = agents.find((a) => a.id === agentId);
  return found ? found.name : agentId;
}

function mapStanceToCandidateKind(stance: DiscussionStance): 'endorse' | 'oppose' | 'abstain' {
  return stance === 'object' ? 'oppose' : stance;
}

function renderBindingNotice(binding: BindingState | undefined): string {
  if (!binding || binding === 'bound') return '';
  if (binding === 'expired') {
    return `<section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>原主持会话已过期</span></div>
      <p>会议记录已保留，但原终端主持关联已失效；请在原终端重新确认。</p>
    </section>`;
  }
  return `<section class="orca-callout is-warn" role="alert">
    <div class="callout-title">${renderIcon('alert')}<span>原主持状态待核验</span></div>
    <p>暂时无法确认原终端主持状态，请在原终端核对，勿重复发起。</p>
  </section>`;
}

function isZeroDispatchClosed(
  panel: MeetingSummary & { readonly closedAt?: number | null },
  isReadOnlyHistory: boolean
): boolean {
  return (
    (isReadOnlyHistory || panel.closedAt !== null && panel.closedAt !== undefined) &&
    panel.phase === 'awaiting_dispatch' &&
    panel.dispatchedCount === 0 &&
    panel.answeredCount === 0
  );
}

type BudgetAvailability = 'remaining' | 'exhausted' | 'unknown';

function classifyBudgetAvailability(budget: MeetingSummary['budget']): BudgetAvailability {
  if (!budget) return 'unknown';
  return budget.reservedCount < budget.callLimit ? 'remaining' : 'exhausted';
}

function formatProposalsCompleteNoticeBody(budget: MeetingSummary['budget']): string {
  switch (classifyBudgetAvailability(budget)) {
    case 'remaining':
      return '全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准。';
    case 'exhausted':
      return '全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；当前已批准额度已用尽，如需继续进入交叉讨论请在原主持对话另行批准新增额度。';
    case 'unknown':
    default:
      return '全部席位已提交首轮独立提案，尚未进入交叉讨论或形成共识；原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准。';
  }
}

function formatProposalsCompleteStopNote(budget: MeetingSummary['budget']): string {
  switch (classifyBudgetAvailability(budget)) {
    case 'remaining':
      return '当前停在首轮收齐状态，不会由面板自动进入下一轮；原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准。';
    case 'exhausted':
      return '当前停在首轮收齐状态；当前已批准额度已用尽，如需进入交叉讨论请在原主持对话另行批准新增额度。';
    case 'unknown':
    default:
      return '当前停在首轮收齐状态，不会由面板自动进入下一轮；原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准。';
  }
}

function formatDisagreementStopNote(budget: MeetingSummary['budget']): string {
  switch (classifyBudgetAvailability(budget)) {
    case 'remaining':
      return '已停在当前轮，不会自动开启下一轮；原主持可按已批准范围与可用额度继续组织，仅扩大范围或新增额度时需另行批准。';
    case 'exhausted':
      return '已停在当前轮，不会自动开启下一轮；当前已批准额度已用尽，如需继续请在原主持对话另行批准新增额度。';
    case 'unknown':
    default:
      return '已停在当前轮，不会自动开启下一轮；原主持按已批准范围与可用额度组织后续讨论，扩大范围或新增额度需另行批准。';
  }
}

function renderPhaseNotice(
  panel: MeetingSummary & { readonly closedAt?: number | null },
  isReadOnlyHistory: boolean
): string {
  if (isReadOnlyHistory) {
    if (panel.phase === 'consensus' && panel.conclusion?.outcome === 'consensus') {
      return `<section class="waiting-strip is-complete" role="status">
        <div class="waiting-strip-title">${renderIcon('check')}<span>已结束 · 已达成全员共识</span></div>
        <p>全体在场成员已认可最终候选方案（第 ${panel.conclusion.candidateRevision} 版），可切换“结论与依据”查看完整总结。</p>
      </section>`;
    }
    if (panel.phase === 'disagreement' || panel.conclusion?.outcome === 'disagreement') {
      const rev = panel.conclusion?.candidateRevision ?? panel.discussion?.candidate.revision;
      return `<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>已结束 · 存在分歧</span></div>
        <p>${
          rev ? `针对第 ${rev} 版候选方案未能达成全员一致认可并已关闭归档；` : '本场会议未达成全员共识并已关闭归档；'
        }以下记录保持只读。</p>
      </section>`;
    }
    if (isZeroDispatchClosed(panel, true)) {
      return `<section class="waiting-strip" role="status">
        <div class="waiting-strip-title">${renderIcon('lock')}<span>已结束 · 未进行讨论</span></div>
        <p>该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。</p>
      </section>`;
    }
    if (panel.phase === 'stopped') {
      return `<section class="waiting-strip" role="status">
        <div class="waiting-strip-title">${renderIcon('lock')}<span>已结束 · 已停止</span></div>
        <p>该会议已停止并归档，已有发言保持只读保留，未形成共识。</p>
      </section>`;
    }
    if (panel.phase === 'proposals_complete') {
      return `<section class="waiting-strip" role="status">
        <div class="waiting-strip-title">${renderIcon('lock')}<span>已结束 · 仅完成首轮提案</span></div>
        <p>该会议在首轮提案收齐后关闭，未进入交叉讨论，未形成共识。</p>
      </section>`;
    }
    return `<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${renderIcon('lock')}<span>已结束 · 未收口</span></div>
      <p>该会议在未完成收口状态下关闭，已有记录保持只读保留，未形成共识。</p>
    </section>`;
  }

  if (panel.phase === 'needs_attention') {
    return `<section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>部分席位需要处理</span></div>
      <p>存在派发失败或回报状态不明的席位，系统未自动重发；请在原主持终端核对。</p>
    </section>`;
  }
  if (panel.phase === 'proposals_complete') {
    return `<section class="waiting-strip is-complete" role="status">
      <div class="waiting-strip-title">${renderIcon('check')}<span>首轮提案已收齐，待交叉讨论</span></div>
      <p>${formatProposalsCompleteNoticeBody(panel.budget)}</p>
    </section>`;
  }
  if (panel.phase === 'consensus' && panel.conclusion?.outcome === 'consensus') {
    return `<section class="waiting-strip is-complete" role="status">
      <div class="waiting-strip-title">${renderIcon('check')}<span>已达成全员共识</span></div>
      <p>全体在场成员已认可当前候选方案（第 ${panel.conclusion.candidateRevision} 版），可切换“候选与结论”查看完整依据。</p>
    </section>`;
  }
  if (panel.phase === 'disagreement' || panel.conclusion?.outcome === 'disagreement') {
    const rev = panel.conclusion?.candidateRevision ?? panel.discussion?.candidate.revision;
    const reachedLimit = isAtDiscussionRoundLimit(
      panel.discussion?.roundNumber,
      panel.configuration.maxDiscussionRounds
    );
    return `<section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>本轮存在分歧 · 未达成共识</span></div>
      <p>${
        rev ? `针对第 ${rev} 版候选方案存在反对、弃权或未确认票；` : ''
      }${
        reachedLimit && panel.discussion && panel.configuration.maxDiscussionRounds
          ? `已达本场冻结的交叉讨论轮数上限（${panel.discussion.roundNumber}/${panel.configuration.maxDiscussionRounds} 轮），不可继续追加轮次，请按当前真实分歧收口。`
          : '已停在当前轮，未获准继续前不会自动开启下一轮。'
      }</p>
    </section>`;
  }
  if (panel.phase === 'stopped') {
    return `<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${renderIcon('lock')}<span>会议已停止</span></div>
      <p>原主持已停止派发新任务，已有正式发言保持只读保留。</p>
    </section>`;
  }
  return '';
}

function resolveStatementQuoteRef(
  statementId: string,
  stmtById: ReadonlyMap<string, StatementSummaryItem>,
  seatById: ReadonlyMap<string, PreparationSeat>,
  availableAgents: readonly AvailableAgent[],
  statementTexts: Readonly<Record<string, LoadedStatementText>>
): FollowupQuoteRefView {
  const refStmt = stmtById.get(statementId);
  if (!refStmt) {
    return {
      statementId,
      authorName: '历史分页中的原发言',
      preview: '点击“定位原文”按需读取完整发言内容。'
    };
  }
  const seat = seatById.get(refStmt.seatId);
  const agentId = seat?.agent ?? '';
  const agentLabel = agentId ? resolveAgentLabel(availableAgents, agentId) : refStmt.seatId;
  const authorName = seat?.displayName || agentLabel;
  const loaded = statementTexts[statementId];
  return {
    statementId,
    authorName,
    preview: loaded?.text || refStmt.preview
  };
}

function canOfferFollowupAskButton(input: MeetingSectionRenderInput): boolean {
  if (input.isReadOnlyHistory) return false;
  if (input.panel.phase === 'stopped') return false;
  const cap = input.meetingFollowupCapability;
  if (!cap) return false;
  if (cap.enabled) return true;
  return TARGET_SPECIFIC_FOLLOWUP_REASONS.has(cap.reason);
}

function renderMeetingFollowupCapabilityNotice(input: MeetingSectionRenderInput): string {
  if (input.isReadOnlyHistory) return '';
  const cap = input.meetingFollowupCapability;
  if (!cap || cap.enabled) return '';
  if (TARGET_SPECIFIC_FOLLOWUP_REASONS.has(cap.reason)) return '';
  return `<div class="followup-capability-notice" role="status">
    ${renderIcon('info')}
    <span>定向追问暂不可用：${escapeHtml(describeFollowupReason(cap.reason))}</span>
  </div>`;
}

function buildStatementViewItem(
  stmt: StatementSummaryItem,
  seatById: ReadonlyMap<string, PreparationSeat>,
  stmtById: ReadonlyMap<string, StatementSummaryItem>,
  input: MeetingSectionRenderInput
): ProposalStatementViewItem {
  const seat = seatById.get(stmt.seatId);
  const agentId = seat?.agent ?? '';
  const agentLabel = agentId ? resolveAgentLabel(input.availableAgents, agentId) : stmt.seatId;
  const authorName = seat?.displayName || agentLabel;
  const cached = input.statementTexts[stmt.statementId];
  const hasLoadedText =
    cached !== undefined && (cached.text.length > 0 || (!cached.loading && !cached.error));

  const offerAsk = canOfferFollowupAskButton(input);
  const isCurrentVersion = stmt.inputVersion === input.panel.inputVersion;
  const canAskFollowup = offerAsk && isCurrentVersion;
  const followupDisabledNote =
    offerAsk && !isCurrentVersion ? '较早版本发言（不可追问）' : null;

  let followupContextHtml: string | undefined;
  let candidateRevision: number | undefined;
  if (stmt.kind === 'discussion') {
    candidateRevision = stmt.candidateRevision;
  } else if (stmt.kind === 'followup_answer') {
    candidateRevision = stmt.candidate?.candidateRevision;
    const detailEntry = input.followupDetails?.[stmt.requestId];
    const questionText =
      detailEntry?.detail?.question ??
      detailEntry?.question ??
      (detailEntry?.loading ? '正在读取追问正文…' : undefined);
    const quoteRef = resolveStatementQuoteRef(
      stmt.referenceStatementId,
      stmtById,
      seatById,
      input.availableAgents,
      input.statementTexts
    );
    followupContextHtml = renderFollowupAnswerContext(questionText, quoteRef);
  }

  return {
    statementId: stmt.statementId,
    seatId: stmt.seatId,
    agentId,
    agentLabel,
    authorName,
    role: seat?.role ?? '',
    kind: stmt.kind,
    stance: stmt.kind === 'discussion' ? stmt.stance : undefined,
    candidateRevision,
    highlighted: input.highlightedStatementId === stmt.statementId,
    targetedForFollowup:
      Boolean(input.composerOpen) && input.activeComposerSourceId === stmt.statementId,
    canAskFollowup,
    followupDisabledNote,
    followupContextHtml,
    preview: stmt.preview,
    loadedText: hasLoadedText ? cached.text : null,
    suggestion: cached?.suggestion,
    nextOffset: cached ? cached.nextOffset : null,
    expanded: Boolean(input.expandedStatements[stmt.statementId]),
    loadingFullText: Boolean(cached?.loading),
    textLoadError: cached?.error ? cached.error.message : null
  };
}

function buildCandidateRevisions(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>
): CandidateRevisionView[] {
  const { panel, statements, statementTexts, availableAgents } = input;
  const discussionStmts = statements.filter(
    (s): s is Extract<StatementSummaryItem, { kind: 'discussion' }> => s.kind === 'discussion'
  );
  const proposalById = new Map(
    statements
      .filter((s) => s.kind === 'proposal')
      .map((s) => [s.statementId, s])
  );

  const candidates: CandidateRevisionView[] = [];

  if (panel.discussion) {
    const activeCand = panel.discussion.candidate;
    const sources: CandidateSourceRefView[] = activeCand.sourceStatementIds.map((sid, idx) => {
      const srcStmt = proposalById.get(sid);
      const srcSeat = srcStmt ? seatById.get(srcStmt.seatId) : undefined;
      const label = srcSeat?.displayName
        ? `${srcSeat.displayName} · 首轮提案`
        : `首轮提案 #${idx + 1}`;
      return { statementId: sid, label };
    });

    const latestBySeat = new Map<string, Extract<StatementSummaryItem, { kind: 'discussion' }>>();
    for (const stmt of discussionStmts) {
      if (
        stmt.candidateId === activeCand.candidateId &&
        stmt.candidateRevision === activeCand.revision
      ) {
        latestBySeat.set(stmt.seatId, stmt);
      }
    }

    const positions: CandidateSeatPositionView[] = panel.configuration.seats.map((seat) => {
      const agentLabel = resolveAgentLabel(availableAgents, seat.agent);
      const seatName = seat.displayName || agentLabel;
      const voteStmt = latestBySeat.get(seat.seatId);
      if (!voteStmt) {
        return {
          seatId: seat.seatId,
          agentId: seat.agent,
          agentLabel,
          seatName,
          stance: 'missing',
          stanceLabel: panel.seatProgress.some((progress) => progress.seatId === seat.seatId && progress.status === 'answered')
            ? '表态尚未加载' : '未表态'
        };
      }
      const mapped = mapDiscussionStance(voteStmt.stance);
      const loaded = statementTexts[voteStmt.statementId];
      return {
        seatId: seat.seatId,
        agentId: seat.agent,
        agentLabel,
        seatName,
        stance: mapStanceToCandidateKind(voteStmt.stance),
        stanceLabel: mapped.label,
        reason: loaded?.text || voteStmt.preview,
        suggestion: loaded?.suggestion,
        sourceStatementId: voteStmt.statementId
      };
    });

    candidates.push({
      candidateId: activeCand.candidateId,
      title: '候选方案',
      revisionNumber: activeCand.revision,
      summary: activeCand.text,
      isCurrent: true,
      isSuperseded: false,
      sources,
      positions
    });
  }

  // 若历史发言中存在更早版本的修订（已被新版本替代），按修订号倒序展示，帮助用户区分“同一方案的哪一版”
  const activeKey = panel.discussion
    ? `${panel.discussion.candidate.candidateId}#${panel.discussion.candidate.revision}`
    : null;
  const priorGroups = new Map<
    string,
    { candidateId: string; revision: number; items: Extract<StatementSummaryItem, { kind: 'discussion' }>[] }
  >();
  for (const stmt of discussionStmts) {
    const key = `${stmt.candidateId}#${stmt.candidateRevision}`;
    if (key === activeKey) continue;
    let group = priorGroups.get(key);
    if (!group) {
      group = { candidateId: stmt.candidateId, revision: stmt.candidateRevision, items: [] };
      priorGroups.set(key, group);
    }
    group.items.push(stmt);
  }

  const sortedPrior = [...priorGroups.values()].sort((a, b) => b.revision - a.revision);
  for (const group of sortedPrior) {
    const positions: CandidateSeatPositionView[] = group.items.map((stmt) => {
      const seat = seatById.get(stmt.seatId);
      const agentId = seat?.agent ?? '';
      const agentLabel = agentId ? resolveAgentLabel(availableAgents, agentId) : stmt.seatId;
      const mapped = mapDiscussionStance(stmt.stance);
      const loaded = statementTexts[stmt.statementId];
      return {
        seatId: stmt.seatId,
        agentId,
        agentLabel,
        seatName: seat?.displayName || agentLabel,
        stance: mapStanceToCandidateKind(stmt.stance),
        stanceLabel: mapped.label,
        reason: loaded?.text || stmt.preview,
        suggestion: loaded?.suggestion,
        sourceStatementId: stmt.statementId
      };
    });

    candidates.push({
      candidateId: group.candidateId,
      title: '候选方案',
      revisionNumber: group.revision,
      summary: '早先讨论版本（已有更新修订）。',
      isCurrent: false,
      isSuperseded: true,
      positions
    });
  }

  return candidates;
}

function buildConclusionViewModel(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>
): ConclusionViewModel {
  const { panel, statements, statementTexts, meetingHistory, availableAgents } = input;
  const discussion = panel.discussion;
  const conclusion = panel.conclusion;
  const hostSummary = meetingHistory?.hostSummary;

  const stmtById = new Map(statements.map((s) => [s.statementId, s]));
  const relevantDiscussionStmts = conclusion
    ? conclusion.statementIds
        .map((id) => stmtById.get(id))
        .filter((s): s is Extract<StatementSummaryItem, { kind: 'discussion' }> =>
          Boolean(s && s.kind === 'discussion')
        )
    : discussion
      ? statements.filter(
          (s): s is Extract<StatementSummaryItem, { kind: 'discussion' }> =>
            s.kind === 'discussion' &&
            s.candidateId === discussion.candidate.candidateId &&
            s.candidateRevision === discussion.candidate.revision
        )
      : [];

  const seatDisplayName = (seatId: string): string => {
    const seat = seatById.get(seatId);
    if (!seat) return seatId;
    return seat.displayName || resolveAgentLabel(availableAgents, seat.agent);
  };

  const unresolvedDisagreements: ConclusionEvidenceItemView[] = [];
  const actionItems: ConclusionEvidenceItemView[] = [];
  const endorsingSeats: EndorsingSeatView[] = [];

  for (const stmt of relevantDiscussionStmts) {
    const seat = seatById.get(stmt.seatId);
    const agentId = seat?.agent ?? '';
    const agentLabel = agentId ? resolveAgentLabel(availableAgents, agentId) : stmt.seatId;
    const seatName = seatDisplayName(stmt.seatId);
    const loaded = statementTexts[stmt.statementId];
    const bodyText = loaded?.text || stmt.preview;

    if (stmt.stance === 'endorse') {
      endorsingSeats.push({ seatId: stmt.seatId, agentId, agentLabel, seatName });
      if (loaded?.suggestion) {
        actionItems.push({
          text: `${seatName}：${loaded.suggestion}`,
          sourceStatementId: stmt.statementId,
          sourceLabel: '查看来源'
        });
      }
    } else {
      const stanceLabel = stmt.stance === 'object' ? '反对' : '弃权';
      unresolvedDisagreements.push({
        text: `${seatName}（${stanceLabel}）：${bodyText}`,
        sourceStatementId: stmt.statementId,
        sourceLabel: '定位原文'
      });
      if (loaded?.suggestion) {
        actionItems.push({
          text: `${seatName} 建议：${loaded.suggestion}`,
          sourceStatementId: stmt.statementId,
          sourceLabel: '查看来源'
        });
      }
    }
  }

  const isHistory = Boolean(input.isReadOnlyHistory);

  // 严格只以服务端 phase + conclusion.outcome 判定共识，绝不靠前端数票推测
  if (panel.phase === 'consensus' && conclusion?.outcome === 'consensus') {
    return {
      outcome: 'consensus',
      bannerTitle: isHistory ? '已结束 · 已达成全员共识' : '已达成全员共识',
      bannerDetail: isHistory
        ? `该会议已获全体在场席位（${panel.configuration.seats.length}/${panel.configuration.seats.length}）一致认可并关闭归档。`
        : `服务已确认全部在场席位（${panel.configuration.seats.length}/${panel.configuration.seats.length}）明确认可当前候选方案。`,
      finalCandidateTitle: '候选方案',
      finalCandidateRevision: conclusion.candidateRevision,
      finalCandidateSummary: discussion?.candidate.text,
      endorsingSeats,
      unresolvedDisagreements: [],
      actionItems,
      hostSummary,
      roundStopNote: isHistory
        ? undefined
        : '本轮已收口；如需归档结束或另起议题，请在原主持对话确认。'
    };
  }

  if (panel.phase === 'disagreement' || conclusion?.outcome === 'disagreement') {
    const rev = conclusion?.candidateRevision ?? discussion?.candidate.revision;
    const reachedLimit = isAtDiscussionRoundLimit(
      discussion?.roundNumber,
      panel.configuration.maxDiscussionRounds
    );
    const activeStopNote =
      reachedLimit && discussion && panel.configuration.maxDiscussionRounds
        ? `已达本场冻结的交叉讨论轮数上限（${discussion.roundNumber}/${panel.configuration.maxDiscussionRounds} 轮），不可通过追加预算继续开轮，请按当前分歧收口或由原主持关闭归档。`
        : formatDisagreementStopNote(panel.budget);
    return {
      outcome: 'diverged',
      bannerTitle: isHistory ? '已结束 · 存在分歧' : '存在分歧 · 未达成共识',
      bannerDetail: isHistory
        ? '该会议未达成全员一致认可并已关闭归档，以下保留最终焦点方案、各方表态依据与原主持总结。'
        : '本轮未获得全体在场成员一致认可，已按分歧收口并保留各方依据。',
      finalCandidateTitle: discussion || conclusion ? '候选方案' : undefined,
      finalCandidateRevision: rev,
      finalCandidateSummary: discussion?.candidate.text,
      endorsingSeats: endorsingSeats.length > 0 ? endorsingSeats : undefined,
      unresolvedDisagreements,
      actionItems,
      hostSummary,
      roundStopNote: isHistory ? undefined : activeStopNote
    };
  }

  if (isZeroDispatchClosed(panel, isHistory)) {
    return {
      outcome: 'stopped',
      bannerTitle: '已结束 · 未进行讨论',
      bannerDetail: '该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。',
      unresolvedDisagreements: [],
      actionItems: [],
      hostSummary
    };
  }

  if (panel.phase === 'proposals_complete') {
    return {
      outcome: isHistory ? 'stopped' : 'paused_at_round',
      bannerTitle: isHistory ? '已结束 · 仅完成首轮提案' : '首轮提案已收齐，待交叉讨论',
      bannerDetail: isHistory
        ? '该会议在首轮独立提案收齐后关闭，未进入交叉讨论，未形成共识。'
        : '首轮独立提案仅用于收集各方方案，不代表已达成共识或会议结束。',
      unresolvedDisagreements: [],
      actionItems: [],
      hostSummary,
      roundStopNote: isHistory
        ? undefined
        : formatProposalsCompleteStopNote(panel.budget)
    };
  }

  if (panel.phase === 'discussion_running') {
    const roundNo = discussion?.roundNumber ?? 1;
    if (isHistory) {
      return {
        outcome: 'stopped',
        bannerTitle: '已结束 · 未收口',
        bannerDetail: `该会议在交叉讨论第 ${roundNo} 轮未完成收口时关闭，未形成共识。`,
        finalCandidateTitle: discussion || conclusion ? '候选方案' : undefined,
        finalCandidateRevision: discussion?.candidate.revision,
        finalCandidateSummary: discussion?.candidate.text,
        endorsingSeats: endorsingSeats.length > 0 ? endorsingSeats : undefined,
        unresolvedDisagreements,
        actionItems,
        hostSummary
      };
    }
    return {
      outcome: 'in_progress',
      bannerTitle: `交叉讨论第 ${roundNo} 轮进行中`,
      bannerDetail: `本轮已收到 ${panel.answeredCount}/${panel.configuration.seats.length} 席位表态，尚待服务收口判定。`,
      finalCandidateTitle: discussion || conclusion ? '候选方案' : undefined,
      finalCandidateRevision: discussion?.candidate.revision,
      finalCandidateSummary: discussion?.candidate.text,
      endorsingSeats: endorsingSeats.length > 0 ? endorsingSeats : undefined,
      unresolvedDisagreements,
      actionItems,
      hostSummary
    };
  }

  if (panel.phase === 'needs_attention') {
    return {
      outcome: 'needs_attention',
      bannerTitle: isHistory ? '已结束 · 未收口' : '部分席位待核对',
      bannerDetail: isHistory
        ? '该会议存在未完成或异常席位并已关闭归档，未形成共识。'
        : '当前存在派发失败或结果不明的席位，暂无法形成有效结论。',
      finalCandidateTitle: discussion || conclusion ? '候选方案' : undefined,
      finalCandidateRevision: discussion?.candidate.revision,
      finalCandidateSummary: discussion?.candidate.text,
      unresolvedDisagreements,
      actionItems,
      hostSummary
    };
  }

  if (panel.phase === 'stopped') {
    return {
      outcome: 'stopped',
      bannerTitle: isHistory ? '已结束 · 已停止' : '会议已停止',
      bannerDetail: isHistory
        ? '该会议已停止并关闭归档，已有发言保持只读保留，未形成共识。'
        : '原主持已停止本次会议，不再派发新任务；已有发言保持只读保留。',
      finalCandidateTitle: discussion || conclusion ? '候选方案' : undefined,
      finalCandidateRevision: discussion?.candidate.revision,
      finalCandidateSummary: discussion?.candidate.text,
      unresolvedDisagreements,
      actionItems,
      hostSummary
    };
  }

  return {
    outcome: isHistory ? 'stopped' : 'in_progress',
    bannerTitle: isHistory
      ? '已结束 · 未收口'
      : panel.phase === 'awaiting_dispatch'
        ? '会议已创建，成员尚未派发'
        : '首轮独立提案进行中',
    bannerDetail: isHistory
      ? `该会议在首轮阶段关闭（已提交 ${panel.answeredCount}/${panel.configuration.seats.length}），未形成共识。`
      : `当前已提交首轮提案 ${panel.answeredCount}/${panel.configuration.seats.length}，尚未进入交叉讨论或形成结论。`,
    unresolvedDisagreements: [],
    actionItems: [],
    hostSummary
  };
}

function renderLocatedExternalStatementSection(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>
): string {
  const statementId = input.locatedStatement;
  if (!statementId || input.statements.some((stmt) => stmt.statementId === statementId)) return '';
  const cached = input.statementTexts[statementId];
  if (cached?.error && !cached.text) {
    return `<section class="located-statement-box is-error" tabindex="-1" role="alert" aria-label="引用原文读取失败">
      <div class="located-statement-head">
        <span>无法读取所引用的原文</span>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
      </div>
      <p class="located-statement-err">${escapeHtml(cached.error.message)}</p>
      <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(statementId)}">重试</button>
    </section>`;
  }
  if (!cached?.statement) {
    return `<section class="located-statement-box" tabindex="-1" role="status" aria-label="已定位的引用原文">
      <div class="located-statement-head">
        <span>正在读取分页外引用原文…</span>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
      </div>
    </section>`;
  }
  const statement = { ...cached.statement, preview: cached.text };
  const stmtById = new Map(input.statements.map((stmt) => [stmt.statementId, stmt]));
  const item = buildStatementViewItem(statement, seatById, stmtById, input);
  return `<section class="located-statement-box" tabindex="-1" aria-label="已定位的引用原文">
    <div class="located-statement-head">
      <span>已定位到分页外原文 · ${escapeHtml(item.authorName)}</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="dismiss-located-statement">关闭</button>
    </div>
    ${renderProposalStatementCard(item)}
  </section>`;
}

function renderFollowupsQueueSection(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>,
  stmtById: ReadonlyMap<string, StatementSummaryItem>
): string {
  const followups = input.followups ?? [];
  const queueItems = followups.filter((item) => item.phase !== 'answered' && item.phase !== 'cancelled');
  const hasLoadError = input.followupsStatus === 'error' && followups.length === 0;

  if (hasLoadError && input.followupsError && input.followupsError.code !== 'transport_error') {
    return `<div class="timeline-round-group" data-round-group="followups-queue">
      <div class="section-divider">定向追问状态</div>
      <div class="proposal-inline-error" role="alert">
        <span>${escapeHtml(input.followupsError.message)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-followups">重试</button>
      </div>
    </div>`;
  }

  if (queueItems.length === 0 && !input.followupsNextCursor) return '';

  const cardsHtml = queueItems
    .map((item) => {
      const targetSeat = seatById.get(item.targetSeatId);
      const targetAgentId = targetSeat?.agent ?? '';
      const targetAgentLabel = targetAgentId
        ? resolveAgentLabel(input.availableAgents, targetAgentId)
        : item.targetSeatId;
      const targetSeatName = targetSeat?.displayName || targetAgentLabel;
      const mapped = mapFollowupPhaseStatus(item.phase, item.reminder, item.reason);
      const detailEntry = input.followupDetails?.[item.requestId];
      const question =
        detailEntry?.detail?.question ??
        detailEntry?.question ??
        (detailEntry?.error
          ? `无法读取追问正文：${detailEntry.error.message}`
          : '正在读取追问正文…');
      const quoteRef = resolveStatementQuoteRef(
        item.referenceStatementId,
        stmtById,
        seatById,
        input.availableAgents,
        input.statementTexts
      );
      const cardView: FollowupQueueCardView = {
        followupId: item.requestId,
        targetSeatName,
        targetAgentId,
        targetAgentLabel,
        statusKind: item.phase,
        statusLabel: mapped.label,
        statusDetail: mapped.detail,
        question,
        quoteRef,
        answerStatementId: item.answerStatementId ?? null,
        reminderWarning: mapped.reminderWarning
      };
      return renderFollowupQueueCard(cardView);
    })
    .join('');

  const loadMoreHtml =
    input.followupsNextCursor !== null && input.followupsNextCursor !== undefined
      ? `<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-followups" ${
            input.followupsLoadingMore ? 'disabled' : ''
          }>
            ${renderIcon('refresh')}<span>${input.followupsLoadingMore ? '加载中…' : '加载更多追问'}</span>
          </button>
        </div>`
      : '';

  const queueHeading = input.isReadOnlyHistory
    ? `未完成追问记录（${queueItems.length}）`
    : `定向追问进行中（${queueItems.length}）`;

  return `<div class="timeline-round-group" data-round-group="followups-queue">
    <div class="section-divider">${queueHeading}</div>
    <div class="proposal-list">${cardsHtml}</div>
    ${loadMoreHtml}
  </div>`;
}

function renderGroupedStatementsSection(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>
): string {
  const { panel, statementsStatus, statements, statementsError, statementsNextCursor, statementsLoadingMore } =
    input;
  const stmtById = new Map<string, StatementSummaryItem>(
    statements.map((s) => [s.statementId, s])
  );
  const capabilityNoticeHtml = renderMeetingFollowupCapabilityNotice(input);
  const locatedHtml = renderLocatedExternalStatementSection(input, seatById);
  const queueHtml = renderFollowupsQueueSection(input, seatById, stmtById);

  if (statementsStatus === 'loading' && statements.length === 0) {
    return `<section class="proposals-section" aria-label="讨论记录">
      <div class="section-divider">讨论记录</div>
      ${capabilityNoticeHtml}
      ${locatedHtml}
      ${queueHtml}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${renderIcon('refra')}<span>正在读取发言记录…</span></div>
      </div>
    </section>`;
  }

  if (statementsStatus === 'error' && statements.length === 0) {
    const loadErrorTitle = panel.discussion ? '无法读取讨论记录' : '无法读取提案记录';
    return `<section class="proposals-section" aria-label="讨论记录">
      <div class="section-divider">讨论记录</div>
      ${capabilityNoticeHtml}
      ${locatedHtml}
      ${queueHtml}
      <div class="orca-callout is-error" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>${loadErrorTitle}</span></div>
        <p>${escapeHtml(statementsError?.message ?? '读取会议发言失败。')}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-statements">
            ${renderIcon('refresh')}<span>重试</span>
          </button>
        </div>
      </div>
    </section>`;
  }

  if (statements.length === 0) {
    const isHistory = Boolean(input.isReadOnlyHistory);
    let emptyTitle = '暂无发言记录';
    let emptyDesc = '当前未读取到正式发言。';
    if (isZeroDispatchClosed(panel, isHistory)) {
      emptyTitle = '未进行讨论（零派发关闭）';
      emptyDesc = '该历史会议关闭前未派发任何成员席位，无正式发言记录。';
    } else if (isHistory) {
      emptyTitle = '暂无已入库发言';
      emptyDesc = '该历史会议未记录任何正式发言。';
    } else if (panel.phase === 'awaiting_dispatch') {
      emptyTitle = '会议已创建，成员尚未派发';
      emptyDesc = '当前尚未派发成员任务，暂无讨论发言。';
    } else if (panel.phase === 'proposals_running') {
      emptyTitle = '首轮提案进行中';
      emptyDesc = '已派发成员正在独立准备提案，正式发言入库后会在此显示。';
    } else if (panel.phase === 'discussion_running') {
      emptyTitle = `交叉讨论第 ${panel.discussion?.roundNumber ?? 1} 轮进行中`;
      emptyDesc = '正在等待成员提交本轮交叉表态。';
    } else if (panel.phase === 'needs_attention') {
      emptyTitle = '暂无已入库发言';
      emptyDesc = '部分席位派发或回报异常，请先在原主持终端核对。';
    } else if (panel.phase === 'stopped') {
      emptyTitle = '暂无已入库发言';
      emptyDesc = '会议已停止，未记录任何正式发言。';
    }

    return `<section class="proposals-section" aria-label="讨论记录">
      <div class="section-divider">讨论记录（0）</div>
      ${capabilityNoticeHtml}
      ${locatedHtml}
      ${queueHtml}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${renderIcon('refra')}<span>${escapeHtml(emptyTitle)}</span></div>
        <p>${escapeHtml(emptyDesc)}</p>
      </div>
    </section>`;
  }

  const proposals = statements.filter((s) => s.kind === 'proposal');
  const discussions = statements.filter(
    (s): s is Extract<StatementSummaryItem, { kind: 'discussion' }> => s.kind === 'discussion'
  );
  const followupAnswers = statements.filter(
    (s): s is Extract<StatementSummaryItem, { kind: 'followup_answer' }> =>
      s.kind === 'followup_answer'
  );

  // 按出现顺序将交叉讨论按 roundId 分组，清楚区分“首轮提案”与“交叉讨论第 N 轮”
  const roundGroups: {
    roundId: string;
    roundLabel: string;
    candidateRevision: number;
    items: Extract<StatementSummaryItem, { kind: 'discussion' }>[];
  }[] = [];
  const roundIndexById = new Map<string, number>();

  const frozenMaxRounds = panel.configuration.maxDiscussionRounds;

  for (const stmt of discussions) {
    let idx = roundIndexById.get(stmt.roundId);
    if (idx === undefined) {
      idx = roundGroups.length;
      roundIndexById.set(stmt.roundId, idx);
      const roundNo =
        panel.discussion && panel.discussion.roundId === stmt.roundId
          ? panel.discussion.roundNumber
          : idx + 1;
      roundGroups.push({
        roundId: stmt.roundId,
        roundLabel: formatDiscussionRoundGroupTitle(
          roundNo,
          stmt.candidateRevision,
          frozenMaxRounds
        ),
        candidateRevision: stmt.candidateRevision,
        items: []
      });
    }
    roundGroups[idx]!.items.push(stmt);
  }

  const groupsHtml: string[] = [];

  if (proposals.length > 0) {
    groupsHtml.push(`
      <div class="timeline-round-group" data-round-group="proposals">
        <div class="section-divider">首轮独立提案（${proposals.length}）</div>
        <div class="proposal-list">${proposals
          .map((stmt) =>
            renderProposalStatementCard(buildStatementViewItem(stmt, seatById, stmtById, input))
          )
          .join('')}</div>
      </div>
    `);
  }

  for (let i = 0; i < roundGroups.length; i += 1) {
    const group = roundGroups[i]!;
    groupsHtml.push(`
      <div class="timeline-round-group" data-round-group="discussion-${i + 1}">
        <div class="section-divider">${escapeHtml(group.roundLabel)}（${group.items.length}）</div>
        <div class="proposal-list">${group.items
          .map((stmt) =>
            renderProposalStatementCard(buildStatementViewItem(stmt, seatById, stmtById, input))
          )
          .join('')}</div>
      </div>
    `);
  }

  // 若已进入交叉讨论第 N 轮，但本轮尚未收到任何交叉发言（0 进度），显式标出本轮等待态而非沿用首轮 3/3
  if (
    panel.discussion &&
    !roundIndexById.has(panel.discussion.roundId) &&
    (panel.phase === 'discussion_running' ||
      panel.phase === 'needs_attention' ||
      panel.phase === 'stopped')
  ) {
    groupsHtml.push(`
      <div class="timeline-round-group" data-round-group="discussion-active-${panel.discussion.roundNumber}">
        <div class="section-divider">${escapeHtml(
          formatDiscussionRoundGroupTitle(
            panel.discussion.roundNumber,
            panel.discussion.candidate.revision,
            frozenMaxRounds
          )
        )}</div>
        <div class="empty-timeline-card" role="status">
          <div class="empty-timeline-title">${renderIcon('refra')}<span>本轮交叉讨论尚未收到成员表态（${panel.answeredCount}/${panel.configuration.seats.length}）</span></div>
          <p>首轮提案已保留在上方；当前轮仅在成员正式回报入库后计入已提交。</p>
        </div>
      </div>
    `);
  }

  if (followupAnswers.length > 0) {
    groupsHtml.push(`
      <div class="timeline-round-group" data-round-group="followup-answers">
        <div class="section-divider">定向追问回答（${followupAnswers.length}）</div>
        <div class="proposal-list">${followupAnswers
          .map((stmt) =>
            renderProposalStatementCard(buildStatementViewItem(stmt, seatById, stmtById, input))
          )
          .join('')}</div>
      </div>
    `);
  }

  const paginationErrorHtml =
    statementsError && statements.length > 0
      ? `<div class="proposal-inline-error" role="alert">
          <span>${escapeHtml(statementsError.message)}</span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-statements">重试</button>
        </div>`
      : '';

  const loadMoreHtml =
    statementsNextCursor !== null
      ? `<div class="timeline-more-row">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-more-statements" ${
            statementsLoadingMore ? 'disabled' : ''
          }>
            ${renderIcon('refresh')}<span>${statementsLoadingMore ? '加载中…' : '加载更多发言'}</span>
          </button>
        </div>`
      : '';

  return `<section class="proposals-section" aria-label="讨论记录">
    ${capabilityNoticeHtml}
    ${locatedHtml}
    ${groupsHtml.join('')}
    ${queueHtml}
    ${paginationErrorHtml}
    ${loadMoreHtml}
  </section>`;
}

function renderActiveCandidateCompactStrip(
  candidates: readonly CandidateRevisionView[],
  roundNumber: number
): string {
  const current = candidates.find((c) => c.isCurrent);
  if (!current) return '';
  const sourcesHtml =
    current.sources && current.sources.length > 0
      ? `<div class="candidate-sources">
          <span class="candidate-sources-label">基于：</span>
          ${current.sources
            .map(
              (src) =>
                `<button type="button" class="source-jump-link" data-action="locate-statement" data-statement-id="${escapeHtml(
                  src.statementId
                )}">${escapeHtml(src.label)}</button>`
            )
            .join('')}
        </div>`
      : '';

  return `<section class="active-candidate-strip" aria-label="本轮候选方案">
    <div class="active-candidate-head">
      <div class="candidate-title-group">
        <strong>第 ${roundNumber} 轮候选</strong>
        <span class="candidate-rev-badge">第 ${current.revisionNumber} 版</span>
      </div>
      <button type="button" class="source-jump-link" data-action="switch-meeting-tab" data-meeting-tab="conclusion">查看表态与结论</button>
    </div>
    <p class="active-candidate-text">${escapeHtml(current.summary)}</p>
    ${sourcesHtml}
  </section>`;
}

function formatCapabilityFooterNote(panel: MeetingSummary, isReadOnlyHistory: boolean): string {
  if (isReadOnlyHistory) {
    return '历史记录仅供只读回看；不会重新激活会议，也不会覆盖当前准备配置。';
  }
  const hasInFlight = panel.seatProgress.some(
    (s) => s.status === 'reserved' || s.status === 'dispatched'
  );
  if (hasInFlight) {
    return '当前有席位在途，不可直接空会议关闭；如需停止新派发请在原主持对话确认。';
  }
  if (panel.phase === 'awaiting_dispatch' && panel.dispatchedCount === 0) {
    return '当前无在途席位；如需结束空会议，请在原主持对话确认，历史记录会保留。';
  }
  if (
    isAtDiscussionRoundLimit(
      panel.discussion?.roundNumber,
      panel.configuration.maxDiscussionRounds
    )
  ) {
    return '已达本场交叉讨论轮数上限，不可继续追加轮次；如需结束归档请在原主持对话确认，历史记录会保留。';
  }
  return '如需停止、结束归档，或扩大范围/新增额度，请在原主持对话确认，历史记录会保留。';
}

export function renderMeetingMainSection(input: MeetingSectionRenderInput): string {
  const { panel, availableAgents, activeTab } = input;
  const isReadOnlyHistory = Boolean(input.isReadOnlyHistory);
  const seats = panel.configuration.seats;
  const seatById = new Map<string, PreparationSeat>(seats.map((s) => [s.seatId, s]));
  const progressBySeatId = new Map(panel.seatProgress.map((p) => [p.seatId, p.status]));

  const activeFollowups = isReadOnlyHistory
    ? []
    : (input.followups ?? []).filter(isActivePendingFollowup);
  const dispatchedFollowupSeats = new Set(
    activeFollowups
      .filter((f) => f.phase === 'dispatched' || f.phase === 'reserved')
      .map((f) => f.targetSeatId)
  );
  const queuedFollowupSeats = new Set(
    activeFollowups.filter((f) => f.phase === 'queued').map((f) => f.targetSeatId)
  );

  const seatViewItems: MeetingSeatViewItem[] = seats.map((seat) => {
    const agentLabel = resolveAgentLabel(availableAgents, seat.agent);
    const baseMapped = mapProposalSeatStatus(progressBySeatId.get(seat.seatId));
    let statusKind = baseMapped.kind;
    let statusText = baseMapped.text;
    if (dispatchedFollowupSeats.has(seat.seatId) && baseMapped.kind !== 'attention') {
      statusKind = 'waiting';
      statusText = '追问处理中';
    } else if (queuedFollowupSeats.has(seat.seatId) && baseMapped.kind === 'submitted') {
      statusKind = 'waiting';
      statusText = '追问排队中';
    }
    return {
      seatId: seat.seatId,
      agentId: seat.agent,
      agentLabel,
      displayName: seat.displayName || agentLabel,
      role: seat.role,
      statusKind,
      statusText
    };
  });

  const seatRowsHtml =
    seatViewItems.length === 0
      ? `<div class="empty-seats-box"><p>暂无席位记录。</p></div>`
      : input.composerOpen
        ? renderCompactMemberPills(seatViewItems)
        : `<div class="member-rows">${seatViewItems.map(renderMeetingSeatRow).join('')}</div>`;

  const constraintsHtml = panel.configuration.constraints
    ? `<details class="constraints-details" data-fold-id="meeting-constraints">
        <summary><span class="disclosure-summary-left">${renderIcon('chevron', 'disclosure-chevron')}<span>查看补充约束</span></span></summary>
        <pre class="constraints-pre">${escapeHtml(panel.configuration.constraints)}</pre>
      </details>`
    : '';

  const isDiscussionStage =
    panel.discussion !== undefined &&
    (panel.phase === 'discussion_running' ||
      panel.phase === 'consensus' ||
      panel.phase === 'disagreement' ||
      panel.phase === 'needs_attention' ||
      panel.phase === 'stopped');

  const frozenMaxRounds = panel.configuration.maxDiscussionRounds;
  const stageLabel =
    isDiscussionStage && panel.discussion
      ? formatDiscussionRoundLabel(panel.discussion.roundNumber, frozenMaxRounds)
      : '首轮提案';

  const statsParts: string[] = [
    `<span class="metric-chip">${escapeHtml(stageLabel)}</span>`,
    `<span class="metric-chip">已提交 ${panel.answeredCount}/${seats.length}</span>`
  ];
  if (
    !isDiscussionStage &&
    typeof frozenMaxRounds === 'number' &&
    Number.isSafeInteger(frozenMaxRounds) &&
    frozenMaxRounds >= 1
  ) {
    statsParts.push(`<span class="metric-chip">交叉上限 ${frozenMaxRounds} 轮</span>`);
  }
  if (panel.dispatchedCount > 0 || panel.phase === 'awaiting_dispatch') {
    statsParts.push(`<span class="metric-chip">已派发 ${panel.dispatchedCount}</span>`);
  }
  if (activeFollowups.length > 0) {
    statsParts.push(`<span class="metric-chip">${activeFollowups.length} 条追问待答</span>`);
  }
  if (isDiscussionStage && panel.discussion) {
    const roundBudgetLimit = getDiscussionRoundBudgetLimit(panel.discussion);
    statsParts.push(
      `<span class="metric-chip">本轮预算 ${panel.discussion.reservedCount}/${roundBudgetLimit}</span>`
    );
    if (panel.budget) {
      statsParts.push(
        `<span class="metric-chip">累计预算 ${panel.budget.reservedCount}/${panel.budget.callLimit}</span>`
      );
    }
  } else if (panel.budget) {
    statsParts.push(
      `<span class="metric-chip">预算 ${panel.budget.reservedCount}/${panel.budget.callLimit}</span>`
    );
  }

  const candidates = buildCandidateRevisions(input, seatById);
  const conclusionTabLabel =
    isReadOnlyHistory || panel.phase === 'consensus' || panel.phase === 'disagreement'
      ? '结论与依据'
      : '候选与结论';

  const hasUnloadedEvidence = panel.conclusion?.statementIds.some(
    (id) => !input.statements.some((stmt) => stmt.statementId === id)
  );
  const evidenceReadNotice = hasUnloadedEvidence
    ? `<div class="proposal-inline-error" role="status">
        <span>${escapeHtml(input.statementsError?.message ?? '部分表态依据尚未加载；这不表示成员缺票。')}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="${input.statementsNextCursor !== null ? 'load-more-statements' : 'reload-statements'}" ${input.statementsLoadingMore || input.statementsStatus === 'loading' ? 'disabled' : ''}>
          ${input.statementsLoadingMore ? '加载中…' : '加载更多表态依据'}
        </button>
      </div>`
    : '';
  const tabBodyHtml =
    activeTab === 'conclusion'
      ? `<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-conclusion">
          ${renderConclusionPanel(buildConclusionViewModel(input, seatById))}
          ${evidenceReadNotice}
          ${renderCandidatesSection(candidates)}
        </div>`
      : `<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-discussion">
          <section class="members-strip" aria-label="会议席位">
            <div class="members-strip-head">
              <span class="members-strip-title">${escapeHtml(stageLabel)} · 参会席位（${seats.length}）</span>
              <span class="members-strip-title">${
                input.composerOpen
                  ? '编辑追问时收拢'
                  : `已提交 ${panel.answeredCount}/${seats.length}`
              }</span>
            </div>
            ${seatRowsHtml}
          </section>
          ${
            panel.discussion
              ? renderActiveCandidateCompactStrip(candidates, panel.discussion.roundNumber)
              : ''
          }
          ${renderGroupedStatementsSection(input, seatById)}
        </div>`;

  const bindingNoticeHtml = isReadOnlyHistory ? '' : renderBindingNotice(panel.binding);
  const phaseNoticeHtml =
    activeTab === 'conclusion' ? '' : renderPhaseNotice(panel, isReadOnlyHistory);

  return `${bindingNoticeHtml}
  ${phaseNoticeHtml}
  <section class="meeting-head" aria-label="${isReadOnlyHistory ? '历史会议' : '当前会议'}">
    <h2 class="meeting-topic">${escapeHtml(panel.topic)}</h2>
    <div class="meeting-stats">
      <div class="meeting-stats-left">${statsParts.join('')}</div>
    </div>
    ${constraintsHtml}
  </section>

  ${renderMeetingTabs(activeTab, conclusionTabLabel)}
  ${tabBodyHtml}

  <p class="meeting-close-note">${escapeHtml(formatCapabilityFooterNote(panel, isReadOnlyHistory))}</p>`;
}
