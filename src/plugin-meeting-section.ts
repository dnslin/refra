// 正式 Refra 插件「会议主视图组装」纯模块：
// 整合横向轮次步骤条、左→右扇入充能总线、双向粘性色块矩阵、Orca 分组摘要列表与推入式单篇阅读层。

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
import { formatSeatRoleSummary } from './plugin-roles.ts';
import {
  mapDiscussionStance,
  mapProposalSeatStatus,
  renderCompactMemberPills,
  renderProposalStatementCard,
  renderRoundStepper,
  renderWaitingSeatDigestRow,
  type MeetingSeatViewItem,
  type MeetingViewTab,
  type ProposalStatementViewItem,
  type RoundStepItem,
  type RoundStepStatus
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
  renderFollowupAnswerContext,
  renderFollowupQueueCard,
  type FollowupQueueCardView,
  type FollowupQuoteRefView
} from './plugin-followup-view.ts';
import {
  mapProposalStatusToVisualState,
  mapStanceToVisualState,
  renderVisualStage,
  type VisualBusSeatNode,
  type VisualGraphMode,
  type VisualMatrixCell,
  type VisualMatrixColumn,
  type VisualMatrixRow,
  type VisualNodeStateKey,
  type VisualSeatInfo
} from './plugin-visual-graph.ts';
import {
  extractStatementDigest,
  renderStatementReaderView,
  type StatementReaderViewItem
} from './plugin-statement-reader.ts';

export type StatementSummaryItem = StatementsWindow['items'][number];

export type StanceFilterKind = 'all' | 'diverged' | 'endorse';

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
  // 新版图形与阅读交互态
  readonly visualMode?: VisualGraphMode;
  readonly chargeEpoch?: number;
  readonly selectedRoundKey?: string | null;
  readonly seatFilterId?: string | null;
  readonly stanceFilter?: StanceFilterKind;
  readonly candidateExpanded?: boolean;
  readonly readerStatementId?: string | null;
}

interface DiscussionRoundBucket {
  readonly key: string;
  readonly roundId: string;
  readonly roundNumber: number;
  readonly shortLabel: string;
  readonly fullLabel: string;
  readonly candidateRevision: number;
  readonly items: Extract<StatementSummaryItem, { kind: 'discussion' }>[];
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

export function roundKeyForDiscussion(roundNumber: number): string {
  return `round:${roundNumber}`;
}

export function resolveStatementRoundKey(
  panel: MeetingSummary,
  statements: readonly StatementSummaryItem[],
  stmt: ProposalStatement
): string {
  const targetRoundId =
    stmt.kind === 'discussion'
      ? stmt.roundId
      : stmt.kind === 'followup_answer' && stmt.candidate
        ? stmt.candidate.roundId
        : null;
  if (!targetRoundId) return 'proposals';
  const buckets = buildDiscussionBuckets(panel, statements);
  const found = buckets.find((b) => b.roundId === targetRoundId);
  return found ? found.key : 'proposals';
}

function isZeroDispatchClosed(
  panel: MeetingSummary & { readonly closedAt?: number | null },
  isReadOnlyHistory: boolean
): boolean {
  return (
    (isReadOnlyHistory || (panel.closedAt !== null && panel.closedAt !== undefined)) &&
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

function renderBindingNotice(binding: BindingState | undefined): string {
  if (!binding || binding === 'bound') return '';
  if (binding === 'expired') {
    return `<section class="orca-callout is-warn is-compact-banner" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>原主持会话已过期</span></div>
      <p>会议记录已保留，但原终端主持关联已失效；请在原终端重新确认。</p>
    </section>`;
  }
  return `<section class="orca-callout is-warn is-compact-banner" role="alert">
    <div class="callout-title">${renderIcon('alert')}<span>原主持状态待核验</span></div>
    <p>暂时无法确认原终端主持状态，请在原终端核对，勿重复发起。</p>
  </section>`;
}

function renderCompactPhaseNotice(
  panel: MeetingSummary & { readonly closedAt?: number | null },
  isReadOnlyHistory: boolean
): string {
  if (isReadOnlyHistory) {
    if (isZeroDispatchClosed(panel, true)) {
      return `<section class="waiting-strip is-compact-banner" role="status">
        <div class="waiting-strip-title">${renderIcon('lock')}<span>已结束 · 未进行讨论</span></div>
        <p>该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。</p>
      </section>`;
    }
    if (panel.phase === 'stopped') {
      return `<section class="waiting-strip is-compact-banner" role="status">
        <div class="waiting-strip-title">${renderIcon('lock')}<span>已结束 · 已停止</span></div>
        <p>该会议已停止并归档，已有发言保持只读保留，未形成共识。</p>
      </section>`;
    }
    return '';
  }

  if (panel.phase === 'needs_attention') {
    return `<section class="orca-callout is-warn is-compact-banner" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>部分席位需要处理</span></div>
      <p>存在派发失败或回报状态不明的席位，系统未自动重发；请在原主持终端核对。</p>
    </section>`;
  }
  if (panel.phase === 'proposals_complete') {
    return `<section class="waiting-strip is-complete is-compact-banner" role="status">
      <div class="waiting-strip-title">${renderIcon('check')}<span>首轮提案已收齐，待交叉讨论</span></div>
      <p>${formatProposalsCompleteNoticeBody(panel.budget)}</p>
    </section>`;
  }
  if (panel.phase === 'disagreement' || panel.conclusion?.outcome === 'disagreement') {
    const rev = panel.conclusion?.candidateRevision ?? panel.discussion?.candidate.revision;
    const reachedLimit = isAtDiscussionRoundLimit(
      panel.discussion?.roundNumber,
      panel.configuration.maxDiscussionRounds
    );
    if (reachedLimit && panel.discussion && panel.configuration.maxDiscussionRounds) {
      return `<section class="orca-callout is-warn is-compact-banner" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>本轮存在分歧 · 已达轮数上限</span></div>
        <p>${rev ? `针对第 ${rev} 版候选方案` : ''}已达本场冻结的交叉讨论轮数上限（${
          panel.discussion.roundNumber
        }/${panel.configuration.maxDiscussionRounds} 轮），不可继续追加轮次，请按当前分歧收口。</p>
      </section>`;
    }
    return `<section class="orca-callout is-warn is-compact-banner" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>本轮存在分歧 · 未达成共识</span></div>
      <p>${rev ? `针对第 ${rev} 版候选方案存在反对、弃权或未确认票；` : ''}已停在当前轮，未获准继续前不会自动开启下一轮。</p>
    </section>`;
  }
  if (panel.phase === 'stopped') {
    return `<section class="waiting-strip is-compact-banner" role="status">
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

function buildDiscussionBuckets(
  panel: MeetingSummary,
  statements: readonly StatementSummaryItem[]
): DiscussionRoundBucket[] {
  const discussions = statements.filter(
    (s): s is Extract<StatementSummaryItem, { kind: 'discussion' }> => s.kind === 'discussion'
  );
  const frozenMaxRounds = panel.configuration.maxDiscussionRounds;
  const buckets: DiscussionRoundBucket[] = [];
  const indexByRoundId = new Map<string, number>();

  for (const stmt of discussions) {
    let idx = indexByRoundId.get(stmt.roundId);
    if (idx === undefined) {
      idx = buckets.length;
      indexByRoundId.set(stmt.roundId, idx);
      const roundNo =
        panel.discussion && panel.discussion.roundId === stmt.roundId
          ? panel.discussion.roundNumber
          : idx + 1;
      buckets.push({
        key: roundKeyForDiscussion(roundNo),
        roundId: stmt.roundId,
        roundNumber: roundNo,
        shortLabel: `R${roundNo}`,
        fullLabel: formatDiscussionRoundGroupTitle(roundNo, stmt.candidateRevision, frozenMaxRounds),
        candidateRevision: stmt.candidateRevision,
        items: []
      });
    }
    buckets[idx]!.items.push(stmt);
  }

  // 若服务端已进入交叉讨论第 N 轮但本轮尚无发言入库，仍显式保留该轮步骤
  if (panel.discussion && !indexByRoundId.has(panel.discussion.roundId)) {
    const d = panel.discussion;
    buckets.push({
      key: roundKeyForDiscussion(d.roundNumber),
      roundId: d.roundId,
      roundNumber: d.roundNumber,
      shortLabel: `R${d.roundNumber}`,
      fullLabel: formatDiscussionRoundGroupTitle(
        d.roundNumber,
        d.candidate.revision,
        frozenMaxRounds
      ),
      candidateRevision: d.candidate.revision,
      items: []
    });
  }

  return buckets;
}

export function resolveEffectiveRoundKey(
  panel: MeetingSummary,
  statements: readonly StatementSummaryItem[],
  activeTab: MeetingViewTab,
  selectedRoundKey: string | null | undefined
): string {
  if (activeTab === 'conclusion') {
    return 'conclusion';
  }
  const buckets = buildDiscussionBuckets(panel, statements);
  if (selectedRoundKey) {
    if (selectedRoundKey === 'proposals') return 'proposals';
    if (buckets.some((b) => b.key === selectedRoundKey)) return selectedRoundKey;
  }
  if (buckets.length > 0) {
    return buckets[buckets.length - 1]!.key;
  }
  return 'proposals';
}

export function getReadableStatementIdsForRound(
  panel: MeetingSummary,
  statements: readonly StatementSummaryItem[],
  roundKey: string
): string[] {
  if (roundKey === 'proposals') {
    return statements.filter((s) => s.kind === 'proposal').map((s) => s.statementId);
  }
  if (roundKey.startsWith('round:')) {
    const buckets = buildDiscussionBuckets(panel, statements);
    const bucket = buckets.find((b) => b.key === roundKey);
    return bucket ? bucket.items.map((s) => s.statementId) : [];
  }
  return statements.map((s) => s.statementId);
}

function buildRoundStepperItems(
  panel: MeetingSummary,
  buckets: readonly DiscussionRoundBucket[],
  effectiveKey: string,
  isReadOnlyHistory: boolean
): RoundStepItem[] {
  const steps: RoundStepItem[] = [];
  const proposalsStatus: RoundStepStatus =
    buckets.length > 0 || panel.phase === 'proposals_complete' || panel.phase === 'consensus'
      ? 'done'
      : panel.phase === 'proposals_running'
        ? 'working'
        : panel.phase === 'needs_attention'
          ? 'warn'
          : 'pending';

  steps.push({
    key: 'proposals',
    shortLabel: '首轮',
    fullLabel: '首轮独立提案',
    status: proposalsStatus,
    active: effectiveKey === 'proposals'
  });

  for (const bucket of buckets) {
    const isLatest = panel.discussion?.roundId === bucket.roundId;
    let status: RoundStepStatus = 'done';
    if (isLatest) {
      if (panel.phase === 'discussion_running') status = 'working';
      else if (panel.phase === 'consensus' && panel.conclusion?.outcome === 'consensus') status = 'done';
      else if (panel.phase === 'disagreement' || panel.phase === 'needs_attention') status = 'warn';
      else status = 'pending';
    } else if (bucket.items.some((s) => s.stance !== 'endorse')) {
      status = 'warn';
    }
    steps.push({
      key: bucket.key,
      shortLabel: bucket.shortLabel,
      fullLabel: bucket.fullLabel,
      status,
      active: effectiveKey === bucket.key
    });
  }

  const conclusionLabel =
    isReadOnlyHistory || panel.phase === 'consensus' || panel.phase === 'disagreement'
      ? '结论'
      : '候选与结论';
  const conclusionStatus: RoundStepStatus =
    panel.phase === 'consensus' && panel.conclusion?.outcome === 'consensus'
      ? 'done'
      : panel.phase === 'disagreement' || panel.phase === 'needs_attention'
        ? 'warn'
        : 'pending';

  steps.push({
    key: 'conclusion',
    shortLabel: conclusionLabel,
    fullLabel: conclusionLabel,
    status: conclusionStatus,
    active: effectiveKey === 'conclusion'
  });

  return steps;
}

function buildVisualStageSection(
  input: MeetingSectionRenderInput,
  buckets: readonly DiscussionRoundBucket[],
  effectiveKey: string,
  isReadOnlyHistory: boolean
): string {
  const { panel, statements, availableAgents, statementTexts } = input;
  const seats = panel.configuration.seats;
  if (seats.length === 0 || isZeroDispatchClosed(panel, isReadOnlyHistory)) {
    return '';
  }

  const progressBySeatId = new Map(panel.seatProgress.map((p) => [p.seatId, p.status]));
  const proposalsBySeatId = new Map(
    statements
      .filter((s) => s.kind === 'proposal')
      .map((s) => [s.seatId, s])
  );

  const visualSeats: VisualSeatInfo[] = seats.map((seat) => {
    const agentLabel = resolveAgentLabel(availableAgents, seat.agent);
    const roleSummary = formatSeatRoleSummary(seat.role);
    return {
      seatId: seat.seatId,
      agentId: seat.agent,
      agentLabel,
      displayName: seat.displayName || agentLabel,
      roleLabel: roleSummary.badgeLabel
    };
  });

  // 决定总线展示哪一轮（若当前在“结论”页，则聚焦最新一轮）
  const busRoundKey =
    effectiveKey === 'conclusion'
      ? buckets.length > 0
        ? buckets[buckets.length - 1]!.key
        : 'proposals'
      : effectiveKey;
  const activeBucket = buckets.find((b) => b.key === busRoundKey);
  const isCurrentActiveDiscussionRound = Boolean(
    activeBucket && panel.discussion && panel.discussion.roundId === activeBucket.roundId
  );
  const isProposalsCurrentStage = !panel.discussion;

  const busSeats: VisualBusSeatNode[] = visualSeats.map((seatInfo) => {
    if (!activeBucket) {
      const propStmt = proposalsBySeatId.get(seatInfo.seatId);
      if (propStmt) {
        return {
          seat: seatInfo,
          stateKey: 'submitted',
          stateLabel: '已提交',
          statementId: propStmt.statementId
        };
      }
      if (isProposalsCurrentStage) {
        const mapped = mapProposalStatusToVisualState(progressBySeatId.get(seatInfo.seatId));
        if (mapped.key === 'submitted' && input.statementsNextCursor !== null) {
          return { seat: seatInfo, stateKey: 'submitted', stateLabel: '已提交' };
        }
        return { seat: seatInfo, stateKey: mapped.key, stateLabel: mapped.label };
      }
      return {
        seat: seatInfo,
        stateKey: input.statementsNextCursor !== null ? 'pending' : 'empty',
        stateLabel: input.statementsNextCursor !== null ? '待加载' : '无记录'
      };
    }

    const voteStmt = activeBucket.items.find((s) => s.seatId === seatInfo.seatId);
    if (voteStmt) {
      const mapped = mapStanceToVisualState(voteStmt.stance);
      return {
        seat: seatInfo,
        stateKey: mapped.key,
        stateLabel: mapped.label,
        statementId: voteStmt.statementId
      };
    }
    if (isCurrentActiveDiscussionRound) {
      const progress = progressBySeatId.get(seatInfo.seatId);
      if (progress === 'answered') {
        return {
          seat: seatInfo,
          stateKey: 'pending',
          stateLabel: '待加载'
        };
      }
      const mapped = mapProposalStatusToVisualState(progress);
      return { seat: seatInfo, stateKey: mapped.key, stateLabel: mapped.label };
    }
    return {
      seat: seatInfo,
      stateKey: 'pending',
      stateLabel: input.statementsNextCursor !== null ? '待加载' : '未表态'
    };
  });

  // 严格按服务端权威状态计算核心摘要，绝不前端数票推断共识
  let coreRatioText: string;
  let coreSubLabel: string;
  if (!activeBucket) {
    const submittedCount = isProposalsCurrentStage
      ? panel.answeredCount
      : busSeats.filter((s) => s.stateKey === 'submitted').length;
    coreRatioText = `${submittedCount}/${seats.length}`;
    if (panel.phase === 'needs_attention' && isProposalsCurrentStage) {
      coreSubLabel = '部分待处理';
    } else if (panel.phase === 'proposals_running' && isProposalsCurrentStage) {
      coreSubLabel = '盲提进行中';
    } else if (panel.phase === 'awaiting_dispatch' && isProposalsCurrentStage) {
      coreSubLabel = '等待派发';
    } else if (submittedCount === seats.length) {
      coreSubLabel = '首轮已收齐';
    } else {
      coreSubLabel = '首轮提案';
    }
  } else {
    const endorseCount = busSeats.filter((s) => s.stateKey === 'endorse').length;
    const objectCount = busSeats.filter((s) => s.stateKey === 'object').length;
    coreRatioText = `${endorseCount}/${seats.length}`;
    if (
      isCurrentActiveDiscussionRound &&
      panel.phase === 'consensus' &&
      panel.conclusion?.outcome === 'consensus'
    ) {
      coreSubLabel = '全员共识';
    } else if (isCurrentActiveDiscussionRound && panel.phase === 'discussion_running') {
      coreSubLabel = '表态进行中';
    } else if (isCurrentActiveDiscussionRound && panel.phase === 'needs_attention') {
      coreSubLabel = '部分待处理';
    } else if (objectCount > 0) {
      coreSubLabel = `${objectCount} 票反对`;
    } else if (endorseCount === seats.length && isCurrentActiveDiscussionRound) {
      coreSubLabel = '待服务收口';
    } else {
      coreSubLabel = '存在分歧';
    }
  }

  // 构建跨轮色块矩阵（首轮 + 所有交叉讨论轮）
  const roundColumnsMeta: {
    readonly key: string;
    readonly shortLabel: string;
    readonly bucket?: DiscussionRoundBucket;
  }[] = [
    { key: 'proposals', shortLabel: '首轮' },
    ...buckets.map((b) => ({ key: b.key, shortLabel: b.shortLabel, bucket: b }))
  ];

  const colCounts = roundColumnsMeta.map(() => ({
    endorse: 0,
    object: 0,
    abstain: 0,
    submitted: 0,
    waiting: 0,
    attention: 0,
    pending: 0,
    empty: 0
  }));

  const matrixRows: VisualMatrixRow[] = visualSeats.map((seatInfo) => {
    let prevDiscussionState: VisualNodeStateKey | null = null;
    const cells: VisualMatrixCell[] = roundColumnsMeta.map((colMeta, colIdx) => {
      if (!colMeta.bucket) {
        const stmt = proposalsBySeatId.get(seatInfo.seatId);
        let stateKey: VisualNodeStateKey;
        let stateLabel: string;
        let statementId: string | undefined;
        let inspectText: string;
        if (stmt) {
          stateKey = 'submitted';
          stateLabel = '已提交';
          statementId = stmt.statementId;
          const loaded = statementTexts[stmt.statementId];
          const digest = extractStatementDigest(loaded?.text || stmt.preview);
          inspectText = `${seatInfo.displayName} · 首轮已提交：${digest.headline}`;
        } else if (isProposalsCurrentStage) {
          const mapped = mapProposalStatusToVisualState(progressBySeatId.get(seatInfo.seatId));
          stateKey = mapped.key;
          stateLabel = mapped.label;
          inspectText = `${seatInfo.displayName} · 首轮 ${mapped.label}`;
        } else {
          stateKey = 'pending';
          stateLabel = input.statementsNextCursor !== null ? '待加载' : '无记录';
          inspectText = `${seatInfo.displayName} · 首轮 ${stateLabel}`;
        }
        colCounts[colIdx]![stateKey] += 1;
        return {
          roundKey: colMeta.key,
          roundLabel: colMeta.shortLabel,
          stateKey,
          stateLabel,
          statementId,
          inspectText
        };
      }

      const voteStmt = colMeta.bucket.items.find((s) => s.seatId === seatInfo.seatId);
      const isActiveBucket = Boolean(
        panel.discussion && panel.discussion.roundId === colMeta.bucket.roundId
      );
      let stateKey: VisualNodeStateKey;
      let stateLabel: string;
      let statementId: string | undefined;
      let inspectText: string;

      if (voteStmt) {
        const mapped = mapStanceToVisualState(voteStmt.stance);
        stateKey = mapped.key;
        stateLabel = mapped.label;
        statementId = voteStmt.statementId;
        const loaded = statementTexts[voteStmt.statementId];
        const digest = extractStatementDigest(loaded?.text || voteStmt.preview);
        inspectText = `${seatInfo.displayName} · ${colMeta.shortLabel} ${mapped.label}：${digest.headline}`;
      } else if (isActiveBucket) {
        const progress = progressBySeatId.get(seatInfo.seatId);
        if (progress === 'answered') {
          stateKey = 'pending';
          stateLabel = '待加载';
        } else {
          const mapped = mapProposalStatusToVisualState(progress);
          stateKey = mapped.key;
          stateLabel = mapped.label;
        }
        inspectText = `${seatInfo.displayName} · ${colMeta.shortLabel} ${stateLabel}`;
      } else {
        stateKey = 'pending';
        stateLabel = input.statementsNextCursor !== null ? '待加载' : '未表态';
        inspectText = `${seatInfo.displayName} · ${colMeta.shortLabel} ${stateLabel}`;
      }

      const flipped =
        prevDiscussionState !== null &&
        prevDiscussionState !== stateKey &&
        (stateKey === 'endorse' || stateKey === 'object');
      if (stateKey === 'endorse' || stateKey === 'object' || stateKey === 'abstain') {
        prevDiscussionState = stateKey;
      }

      colCounts[colIdx]![stateKey] += 1;
      return {
        roundKey: colMeta.key,
        roundLabel: colMeta.shortLabel,
        stateKey,
        stateLabel,
        statementId,
        inspectText,
        flipped
      };
    });

    return { seat: seatInfo, cells };
  });

  const matrixColumns: VisualMatrixColumn[] = roundColumnsMeta.map((colMeta, colIdx) => ({
    roundKey: colMeta.key,
    shortLabel: colMeta.shortLabel,
    isActive: colMeta.key === busRoundKey,
    counts: colCounts[colIdx]!
  }));

  const defaultInspectHtml =
    panel.phase === 'consensus' && panel.conclusion?.outcome === 'consensus'
      ? `<strong>${seats.length}/${seats.length} 全员共识</strong> · 点击色块直达对应轮次全文`
      : panel.phase === 'disagreement'
        ? '<strong>存在分歧</strong> · 悬停色块预览观点，点击进入全文'
        : panel.phase === 'proposals_running' || panel.phase === 'discussion_running'
          ? '<strong>讨论进行中</strong> · 悬停色块预览已提交观点'
          : '点击任意色块直接进入该轮全文阅读';

  return renderVisualStage({
    mode: input.visualMode ?? 'bus',
    bus: {
      roundKey: busRoundKey,
      roundLabel: activeBucket ? activeBucket.shortLabel : '首轮',
      coreRatioText,
      coreSubLabel,
      seats: busSeats,
      selectedSeatId: input.seatFilterId ?? null,
      chargeEpoch: input.chargeEpoch ?? 0
    },
    matrix: {
      columns: matrixColumns,
      rows: matrixRows,
      selectedSeatId: input.seatFilterId ?? null,
      defaultInspectHtml,
      hasUnloadedStatements: input.statementsNextCursor !== null
    }
  });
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
    statements.filter((s) => s.kind === 'proposal').map((s) => [s.statementId, s])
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
          stanceLabel: panel.seatProgress.some(
            (progress) => progress.seatId === seat.seatId && progress.status === 'answered'
          )
            ? '表态尚未加载'
            : '未表态'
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
      roundStopNote: isHistory ? undefined : formatProposalsCompleteStopNote(panel.budget)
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
      <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(
        statementId
      )}">重试</button>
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
    <div class="digest-list">${renderProposalStatementCard(item)}</div>
  </section>`;
}

function renderFollowupsQueueSection(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>,
  stmtById: ReadonlyMap<string, StatementSummaryItem>
): string {
  const followups = input.followups ?? [];
  const queueItems = followups.filter(
    (item) => item.phase !== 'answered' && item.phase !== 'cancelled'
  );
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

function renderActiveCandidateFocusBar(
  candidates: readonly CandidateRevisionView[],
  roundNumber: number,
  expanded: boolean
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

  return `<section class="candidate-focus ${expanded ? 'is-expanded' : ''}" aria-label="本轮候选方案">
    <div class="candidate-focus-head">
      <div class="candidate-title-group">
        <strong>第 ${roundNumber} 轮候选</strong>
        <span class="candidate-rev-badge">第 ${current.revisionNumber} 版</span>
      </div>
      <div class="candidate-focus-actions">
        <button type="button" class="text-link-btn" data-action="toggle-candidate-expanded" aria-expanded="${String(
          expanded
        )}">${expanded ? '收起' : '展开全文'}</button>
        <button type="button" class="text-link-btn" data-action="select-round-step" data-round-key="conclusion">看结论</button>
      </div>
    </div>
    <p class="candidate-focus-text">${escapeHtml(current.summary)}</p>
    ${sourcesHtml}
  </section>`;
}

function renderFocusedStatementsSection(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>,
  buckets: readonly DiscussionRoundBucket[],
  effectiveKey: string,
  seatViewItems: readonly MeetingSeatViewItem[]
): string {
  const {
    panel,
    statementsStatus,
    statements,
    statementsError,
    statementsNextCursor,
    statementsLoadingMore
  } = input;
  const stmtById = new Map<string, StatementSummaryItem>(
    statements.map((s) => [s.statementId, s])
  );
  const capabilityNoticeHtml = renderMeetingFollowupCapabilityNotice(input);
  const locatedHtml = renderLocatedExternalStatementSection(input, seatById);
  const queueHtml = renderFollowupsQueueSection(input, seatById, stmtById);

  if (statementsStatus === 'loading' && statements.length === 0) {
    return `<section class="proposals-section" aria-label="讨论记录">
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

  const activeBucket = buckets.find((b) => b.key === effectiveKey);
  const isProposalsView = !activeBucket;
  const baseRoundItems: StatementSummaryItem[] = isProposalsView
    ? statements.filter((s) => s.kind === 'proposal')
    : activeBucket.items;
  const followupAnswers = statements.filter(
    (s): s is Extract<StatementSummaryItem, { kind: 'followup_answer' }> =>
      s.kind === 'followup_answer'
  );

  // 空状态处理（无任何发言且不在进行中）
  if (statements.length === 0 && baseRoundItems.length === 0) {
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
      ${capabilityNoticeHtml}
      ${locatedHtml}
      ${queueHtml}
      <div class="empty-timeline-card" role="status">
        <div class="empty-timeline-title">${renderIcon('refra')}<span>${escapeHtml(emptyTitle)}</span></div>
        <p>${escapeHtml(emptyDesc)}</p>
      </div>
    </section>`;
  }

  const stanceFilter = input.stanceFilter ?? 'all';
  const seatFilterId = input.seatFilterId ?? null;

  let filteredItems = baseRoundItems;
  if (seatFilterId) {
    filteredItems = filteredItems.filter((s) => s.seatId === seatFilterId);
  } else if (!isProposalsView && stanceFilter !== 'all') {
    filteredItems = filteredItems.filter((s) => {
      if (s.kind !== 'discussion') return true;
      return stanceFilter === 'diverged' ? s.stance !== 'endorse' : s.stance === 'endorse';
    });
  }

  // 若当前处于正在进行的轮次且部分席位尚未提交，补充轻量“等待中”占位行
  const isLiveProposals = isProposalsView && !panel.discussion && !input.isReadOnlyHistory;
  const isLiveDiscussion = Boolean(
    activeBucket &&
      panel.discussion &&
      panel.discussion.roundId === activeBucket.roundId &&
      !input.isReadOnlyHistory
  );
  const answeredSeatIds = new Set(baseRoundItems.map((s) => s.seatId));
  const pendingRowsHtml =
    (isLiveProposals || isLiveDiscussion) && stanceFilter === 'all'
      ? seatViewItems
          .filter(
            (seat) =>
              !answeredSeatIds.has(seat.seatId) &&
              (!seatFilterId || seatFilterId === seat.seatId) &&
              seat.statusKind !== 'submitted'
          )
          .map(renderWaitingSeatDigestRow)
          .join('')
      : '';

  const sectionHeading = isProposalsView ? '首轮独立提案' : activeBucket.fullLabel;
  const filterPillsHtml =
    !isProposalsView && !seatFilterId && baseRoundItems.length > 0
      ? `<div class="stance-filter-bar" role="group" aria-label="按立场筛选">
          <button type="button" class="chip-filter" data-action="set-stance-filter" data-stance-filter="all" aria-pressed="${String(
            stanceFilter === 'all'
          )}">全部</button>
          <button type="button" class="chip-filter" data-action="set-stance-filter" data-stance-filter="diverged" aria-pressed="${String(
            stanceFilter === 'diverged'
          )}">仅分歧</button>
          <button type="button" class="chip-filter" data-action="set-stance-filter" data-stance-filter="endorse" aria-pressed="${String(
            stanceFilter === 'endorse'
          )}">仅认可</button>
        </div>`
      : '';

  const rowsHtml =
    filteredItems
      .map((stmt) => renderProposalStatementCard(buildStatementViewItem(stmt, seatById, stmtById, input)))
      .join('') + pendingRowsHtml;

  const waitingRoundNoticeHtml =
    activeBucket && baseRoundItems.length === 0 && !seatFilterId && rowsHtml.length > 0
      ? `<p class="waiting-round-hint" role="status">本轮交叉讨论尚未收到成员表态（${panel.answeredCount}/${panel.configuration.seats.length}）。</p>`
      : '';

  const listBodyHtml =
    rowsHtml.length > 0
      ? `${waitingRoundNoticeHtml}<div class="digest-list">${rowsHtml}</div>`
      : `<div class="empty-timeline-card" role="status">
          <p>${
            activeBucket && baseRoundItems.length === 0
              ? `本轮交叉讨论尚未收到成员表态（${panel.answeredCount}/${panel.configuration.seats.length}）。`
              : '当前筛选条件下无发言记录。'
          }</p>
        </div>`;

  const followupAnswersHtml =
    followupAnswers.length > 0
      ? `<div class="timeline-round-group" data-round-group="followup-answers">
          <div class="section-divider">定向追问回答（${followupAnswers.length}）</div>
          <div class="digest-list">${followupAnswers
            .map((stmt) =>
              renderProposalStatementCard(buildStatementViewItem(stmt, seatById, stmtById, input))
            )
            .join('')}</div>
        </div>`
      : '';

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
    <div class="timeline-round-group" data-round-group="${escapeHtml(effectiveKey)}">
      <div class="list-header">
        <span>${escapeHtml(sectionHeading)}（${filteredItems.length}）</span>
        ${filterPillsHtml}
      </div>
      ${listBodyHtml}
    </div>
    ${followupAnswersHtml}
    ${queueHtml}
    ${paginationErrorHtml}
    ${loadMoreHtml}
  </section>`;
}

function buildStatementReaderHtml(
  input: MeetingSectionRenderInput,
  seatById: ReadonlyMap<string, PreparationSeat>,
  buckets: readonly DiscussionRoundBucket[]
): string | null {
  const readerId = input.readerStatementId;
  if (!readerId) return null;

  const stmtById = new Map<string, StatementSummaryItem>(
    input.statements.map((s) => [s.statementId, s])
  );
  const listed = stmtById.get(readerId);
  const cached = input.statementTexts[readerId];
  const resolvedStmt: StatementSummaryItem | null = listed
    ? listed
    : cached?.statement
      ? { ...cached.statement, preview: cached.text }
      : null;

  if (!resolvedStmt) {
    if (cached?.loading) {
      return `<section class="statement-reader" aria-label="正在读取发言" tabindex="-1">
        <div class="reader-topbar">
          <button type="button" class="reader-back-btn" data-action="close-reader">
            ${renderIcon('chevron-left')}<span>返回列表</span>
          </button>
        </div>
        <div class="reader-body"><p class="proposal-loading" role="status">正在读取完整发言…</p></div>
      </section>`;
    }
    if (cached?.error) {
      return `<section class="statement-reader" aria-label="读取发言失败" tabindex="-1">
        <div class="reader-topbar">
          <button type="button" class="reader-back-btn" data-action="close-reader">
            ${renderIcon('chevron-left')}<span>返回列表</span>
          </button>
        </div>
        <div class="reader-body">
          <div class="proposal-inline-error" role="alert">
            <span>${escapeHtml(cached.error.message)}</span>
            <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(
              readerId
            )}">重试</button>
          </div>
        </div>
      </section>`;
    }
    return null;
  }

  const item = buildStatementViewItem(resolvedStmt, seatById, stmtById, input);
  const roundKey = resolveStatementRoundKey(input.panel, input.statements, resolvedStmt);
  const matchingBucket = buckets.find((b) => b.key === roundKey);
  const roundLabel =
    resolvedStmt.kind === 'followup_answer'
      ? '定向回答'
      : matchingBucket
        ? matchingBucket.fullLabel
        : '首轮独立提案';

  const siblingIds =
    resolvedStmt.kind === 'followup_answer'
      ? input.statements.filter((s) => s.kind === 'followup_answer').map((s) => s.statementId)
      : getReadableStatementIdsForRound(input.panel, input.statements, roundKey);
  const pagerIndex = Math.max(0, siblingIds.indexOf(readerId));
  const pagerTotal = siblingIds.includes(readerId) ? siblingIds.length : 1;

  const readerModel: StatementReaderViewItem = {
    statementId: item.statementId,
    seatId: item.seatId,
    agentId: item.agentId,
    agentLabel: item.agentLabel,
    authorName: item.authorName,
    role: item.role,
    kind: item.kind,
    stance: item.stance,
    candidateRevision: item.candidateRevision,
    roundLabel,
    preview: item.preview,
    loadedText: item.loadedText,
    suggestion: item.suggestion,
    nextOffset: item.nextOffset,
    loadingFullText: item.loadingFullText,
    textLoadError: item.textLoadError,
    followupContextHtml: item.followupContextHtml,
    canAskFollowup: Boolean(item.canAskFollowup),
    targetedForFollowup: Boolean(item.targetedForFollowup),
    highlighted: Boolean(item.highlighted),
    followupDisabledNote: item.followupDisabledNote ?? null,
    pagerIndex,
    pagerTotal,
    prevStatementId: pagerIndex > 0 ? siblingIds[pagerIndex - 1] ?? null : null,
    nextStatementId:
      pagerIndex >= 0 && pagerIndex < siblingIds.length - 1
        ? siblingIds[pagerIndex + 1] ?? null
        : null
  };

  return renderStatementReaderView(readerModel);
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

  const buckets = buildDiscussionBuckets(panel, input.statements);
  const bindingNoticeHtml = isReadOnlyHistory ? '' : renderBindingNotice(panel.binding);

  // 若在讨论视图中点开某条发言，直接切入推入式单篇沉浸阅读层
  const readerHtml =
    activeTab === 'discussion' ? buildStatementReaderHtml(input, seatById, buckets) : null;
  if (readerHtml) {
    return `${bindingNoticeHtml}${readerHtml}`;
  }

  const effectiveKey = resolveEffectiveRoundKey(
    panel,
    input.statements,
    activeTab,
    input.selectedRoundKey
  );
  const stepperItems = buildRoundStepperItems(panel, buckets, effectiveKey, isReadOnlyHistory);
  const visualStageHtml = input.composerOpen
    ? `<section class="member-compact-wrap" aria-label="成员状态">${renderCompactMemberPills(
        seatViewItems
      )}</section>`
    : buildVisualStageSection(input, buckets, effectiveKey, isReadOnlyHistory);
  const candidates = buildCandidateRevisions(input, seatById);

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

  const metaParts: string[] = [stageLabel, `已提交 ${panel.answeredCount}/${seats.length}`];
  if (
    !isDiscussionStage &&
    typeof frozenMaxRounds === 'number' &&
    Number.isSafeInteger(frozenMaxRounds) &&
    frozenMaxRounds >= 1
  ) {
    metaParts.push(`上限 ${frozenMaxRounds} 轮`);
  }
  if (panel.dispatchedCount > 0 || panel.phase === 'awaiting_dispatch') {
    metaParts.push(`已派发 ${panel.dispatchedCount}`);
  }
  if (activeFollowups.length > 0) {
    metaParts.push(`${activeFollowups.length} 条追问待答`);
  }
  if (isDiscussionStage && panel.discussion) {
    const roundBudgetLimit = getDiscussionRoundBudgetLimit(panel.discussion);
    metaParts.push(`本轮预算 ${panel.discussion.reservedCount}/${roundBudgetLimit}`);
    if (panel.budget) {
      metaParts.push(`累计预算 ${panel.budget.reservedCount}/${panel.budget.callLimit}`);
    }
  } else if (panel.budget) {
    metaParts.push(`预算 ${panel.budget.reservedCount}/${panel.budget.callLimit}`);
  }

  const hasUnloadedEvidence = panel.conclusion?.statementIds.some(
    (id) => !input.statements.some((stmt) => stmt.statementId === id)
  );
  const evidenceReadNotice = hasUnloadedEvidence
    ? `<div class="proposal-inline-error" role="status">
        <span>${escapeHtml(
          input.statementsError?.message ?? '部分表态依据尚未加载；这不表示成员缺票。'
        )}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="${
          input.statementsNextCursor !== null ? 'load-more-statements' : 'reload-statements'
        }" ${input.statementsLoadingMore || input.statementsStatus === 'loading' ? 'disabled' : ''}>
          ${input.statementsLoadingMore ? '加载中…' : '加载更多表态依据'}
        </button>
      </div>`
    : '';

  const showCandidateFocus = Boolean(
    effectiveKey !== 'conclusion' &&
      effectiveKey !== 'proposals' &&
      panel.discussion &&
      roundKeyForDiscussion(panel.discussion.roundNumber) === effectiveKey
  );

  const tabBodyHtml =
    effectiveKey === 'conclusion'
      ? `<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-conclusion">
          ${renderConclusionPanel(buildConclusionViewModel(input, seatById))}
          ${evidenceReadNotice}
          ${renderCandidatesSection(candidates)}
        </div>`
      : `<div id="meeting-tabpanel" role="tabpanel" aria-labelledby="tab-discussion">
          ${
            showCandidateFocus && panel.discussion
              ? `<div class="candidate-focus-wrap">${renderActiveCandidateFocusBar(
                  candidates,
                  panel.discussion.roundNumber,
                  Boolean(input.candidateExpanded)
                )}</div>`
              : ''
          }
          ${renderFocusedStatementsSection(input, seatById, buckets, effectiveKey, seatViewItems)}
        </div>`;

  const phaseNoticeHtml =
    effectiveKey === 'conclusion' ? '' : renderCompactPhaseNotice(panel, isReadOnlyHistory);

  return `${bindingNoticeHtml}
  <section class="meeting-head meeting-head-compact" aria-label="${
    isReadOnlyHistory ? '历史会议' : '当前会议'
  }">
    <h2 class="meeting-topic" title="${escapeHtml(panel.topic)}">${escapeHtml(panel.topic)}</h2>
    <div class="meeting-meta-line">${escapeHtml(metaParts.join(' · '))}</div>
    ${constraintsHtml}
    ${renderRoundStepper(stepperItems)}
  </section>
  ${phaseNoticeHtml}
  ${visualStageHtml}
  ${tabBodyHtml}
  <p class="meeting-close-note">${escapeHtml(
    formatCapabilityFooterNote(panel, isReadOnlyHistory)
  )}</p>`;
}
