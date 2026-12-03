// 正式 Orca 插件面板的状态归约、Worker 读写控制器与顶层装配。
// 严格只消费 src/shared/plugin-contract.ts，不硬编码 Agent 目录，不导入 demo 数据。

import {
  contractVersion,
  defaultMaxDiscussionRounds,
  maxFollowupQuestion,
  type AgentKind,
  type AvailableAgent,
  type DecisionPackageResult,
  type FieldError,
  type FollowupCapability,
  type FollowupItem,
  type MeetingHistory,
  type MeetingHistoryCursor,
  type MeetingHistoryListItem,
  type PanelProject,
  type PanelSnapshot,
  type PluginFailureCode,
  type PreparationConfiguration,
  type PreparationSeat,
  type ProjectIdentity,
  type SaveConfigurationInput
} from './shared/plugin-contract.ts';
import {
  createRefraClient,
  type ClientError,
  type ClientErrorCode,
  type OrcaDisposable,
  type OrcaFrameHostBridge,
  type PanelChangedPayload,
  type RefraPluginClient
} from './orca-bridge.ts';
import {
  DEFAULT_ROLE_PRESET,
  ROLE_PRESETS,
  detectRolePreset,
  formatSeatRoleSummary,
  generateDefaultSeatName,
  generateStableSeatId,
  getRolePresetById,
  resolveAgentIconId,
  type RolePresetSelection
} from './plugin-roles.ts';
import {
  mapMeetingPhaseHeader,
  type MeetingViewTab
} from './plugin-meeting-view.ts';
import {
  getReadableStatementIdsForRound,
  renderMeetingMainSection,
  resolveStatementRoundKey,
  type LoadedFollowupDetail,
  type LoadedStatementText,
  type StanceFilterKind,
  type StatementSummaryItem
} from './plugin-meeting-section.ts';
import type { VisualGraphMode } from './plugin-visual-graph.ts';
import {
  createFollowupDraft,
  describeFollowupReason,
  hasNonEmptyFollowupDraft,
  isActivePendingFollowup,
  isFollowupDraftScopeMatching,
  renderFollowupComposer,
  selectDefaultFollowupTargetSeat,
  type FollowupDraftState,
  type FollowupQuoteRefView,
  type FollowupSeatOptionView
} from './plugin-followup-view.ts';
import {
  mapClosedMeetingHeader,
  renderHistoryActiveMeetingNotice,
  renderHistoryDetailError,
  renderHistoryDetailLoading,
  renderHistoryListPanel,
  renderHistoryTopBar,
  renderRecentHistoryShortcutStrip
} from './plugin-history-view.ts';
import {
  mapDecisionPackageHeader,
  renderDecisionPackageView,
  type DecisionPackageLoadStatus,
  type DecisionPackageViewMode
} from './plugin-decision-package-view.ts';
import {
  getDiscussionRoundBudgetLimit,
  parseDiscussionRoundLimitInput,
  renderDiscussionSettingsFold
} from './plugin-round-limit.ts';
import {
  createInitialIntegrationState,
  createIntegrationCoordinator,
  describeIntegrationHeader,
  renderIntegrationOnboardingView,
  renderIntegrationSettingsSection,
  renderRemovalReceipt,
  type IntegrationPanelState
} from './plugin-integration.ts';

export type {
  DecisionPackageLoadStatus,
  DecisionPackageViewMode,
  IntegrationPanelState,
  LoadedStatementText,
  StatementSummaryItem
};

export type HostConnectionStatus = 'no_host' | 'loading' | 'integration' | 'ready' | 'error';

export type SaveLifecycleStatus = 'idle' | 'saving' | 'saved' | 'error';

export type AgentCatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

export type StatementsLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type PanelViewMode = 'current' | 'history';

export type SeatEditableField = 'displayName' | 'agent' | 'role';

export interface RemoteConfigNotice {
  readonly revision: number;
  readonly projectChanged: boolean;
}

export interface PluginPanelState {
  hostStatus: HostConnectionStatus;
  isRefreshing: boolean;
  panel: PanelSnapshot | null;
  configProject: PanelProject | null;
  configRevision: number | null;
  savedConfiguration: PreparationConfiguration | null;
  draft: PreparationConfiguration;
  maxRoundsInput: string;
  maxRoundsError: string | null;
  dirty: boolean;
  remoteConfigNotice: RemoteConfigNotice | null;
  readError: ClientError | null;
  saveStatus: SaveLifecycleStatus;
  saveError: ClientError | null;
  // 动态 Agent 目录（与配置读取严格分离，不回退到静态列表）
  catalogStatus: AgentCatalogStatus;
  availableAgents: AvailableAgent[];
  catalogError: ClientError | null;
  // 当前活动会议的真实发言时间线、详情与有界全文分页缓存（按 meetingId 隔离）
  statementsMeetingId: string | null;
  statementsStatus: StatementsLoadStatus;
  statements: StatementSummaryItem[];
  statementsNextCursor: number | null;
  statementsLoadingMore: boolean;
  statementsError: ClientError | null;
  expandedStatements: Record<string, boolean>;
  statementTexts: Record<string, LoadedStatementText>;
  meetingHistory: MeetingHistory | null;
  // 当前活动会议的定向追问队列、能力检查、草稿与分页外引用定位
  followupsStatus: StatementsLoadStatus;
  followups: FollowupItem[];
  followupsNextCursor: number | null;
  followupsLoadingMore: boolean;
  followupsError: ClientError | null;
  followupDetails: Record<string, LoadedFollowupDetail>;
  meetingFollowupCapability: FollowupCapability | null;
  followupTargetCapability: FollowupCapability | null;
  followupDraft: FollowupDraftState | null;
  locatedStatement: string | null;
  // 已结束历史会议的有界列表与只读详情（与当前活动会议及准备配置草稿完全隔离）
  viewMode: PanelViewMode;
  userPinnedSetup: boolean;
  historyOpenedManually: boolean;
  historyListStatus: StatementsLoadStatus;
  historyItems: MeetingHistoryListItem[];
  historyNextCursor: MeetingHistoryCursor | null;
  historyLoadingMore: boolean;
  historyListError: ClientError | null;
  historyDrawerOpen: boolean;
  selectedHistoryMeetingId: string | null;
  selectedHistoryStatus: StatementsLoadStatus;
  selectedHistoryDetail: MeetingHistory | null;
  selectedHistoryError: ClientError | null;
  historyStatementsStatus: StatementsLoadStatus;
  historyStatements: StatementSummaryItem[];
  historyStatementsNextCursor: number | null;
  historyStatementsLoadingMore: boolean;
  historyStatementsError: ClientError | null;
  historyExpandedStatements: Record<string, boolean>;
  historyStatementTexts: Record<string, LoadedStatementText>;
  historyFollowupsStatus: StatementsLoadStatus;
  historyFollowups: FollowupItem[];
  historyFollowupsNextCursor: number | null;
  historyFollowupsLoadingMore: boolean;
  historyFollowupsError: ClientError | null;
  historyFollowupDetails: Record<string, LoadedFollowupDetail>;
  historyLocatedStatement: string | null;
  historyMeetingTab: MeetingViewTab;
  historyHighlightedStatementId: string | null;
  historySelectedRoundKey: string | null;
  historySeatFilterId: string | null;
  historyStanceFilter: StanceFilterKind;
  historyCandidateExpanded: boolean;
  historyReaderStatementId: string | null;
  // 已闭会议完整决策包（独立于历史发言分页与筛选，按 meetingId 隔离）
  decisionPackageOpen: boolean;
  decisionPackageMeetingId: string | null;
  decisionPackageStatus: DecisionPackageLoadStatus;
  decisionPackageResult: DecisionPackageResult | null;
  decisionPackageJsonText: string;
  decisionPackageError: ClientError | null;
  decisionPackageViewMode: DecisionPackageViewMode;
  decisionPackageTocOpen: boolean;
  decisionPackageRawSelected: boolean;
  // 纯 UI 交互态（不影响权威数据）
  visualMode: VisualGraphMode;
  chargeEpoch: number;
  meetingTab: MeetingViewTab;
  selectedRoundKey: string | null;
  seatFilterId: string | null;
  stanceFilter: StanceFilterKind;
  candidateExpanded: boolean;
  readerStatementId: string | null;
  highlightedStatementId: string | null;
  agentPickerOpen: boolean;
  expandedSeatId: string | null;
  customRoleSeatIds: Record<string, boolean>;
  diagnosticsOpen: boolean;
  // 一次性用户级安装授权与高级移除状态（由 plugin-integration.ts 独立协调）
  integration: IntegrationPanelState;
}

export interface RenderedPluginPanelView {
  readonly phasePillText: string;
  readonly phasePillClass: string;
  readonly historyActive: boolean;
  readonly historyDisabled: boolean;
  readonly refreshDisabled: boolean;
  readonly diagnosticsOpen: boolean;
  readonly bodyHtml: string;
  readonly composerHtml: string;
  readonly footerDotClass: string;
  readonly footerHostText: string;
  readonly footerMetaText: string;
}

export interface PluginPanelController {
  getState(): Readonly<PluginPanelState>;
  load(): Promise<void>;
  reload(): Promise<void>;
  reloadCatalog(): Promise<void>;
  reloadStatements(): Promise<void>;
  loadMoreStatements(): Promise<void>;
  toggleStatementExpanded(statementId: string): Promise<void>;
  loadStatementMoreText(statementId: string): Promise<void>;
  toggleHistory(): Promise<void>;
  toggleHistoryDrawer(open?: boolean): void;
  openRecentHistory(): Promise<void>;
  returnToCurrent(): void;
  reloadHistoryList(): Promise<void>;
  loadMoreHistory(): Promise<void>;
  selectHistoryMeeting(meetingId: string): Promise<void>;
  reloadSelectedHistory(): Promise<void>;
  openDecisionPackage(): Promise<void>;
  reloadDecisionPackage(): Promise<void>;
  closeDecisionPackage(): void;
  toggleDecisionPackageToc(open?: boolean): void;
  setDecisionPackageViewMode(mode: DecisionPackageViewMode): void;
  setDecisionPackageRawSelected(selected: boolean): void;
  setMeetingTab(tab: MeetingViewTab): void;
  setVisualMode(mode: VisualGraphMode): void;
  replayCharge(): void;
  selectRoundStep(roundKey: string): void;
  toggleSeatFilter(seatId: string): void;
  clearSeatFilter(): void;
  setStanceFilter(filter: StanceFilterKind): void;
  toggleCandidateExpanded(): void;
  openStatementReader(statementId: string, roundKey?: string): Promise<void>;
  closeStatementReader(): void;
  stepStatementReader(delta: number): Promise<void>;
  locateStatement(statementId: string): Promise<void>;
  dismissLocatedStatement(): void;
  clearHighlight(): void;
  openFollowupComposer(statementId: string): Promise<void>;
  confirmSwitchFollowup(): Promise<void>;
  cancelSwitchFollowup(): void;
  collapseFollowupComposer(): void;
  resumeFollowupDraft(): Promise<void>;
  cancelFollowupComposer(): void;
  setFollowupTargetSeat(seatId: string): Promise<void>;
  setFollowupQuestion(rawValue: string): void;
  submitFollowup(): Promise<boolean>;
  reloadFollowups(): Promise<void>;
  loadMoreFollowups(): Promise<void>;
  handlePanelChanged(payload: PanelChangedPayload): Promise<void>;
  subscribeEvents(): OrcaDisposable;
  toggleDiagnostics(): void;
  toggleAgentPicker(open?: boolean): void;
  toggleSeatEditor(seatId: string): void;
  setTopic(rawValue: string): void;
  setConstraints(rawValue: string): void;
  setMaxDiscussionRounds(rawValue: string): void;
  addSeatFromAgent(agentId: AgentKind): PreparationSeat | null;
  removeSeat(index: number): void;
  setSeatField(index: number, field: SeatEditableField, rawValue: string): void;
  selectSeatRolePreset(index: number, presetId: RolePresetSelection): void;
  discardLocalEdits(): void;
  save(): Promise<boolean>;
  planInstallIntegration(): Promise<boolean>;
  applyInstallIntegration(): Promise<boolean>;
  planRemoveIntegration(): Promise<boolean>;
  applyRemoveIntegration(): Promise<boolean>;
  cancelIntegrationPlan(): void;
  dismissIntegrationRemoval(): void;
  toggleIntegrationFullPaths(): void;
}

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

export function createEmptyConfiguration(): PreparationConfiguration {
  return {
    topic: '',
    constraints: '',
    seats: []
  };
}

export function cloneConfiguration(
  config: PreparationConfiguration | null
): PreparationConfiguration {
  if (!config) return createEmptyConfiguration();
  return {
    topic: config.topic,
    constraints: config.constraints,
    seats: config.seats.map((seat) => ({
      seatId: seat.seatId,
      displayName: seat.displayName,
      agent: seat.agent,
      role: seat.role
    })),
    ...(config.maxDiscussionRounds !== undefined
      ? { maxDiscussionRounds: config.maxDiscussionRounds }
      : {})
  };
}

export function configurationsEqual(
  a: PreparationConfiguration,
  b: PreparationConfiguration
): boolean {
  const roundsA = a.maxDiscussionRounds ?? defaultMaxDiscussionRounds;
  const roundsB = b.maxDiscussionRounds ?? defaultMaxDiscussionRounds;
  if (
    a.topic !== b.topic ||
    a.constraints !== b.constraints ||
    roundsA !== roundsB ||
    a.seats.length !== b.seats.length
  ) {
    return false;
  }
  for (let i = 0; i < a.seats.length; i += 1) {
    const sa = a.seats[i];
    const sb = b.seats[i];
    if (
      !sa ||
      !sb ||
      sa.seatId !== sb.seatId ||
      sa.displayName !== sb.displayName ||
      sa.agent !== sb.agent ||
      sa.role !== sb.role
    ) {
      return false;
    }
  }
  return true;
}

function sameProjectIdentity(a: ProjectIdentity, b: ProjectIdentity): boolean {
  return a.hostId === b.hostId && a.projectId === b.projectId && a.workspaceId === b.workspaceId;
}

export function createInitialPluginPanelState(hasHost: boolean): PluginPanelState {
  return {
    hostStatus: hasHost ? 'loading' : 'no_host',
    isRefreshing: false,
    panel: null,
    configProject: null,
    configRevision: null,
    savedConfiguration: null,
    draft: createEmptyConfiguration(),
    maxRoundsInput: String(defaultMaxDiscussionRounds),
    maxRoundsError: null,
    dirty: false,
    remoteConfigNotice: null,
    readError: null,
    saveStatus: 'idle',
    saveError: null,
    catalogStatus: hasHost ? 'loading' : 'idle',
    availableAgents: [],
    catalogError: null,
    statementsMeetingId: null,
    statementsStatus: 'idle',
    statements: [],
    statementsNextCursor: null,
    statementsLoadingMore: false,
    statementsError: null,
    expandedStatements: {},
    statementTexts: {},
    meetingHistory: null,
    followupsStatus: 'idle',
    followups: [],
    followupsNextCursor: null,
    followupsLoadingMore: false,
    followupsError: null,
    followupDetails: {},
    meetingFollowupCapability: null,
    followupTargetCapability: null,
    followupDraft: null,
    locatedStatement: null,
    viewMode: 'current',
    userPinnedSetup: false,
    historyOpenedManually: false,
    historyListStatus: 'idle',
    historyItems: [],
    historyNextCursor: null,
    historyLoadingMore: false,
    historyListError: null,
    historyDrawerOpen: false,
    selectedHistoryMeetingId: null,
    selectedHistoryStatus: 'idle',
    selectedHistoryDetail: null,
    selectedHistoryError: null,
    historyStatementsStatus: 'idle',
    historyStatements: [],
    historyStatementsNextCursor: null,
    historyStatementsLoadingMore: false,
    historyStatementsError: null,
    historyExpandedStatements: {},
    historyStatementTexts: {},
    historyFollowupsStatus: 'idle',
    historyFollowups: [],
    historyFollowupsNextCursor: null,
    historyFollowupsLoadingMore: false,
    historyFollowupsError: null,
    historyFollowupDetails: {},
    historyLocatedStatement: null,
    historyMeetingTab: 'conclusion',
    historyHighlightedStatementId: null,
    historySelectedRoundKey: null,
    historySeatFilterId: null,
    historyStanceFilter: 'all',
    historyCandidateExpanded: false,
    historyReaderStatementId: null,
    decisionPackageOpen: false,
    decisionPackageMeetingId: null,
    decisionPackageStatus: 'idle',
    decisionPackageResult: null,
    decisionPackageJsonText: '',
    decisionPackageError: null,
    decisionPackageViewMode: 'read',
    decisionPackageTocOpen: false,
    decisionPackageRawSelected: false,
    visualMode: 'bus',
    chargeEpoch: 0,
    meetingTab: 'discussion',
    selectedRoundKey: null,
    seatFilterId: null,
    stanceFilter: 'all',
    candidateExpanded: false,
    readerStatementId: null,
    highlightedStatementId: null,
    agentPickerOpen: false,
    expandedSeatId: null,
    customRoleSeatIds: {},
    diagnosticsOpen: false,
    integration: createInitialIntegrationState()
  };
}

function normalizeFieldKey(field: string): string {
  return field.replace(/\.(\d+)\./g, '[$1].').replace(/\.(\d+)$/g, '[$1]');
}

export function getFieldErrorsFor(
  fields: readonly FieldError[] | undefined,
  targetField: string
): readonly FieldError[] {
  if (!fields || fields.length === 0) return [];
  const normalizedTarget = normalizeFieldKey(targetField);
  return fields.filter((item) => normalizeFieldKey(item.field) === normalizedTarget);
}

function getSeatErrorIndices(fields: readonly FieldError[] | undefined): number[] {
  if (!fields) return [];
  const indices = new Set<number>();
  for (const err of fields) {
    const match = /^seats\[(\d+)\]\./.exec(normalizeFieldKey(err.field));
    if (match && match[1]) {
      indices.add(Number(match[1]));
    }
  }
  return [...indices];
}

function clearFieldErrorsMatching(
  saveError: ClientError | null,
  predicate: (normalizedField: string) => boolean
): ClientError | null {
  if (!saveError) return null;
  if (!saveError.fields || saveError.fields.length === 0) {
    return saveError.code === 'invalid_input' || saveError.code === 'agent_unavailable'
      ? null
      : saveError;
  }
  const remaining = saveError.fields.filter((f) => !predicate(normalizeFieldKey(f.field)));
  if (remaining.length === 0) {
    return null;
  }
  return {
    code: saveError.code,
    message: saveError.message,
    fields: remaining
  };
}

function computeDirty(state: PluginPanelState): boolean {
  if (state.maxRoundsError !== null) {
    return true;
  }
  const baseline = state.savedConfiguration ?? createEmptyConfiguration();
  return !configurationsEqual(state.draft, baseline);
}

function resolveCatalogAgent(
  agents: readonly AvailableAgent[],
  agentId: string
): AvailableAgent | undefined {
  return agents.find((item) => item.id === agentId);
}

function clearStatementsState(state: PluginPanelState): void {
  state.statementsMeetingId = null;
  state.statementsStatus = 'idle';
  state.statements = [];
  state.statementsNextCursor = null;
  state.statementsLoadingMore = false;
  state.statementsError = null;
  state.expandedStatements = {};
  state.statementTexts = {};
  state.meetingHistory = null;
  state.followupsStatus = 'idle';
  state.followups = [];
  state.followupsNextCursor = null;
  state.followupsLoadingMore = false;
  state.followupsError = null;
  state.followupDetails = {};
  state.meetingFollowupCapability = null;
  state.followupTargetCapability = null;
  state.followupDraft = null;
  state.locatedStatement = null;
  state.highlightedStatementId = null;
  state.selectedRoundKey = null;
  state.seatFilterId = null;
  state.stanceFilter = 'all';
  state.candidateExpanded = false;
  state.readerStatementId = null;
}

function clearDecisionPackageState(state: PluginPanelState): void {
  state.decisionPackageOpen = false;
  state.decisionPackageMeetingId = null;
  state.decisionPackageStatus = 'idle';
  state.decisionPackageResult = null;
  state.decisionPackageJsonText = '';
  state.decisionPackageError = null;
  state.decisionPackageViewMode = 'read';
  state.decisionPackageTocOpen = false;
  state.decisionPackageRawSelected = false;
}

function clearSelectedHistoryDetailState(state: PluginPanelState): void {
  state.selectedHistoryMeetingId = null;
  state.selectedHistoryStatus = 'idle';
  state.selectedHistoryDetail = null;
  state.selectedHistoryError = null;
  state.historyStatementsStatus = 'idle';
  state.historyStatements = [];
  state.historyStatementsNextCursor = null;
  state.historyStatementsLoadingMore = false;
  state.historyStatementsError = null;
  state.historyExpandedStatements = {};
  state.historyStatementTexts = {};
  state.historyFollowupsStatus = 'idle';
  state.historyFollowups = [];
  state.historyFollowupsNextCursor = null;
  state.historyFollowupsLoadingMore = false;
  state.historyFollowupsError = null;
  state.historyFollowupDetails = {};
  state.historyLocatedStatement = null;
  state.historyMeetingTab = 'conclusion';
  state.historyHighlightedStatementId = null;
  state.historySelectedRoundKey = null;
  state.historySeatFilterId = null;
  state.historyStanceFilter = 'all';
  state.historyCandidateExpanded = false;
  state.historyReaderStatementId = null;
  clearDecisionPackageState(state);
}

function clearAllHistoryState(state: PluginPanelState): void {
  state.viewMode = 'current';
  state.userPinnedSetup = false;
  state.historyOpenedManually = false;
  state.historyListStatus = 'idle';
  state.historyItems = [];
  state.historyNextCursor = null;
  state.historyLoadingMore = false;
  state.historyListError = null;
  state.historyDrawerOpen = false;
  clearSelectedHistoryDetailState(state);
}

export function describeFailureNextStep(code: ClientErrorCode): string {
  switch (code) {
    case 'revision_conflict':
      return '请先重新读取最新配置，再决定是否重新保存；当前本地更改已保留。';
    case 'project_changed':
      return '当前工作区已切换，请重新读取以对齐目标项目。';
    case 'project_unresolved':
    case 'project_root_unverified':
      return '请在 Orca 中打开有效项目工作区后重试。';
    case 'host_binding_required':
      return '请在当前终端对话确认议题和成员，由原主持发起会议。';
    case 'host_binding_expired':
      return '原主持会话关联已过期，请在原终端重新确认或发起后再刷新。';
    case 'host_binding_unverified':
      return '原主持状态待核验，请在原终端核对后再刷新。';
    case 'agent_catalog_unavailable':
      return '暂时无法获取 Orca 可用 Agent 列表，请点击重试加载目录。';
    case 'agent_unavailable':
      return '部分席位使用的 Agent 当前不可用，请展开对应席位更换为可用 Agent 后再保存。';
    case 'budget_required':
    case 'budget_exhausted':
    case 'concurrency_limit':
    case 'claim_unavailable':
      return '当前派发受预算或并发限制，请在原主持终端确认后再继续。';
    case 'discussion_not_ready':
    case 'discussion_mismatch':
    case 'materials_too_large':
      return '交叉讨论前置条件或材料校验未通过，请在原主持终端核对当前轮次状态。';
    case 'discussion_round_limit':
      return '已达本场冻结的交叉讨论轮数上限，不可继续追加轮次；请按当前分歧收口或关闭归档。';
    case 'host_run_pending':
      return '原主持会话正在初始化首场会议，请稍后刷新查看状态。';
    case 'attempt_mismatch':
    case 'dispatch_mismatch':
    case 'report_unverified':
    case 'report_conflict':
      return '部分成员回报校验异常，请在原主持终端核对原始回执。';
    case 'statement_not_found':
      return '未找到对应发言记录，请刷新会议列表核对。';
    case 'active_meeting_exists':
      return '当前项目已有活动会议，请刷新查看最新状态。';
    case 'meeting_not_closed':
      return '该会议尚未正式闭会归档，请在原主持终端正式闭会后再查看完整决策包。';
    case 'meeting_not_found':
    case 'meeting_in_flight':
      return '请刷新查看当前会议状态。';
    case 'storage_unavailable':
    case 'sqlite_unavailable':
      return '本地存储暂时不可用，当前草稿已保留，请稍后刷新核对。';
    case 'receipt_pending':
    case 'transport_error':
      return '通信结果不明，系统未自动重试写入；请先重新读取核对实际状态。';
    case 'contract_version_unsupported':
    case 'invalid_response':
      return '插件返回数据与面板版本不匹配，请核对插件版本后重试。';
    case 'invalid_input':
      return '请按标红提示修正后再保存。';
    case 'integration_required':
      return '请先完成一次用户级安装授权以启用 Refra 通道。';
    case 'integration_unavailable':
      return '应用级接入当前不可用，请核对上方原因后重试检查。';
    default:
      return '请先重新读取核对状态。';
  }
}

export interface PluginPanelControllerOptions {
  readonly now?: () => number;
}

export function createPluginPanelController(
  bridge: OrcaFrameHostBridge | null,
  onChange?: (state: Readonly<PluginPanelState>, structural: boolean) => void,
  options: PluginPanelControllerOptions = {}
): PluginPanelController {
  const state = createInitialPluginPanelState(bridge !== null);
  const client: RefraPluginClient | null = bridge ? createRefraClient(bridge) : null;
  const now = options.now ?? Date.now;
  let requestSeq = 0;
  let saveSeq = 0;
  let catalogSeq = 0;
  let statementsSeq = 0;
  let meetingHistorySeq = 0;
  let historyListSeq = 0;
  let historyDetailSeq = 0;
  let historyStatementsSeq = 0;
  let followupsSeq = 0;
  let historyFollowupsSeq = 0;
  let decisionPackageSeq = 0;
  let meetingCapSeq = 0;
  let targetCapSeq = 0;
  const statementReads = new WeakMap<LoadedStatementText, Promise<void>>();

  function notify(structural: boolean): void {
    onChange?.(state, structural);
  }

  const integrationCoordinator = createIntegrationCoordinator({
    state: state.integration,
    getClient: () => client,
    now,
    notify,
    onInstalledReady: async () => {
      await Promise.all([fetchAuthoritativeState('event_sync'), fetchAgentCatalog()]);
    },
    onRemoved: (removal) => {
      ++requestSeq;
      ++saveSeq;
      state.saveStatus = 'idle';
      ++statementsSeq;
      ++meetingHistorySeq;
      ++historyListSeq;
      ++historyDetailSeq;
      ++historyStatementsSeq;
      ++followupsSeq;
      ++historyFollowupsSeq;
      ++decisionPackageSeq;
      ++meetingCapSeq;
      ++targetCapSeq;
      clearStatementsState(state);
      clearAllHistoryState(state);
      state.panel = null;
      state.isRefreshing = false;
      state.diagnosticsOpen = false;
      if (removal.state.state === 'unavailable') {
        state.hostStatus = 'error';
        state.readError = {
          code: 'integration_unavailable',
          message: removal.state.detail || '移除完成后应用级接入状态不可用，请重新检查。'
        };
      } else {
        state.hostStatus = 'integration';
        state.readError = {
          code: 'integration_required',
          message: removal.state.detail || 'Refra 应用级接入已停用；如需继续使用请重新授权启用。'
        };
      }
      notify(true);
    }
  });

  async function fetchAgentCatalog(): Promise<void> {
    if (!client) {
      state.catalogStatus = 'idle';
      state.availableAgents = [];
      state.catalogError = null;
      return;
    }

    const seq = ++catalogSeq;
    state.catalogStatus = 'loading';
    state.catalogError = null;
    notify(true);

    const res = await client.listAvailableAgents();
    if (seq !== catalogSeq) return;

    if (!res.ok) {
      state.catalogStatus = 'error';
      state.availableAgents = [];
      state.catalogError = res.error;
      notify(true);
      return;
    }

    state.catalogStatus = 'ready';
    state.availableAgents = res.value.agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      default: agent.default
    }));
    state.catalogError = null;
    notify(true);
  }

  async function fetchMeetingHistory(meetingId: string): Promise<void> {
    if (!client) return;
    const seq = ++meetingHistorySeq;
    const res = await client.readMeeting(meetingId);
    if (
      seq !== meetingHistorySeq ||
      state.panel?.state !== 'meeting' ||
      state.panel.meetingId !== meetingId
    ) {
      return;
    }
    if (res.ok) {
      state.meetingHistory = res.value;
      notify(true);
    }
  }

  async function fetchStatementsWindow(meetingId: string, after?: number): Promise<void> {
    if (!client) return;

    const isAppend = after !== undefined;
    const isSameMeeting = state.statementsMeetingId === meetingId;
    if (!isSameMeeting) {
      clearStatementsState(state);
      state.statementsMeetingId = meetingId;
    }

    const seq = ++statementsSeq;
    if (isAppend) {
      state.statementsLoadingMore = true;
    } else if (state.statementsStatus !== 'ready' || !isSameMeeting) {
      state.statementsStatus = 'loading';
    }
    state.statementsError = null;
    notify(true);

    const query = after !== undefined ? { meetingId, after } : { meetingId };
    const res = await client.listStatements(query);

    if (
      seq !== statementsSeq ||
      state.panel?.state !== 'meeting' ||
      state.panel.meetingId !== meetingId
    ) {
      return;
    }

    state.statementsLoadingMore = false;

    if (!res.ok) {
      if (!isAppend) {
        state.statementsStatus = 'error';
      }
      state.statementsError = res.error;
      notify(true);
      return;
    }

    state.statementsStatus = 'ready';
    state.statementsError = null;
    state.statementsNextCursor = res.value.nextCursor;

    if (isAppend) {
      const seen = new Set(state.statements.map((item) => item.statementId));
      for (const item of res.value.items) {
        if (!seen.has(item.statementId)) {
          state.statements.push({ ...item });
          seen.add(item.statementId);
        }
      }
    } else {
      state.statements = res.value.items.map((item) => ({ ...item }));
    }

    notify(true);
  }

  function fetchStatementPage(statementId: string, offset?: number): Promise<void> {
    if (!client || state.panel?.state !== 'meeting') return Promise.resolve();
    const meetingId = state.panel.meetingId;
    const isNextPage = offset !== undefined && offset > 0;
    const existing = state.statementTexts[statementId];
    const pending = existing && statementReads.get(existing);
    if (pending) return pending;

    const current: LoadedStatementText = {
      text: isNextPage && existing ? existing.text : '',
      suggestion: isNextPage && existing ? existing.suggestion : undefined,
      nextOffset: isNextPage && existing ? existing.nextOffset : null,
      loading: true,
      statement: existing?.statement,
      error: null
    };
    state.statementTexts[statementId] = current;
    const query = offset !== undefined ? { meetingId, statementId, offset } : { meetingId, statementId };
    const request = client.readStatement(query).then((res) => {
      statementReads.delete(current);
      if (state.statementTexts[statementId] !== current || state.panel?.state !== 'meeting' || state.panel.meetingId !== meetingId) return;
      if (!res.ok) {
        current.loading = false;
        current.error = res.error;
        notify(true);
        return;
      }
      const { text, nextOffset, suggestion, ...statement } = res.value;
      current.text = isNextPage ? current.text + text : text;
      current.statement = statement;
      if (suggestion !== undefined) current.suggestion = suggestion;
      current.nextOffset = nextOffset;
      current.loading = false;
      current.error = null;
      notify(true);
    });
    statementReads.set(current, request);
    notify(true);
    return request;
  }

  async function fetchHistoryList(before?: MeetingHistoryCursor): Promise<boolean> {
    if (!client) return false;
    const isAppend = before !== undefined;
    const projectSnapshot = state.configProject ?? state.panel?.project ?? null;
    const seq = ++historyListSeq;

    if (isAppend) {
      state.historyLoadingMore = true;
    } else if (state.historyListStatus !== 'ready') {
      state.historyListStatus = 'loading';
    }
    state.historyListError = null;
    notify(true);

    const query = before ? { before } : {};
    const res = await client.listHistory(query);
    const currentProject = state.configProject ?? state.panel?.project ?? null;
    if (
      seq !== historyListSeq ||
      (projectSnapshot && currentProject && !sameProjectIdentity(projectSnapshot, currentProject))
    ) {
      return false;
    }

    state.historyLoadingMore = false;
    if (!res.ok) {
      if (!isAppend) {
        state.historyListStatus = 'error';
      }
      state.historyListError = res.error;
      notify(true);
      return false;
    }

    state.historyListStatus = 'ready';
    state.historyListError = null;
    state.historyNextCursor = res.value.nextCursor;

    if (isAppend) {
      const seen = new Set(state.historyItems.map((item) => item.meetingId));
      for (const item of res.value.items) {
        if (!seen.has(item.meetingId)) {
          state.historyItems.push({ ...item });
          seen.add(item.meetingId);
        }
      }
    } else {
      state.historyItems = res.value.items.map((item) => ({ ...item }));
    }

    notify(true);
    return true;
  }

  async function fetchHistoryMeetingDetail(meetingId: string): Promise<void> {
    if (!client) return;
    const projectSnapshot = state.configProject ?? state.panel?.project ?? null;
    const seq = ++historyDetailSeq;
    state.selectedHistoryStatus = 'loading';
    state.selectedHistoryError = null;
    notify(true);

    const res = await client.readMeeting(meetingId);
    const currentProject = state.configProject ?? state.panel?.project ?? null;
    if (
      seq !== historyDetailSeq ||
      state.selectedHistoryMeetingId !== meetingId ||
      (projectSnapshot && currentProject && !sameProjectIdentity(projectSnapshot, currentProject))
    ) {
      return;
    }

    if (!res.ok) {
      state.selectedHistoryStatus = 'error';
      state.selectedHistoryError = res.error;
      notify(true);
      return;
    }

    state.selectedHistoryDetail = res.value;
    state.selectedHistoryStatus = 'ready';
    state.selectedHistoryError = null;
    notify(true);
  }

  async function fetchHistoryStatementsWindow(meetingId: string, after?: number): Promise<void> {
    if (!client) return;
    const isAppend = after !== undefined;
    const projectSnapshot = state.configProject ?? state.panel?.project ?? null;
    const seq = ++historyStatementsSeq;

    if (isAppend) {
      state.historyStatementsLoadingMore = true;
    } else if (state.historyStatementsStatus !== 'ready') {
      state.historyStatementsStatus = 'loading';
    }
    state.historyStatementsError = null;
    notify(true);

    const query = after !== undefined ? { meetingId, after } : { meetingId };
    const res = await client.listStatements(query);
    const currentProject = state.configProject ?? state.panel?.project ?? null;
    if (
      seq !== historyStatementsSeq ||
      state.selectedHistoryMeetingId !== meetingId ||
      (projectSnapshot && currentProject && !sameProjectIdentity(projectSnapshot, currentProject))
    ) {
      return;
    }

    state.historyStatementsLoadingMore = false;
    if (!res.ok) {
      if (!isAppend) {
        state.historyStatementsStatus = 'error';
      }
      state.historyStatementsError = res.error;
      notify(true);
      return;
    }

    state.historyStatementsStatus = 'ready';
    state.historyStatementsError = null;
    state.historyStatementsNextCursor = res.value.nextCursor;

    if (isAppend) {
      const seen = new Set(state.historyStatements.map((item) => item.statementId));
      for (const item of res.value.items) {
        if (!seen.has(item.statementId)) {
          state.historyStatements.push({ ...item });
          seen.add(item.statementId);
        }
      }
    } else {
      state.historyStatements = res.value.items.map((item) => ({ ...item }));
    }

    notify(true);
  }

  function fetchHistoryStatementPage(statementId: string, offset?: number): Promise<void> {
    if (!client || !state.selectedHistoryMeetingId) return Promise.resolve();
    const meetingId = state.selectedHistoryMeetingId;
    const isNextPage = offset !== undefined && offset > 0;
    const existing = state.historyStatementTexts[statementId];
    const pending = existing && statementReads.get(existing);
    if (pending) return pending;

    const current: LoadedStatementText = {
      text: isNextPage && existing ? existing.text : '',
      suggestion: isNextPage && existing ? existing.suggestion : undefined,
      nextOffset: isNextPage && existing ? existing.nextOffset : null,
      loading: true,
      statement: existing?.statement,
      error: null
    };
    state.historyStatementTexts[statementId] = current;
    const query = offset !== undefined ? { meetingId, statementId, offset } : { meetingId, statementId };
    const request = client.readStatement(query).then((res) => {
      statementReads.delete(current);
      if (state.historyStatementTexts[statementId] !== current || state.selectedHistoryMeetingId !== meetingId) return;
      if (!res.ok) {
        current.loading = false;
        current.error = res.error;
        notify(true);
        return;
      }
      const { text, nextOffset, suggestion, ...statement } = res.value;
      current.text = isNextPage ? current.text + text : text;
      current.statement = statement;
      if (suggestion !== undefined) current.suggestion = suggestion;
      current.nextOffset = nextOffset;
      current.loading = false;
      current.error = null;
      notify(true);
    });
    statementReads.set(current, request);
    notify(true);
    return request;
  }

  async function openHistoryMeetingById(
    meetingId: string,
    openDrawer = false
  ): Promise<void> {
    const isSame = state.selectedHistoryMeetingId === meetingId && state.selectedHistoryDetail !== null;
    state.viewMode = 'history';
    state.historyDrawerOpen = openDrawer;
    if (!isSame) {
      ++historyDetailSeq;
      ++historyStatementsSeq;
      ++historyFollowupsSeq;
      ++decisionPackageSeq;
      clearSelectedHistoryDetailState(state);
      state.selectedHistoryMeetingId = meetingId;
      state.historyMeetingTab = 'conclusion';
    } else if (!state.decisionPackageOpen) {
      invalidateDecisionPackageCache();
    }
    notify(true);
    await Promise.all([
      fetchHistoryMeetingDetail(meetingId),
      fetchHistoryStatementsWindow(meetingId),
      fetchHistoryFollowupsWindow(meetingId)
    ]);
    if (state.selectedHistoryMeetingId === meetingId) {
      await ensureAnswerFollowupDetails(meetingId, true);
    }
  }

  function invalidateDecisionPackageCache(): void {
    ++decisionPackageSeq;
    state.decisionPackageMeetingId = null;
    state.decisionPackageStatus = 'idle';
    state.decisionPackageResult = null;
    state.decisionPackageJsonText = '';
    state.decisionPackageError = null;
    state.decisionPackageRawSelected = false;
  }

  async function refreshSelectedHistoryAndPackage(meetingId: string): Promise<void> {
    const shouldReloadPackage =
      state.viewMode === 'history' &&
      state.decisionPackageOpen &&
      state.selectedHistoryDetail !== null &&
      state.selectedHistoryDetail.meetingId === meetingId &&
      state.selectedHistoryDetail.closedAt !== null;
    if (!shouldReloadPackage) {
      invalidateDecisionPackageCache();
    }
    await Promise.all([
      fetchHistoryMeetingDetail(meetingId),
      fetchHistoryStatementsWindow(meetingId),
      fetchHistoryFollowupsWindow(meetingId),
      shouldReloadPackage
        ? fetchDecisionPackage(meetingId, { preserveViewMode: true })
        : Promise.resolve()
    ]);
    if (state.selectedHistoryMeetingId === meetingId) {
      await ensureAnswerFollowupDetails(meetingId, true);
    }
  }

  async function fetchDecisionPackage(
    meetingId: string,
    options?: { readonly preserveViewMode?: boolean }
  ): Promise<void> {
    if (!client) return;
    if (state.viewMode !== 'history' || state.selectedHistoryMeetingId !== meetingId) return;
    const detail = state.selectedHistoryDetail;
    if (!detail || detail.meetingId !== meetingId || detail.closedAt === null) return;

    const projectSnapshot = state.configProject ?? state.panel?.project ?? null;
    const seq = ++decisionPackageSeq;
    state.decisionPackageOpen = true;
    state.decisionPackageMeetingId = meetingId;
    state.decisionPackageStatus = 'loading';
    state.decisionPackageResult = null;
    state.decisionPackageJsonText = '';
    state.decisionPackageError = null;
    if (!options?.preserveViewMode) {
      state.decisionPackageViewMode = 'read';
    }
    state.decisionPackageTocOpen = false;
    state.decisionPackageRawSelected = false;
    notify(true);

    const res = await client.readDecisionPackage(meetingId);
    const currentProject = state.configProject ?? state.panel?.project ?? null;
    if (
      seq !== decisionPackageSeq ||
      state.selectedHistoryMeetingId !== meetingId ||
      (projectSnapshot && currentProject && !sameProjectIdentity(projectSnapshot, currentProject))
    ) {
      return;
    }

    if (!res.ok) {
      state.decisionPackageStatus = 'error';
      state.decisionPackageResult = null;
      state.decisionPackageJsonText = '';
      state.decisionPackageError = res.error;
      state.decisionPackageRawSelected = false;
      notify(true);
      return;
    }

    state.decisionPackageStatus = 'ready';
    state.decisionPackageResult = res.value;
    state.decisionPackageJsonText = JSON.stringify(res.value.package, null, 2);
    state.decisionPackageError = null;
    state.decisionPackageRawSelected = false;
    notify(true);
  }

  async function fetchFollowupDetail(
    meetingId: string,
    requestId: string,
    isHistory: boolean
  ): Promise<void> {
    if (!client) return;
    const store = isHistory ? state.historyFollowupDetails : state.followupDetails;
    const existing = store[requestId];
    if (existing?.loading || existing?.detail) return;

    store[requestId] = {
      question: existing?.question,
      loading: true,
      error: null
    };
    notify(true);

    const res = await client.readFollowup({ meetingId, requestId });
    const stillMatches = isHistory
      ? state.selectedHistoryMeetingId === meetingId
      : state.panel?.state === 'meeting' && state.panel.meetingId === meetingId;
    if (!stillMatches) return;

    const latestStore = isHistory ? state.historyFollowupDetails : state.followupDetails;
    if (!res.ok) {
      latestStore[requestId] = {
        question: latestStore[requestId]?.question,
        loading: false,
        error: res.error
      };
      notify(true);
      return;
    }

    latestStore[requestId] = {
      detail: res.value,
      question: res.value.question,
      loading: false,
      error: null
    };
    notify(true);
  }

  async function ensureFollowupDetailsLoaded(
    meetingId: string,
    requestIds: readonly string[],
    isHistory: boolean
  ): Promise<void> {
    const store = isHistory ? state.historyFollowupDetails : state.followupDetails;
    const uniqueMissing = [...new Set(requestIds)].filter(
      (id) => id.length > 0 && !store[id]?.detail && !store[id]?.loading
    );
    if (uniqueMissing.length === 0) return;
    await Promise.all(
      uniqueMissing.map((requestId) => fetchFollowupDetail(meetingId, requestId, isHistory))
    );
  }

  async function ensureAnswerFollowupDetails(meetingId: string, isHistory: boolean): Promise<void> {
    const statements = isHistory ? state.historyStatements : state.statements;
    const answerReqIds = statements
      .filter(
        (s): s is Extract<StatementSummaryItem, { kind: 'followup_answer' }> =>
          s.kind === 'followup_answer'
      )
      .map((s) => s.requestId);
    await ensureFollowupDetailsLoaded(meetingId, answerReqIds, isHistory);
  }

  async function fetchFollowupsWindow(meetingId: string, after?: number): Promise<void> {
    if (!client) return;
    const isAppend = after !== undefined;
    const seq = ++followupsSeq;
    if (isAppend) {
      state.followupsLoadingMore = true;
    } else if (state.followupsStatus !== 'ready') {
      state.followupsStatus = 'loading';
    }
    state.followupsError = null;
    notify(true);

    const query = after !== undefined ? { meetingId, after } : { meetingId };
    const res = await client.listFollowups(query);
    if (
      seq !== followupsSeq ||
      state.panel?.state !== 'meeting' ||
      state.panel.meetingId !== meetingId
    ) {
      return;
    }

    state.followupsLoadingMore = false;
    if (!res.ok) {
      if (!isAppend) {
        state.followupsStatus = 'error';
      }
      state.followupsError = res.error;
      notify(true);
      return;
    }

    state.followupsStatus = 'ready';
    state.followupsError = null;
    state.followupsNextCursor = res.value.nextCursor;
    if (isAppend) {
      const seen = new Set(state.followups.map((f) => f.requestId));
      for (const item of res.value.items) {
        if (!seen.has(item.requestId)) {
          state.followups.push({ ...item });
          seen.add(item.requestId);
        }
      }
    } else {
      state.followups = res.value.items.map((item) => ({ ...item }));
    }
    notify(true);

    await ensureFollowupDetailsLoaded(
      meetingId,
      res.value.items.map((item) => item.requestId),
      false
    );
  }

  async function fetchHistoryFollowupsWindow(meetingId: string, after?: number): Promise<void> {
    if (!client) return;
    const isAppend = after !== undefined;
    const seq = ++historyFollowupsSeq;
    if (isAppend) {
      state.historyFollowupsLoadingMore = true;
    } else if (state.historyFollowupsStatus !== 'ready') {
      state.historyFollowupsStatus = 'loading';
    }
    state.historyFollowupsError = null;
    notify(true);

    const query = after !== undefined ? { meetingId, after } : { meetingId };
    const res = await client.listFollowups(query);
    if (seq !== historyFollowupsSeq || state.selectedHistoryMeetingId !== meetingId) {
      return;
    }

    state.historyFollowupsLoadingMore = false;
    if (!res.ok) {
      if (!isAppend) {
        state.historyFollowupsStatus = 'error';
      }
      state.historyFollowupsError = res.error;
      notify(true);
      return;
    }

    state.historyFollowupsStatus = 'ready';
    state.historyFollowupsError = null;
    state.historyFollowupsNextCursor = res.value.nextCursor;
    if (isAppend) {
      const seen = new Set(state.historyFollowups.map((f) => f.requestId));
      for (const item of res.value.items) {
        if (!seen.has(item.requestId)) {
          state.historyFollowups.push({ ...item });
          seen.add(item.requestId);
        }
      }
    } else {
      state.historyFollowups = res.value.items.map((item) => ({ ...item }));
    }
    notify(true);

    await ensureFollowupDetailsLoaded(
      meetingId,
      res.value.items.map((item) => item.requestId),
      true
    );
  }

  async function probeMeetingFollowupCapability(): Promise<void> {
    if (!client || state.panel?.state !== 'meeting' || state.panel.phase === 'stopped') {
      ++meetingCapSeq;
      if (state.meetingFollowupCapability !== null) {
        state.meetingFollowupCapability = null;
        notify(true);
      }
      return;
    }

    const panel = state.panel;
    const currentStmt = state.statements.find((s) => s.inputVersion === panel.inputVersion);
    const defaultSeatId = currentStmt
      ? selectDefaultFollowupTargetSeat(panel.configuration.seats, currentStmt.seatId)
      : panel.configuration.seats[0]?.seatId ?? '';

    if (!currentStmt || !defaultSeatId) {
      return;
    }

    const seq = ++meetingCapSeq;
    const res = await client.followupCapability({
      meetingId: panel.meetingId,
      inputVersion: panel.inputVersion,
      referenceStatementId: currentStmt.statementId,
      targetSeatId: defaultSeatId
    });

    if (
      seq !== meetingCapSeq ||
      state.panel?.state !== 'meeting' ||
      state.panel.meetingId !== panel.meetingId ||
      state.panel.inputVersion !== panel.inputVersion
    ) {
      return;
    }

    if (res.ok) {
      state.meetingFollowupCapability = res.value;
      notify(true);
      return;
    }

    if (
      res.error.code !== 'transport_error' &&
      res.error.code !== 'invalid_response' &&
      res.error.code !== 'contract_version_unsupported'
    ) {
      state.meetingFollowupCapability = {
        enabled: false,
        reason: res.error.code as PluginFailureCode
      };
      notify(true);
    } else {
      state.meetingFollowupCapability = null;
    }
  }

  async function checkDraftTargetCapability(): Promise<void> {
    const draft = state.followupDraft;
    if (!client || !draft || state.panel?.state !== 'meeting') {
      return;
    }
    const panel = state.panel;
    if (!isFollowupDraftScopeMatching(draft, panel.project.projectId, panel.meetingId, panel.inputVersion)) {
      state.followupTargetCapability = { enabled: false, reason: 'input_version_stale' };
      notify(true);
      return;
    }

    const seq = ++targetCapSeq;
    const res = await client.followupCapability({
      meetingId: draft.scope.meetingId,
      inputVersion: draft.scope.inputVersion,
      referenceStatementId: draft.scope.referenceStatementId,
      targetSeatId: draft.targetSeatId
    });

    if (
      seq !== targetCapSeq ||
      !state.followupDraft ||
      state.followupDraft.requestId !== draft.requestId ||
      state.followupDraft.targetSeatId !== draft.targetSeatId
    ) {
      return;
    }

    if (res.ok) {
      state.followupTargetCapability = res.value;
      notify(true);
      return;
    }

    if (
      res.error.code !== 'transport_error' &&
      res.error.code !== 'invalid_response' &&
      res.error.code !== 'contract_version_unsupported'
    ) {
      state.followupTargetCapability = {
        enabled: false,
        reason: res.error.code as PluginFailureCode
      };
      notify(true);
    }
  }

  async function syncMeetingDetailsForCurrentPanel(): Promise<void> {
    if (state.panel?.state !== 'meeting') {
      ++statementsSeq;
      ++meetingHistorySeq;
      ++followupsSeq;
      ++meetingCapSeq;
      ++targetCapSeq;
      if (
        state.statementsMeetingId !== null ||
        state.statements.length > 0 ||
        state.meetingHistory !== null ||
        state.followups.length > 0 ||
        state.followupDraft !== null
      ) {
        clearStatementsState(state);
        notify(true);
      }
      return;
    }
    const meetingId = state.panel.meetingId;
    const shouldFetchHistory =
      state.panel.phase === 'consensus' ||
      state.panel.phase === 'disagreement' ||
      state.panel.phase === 'stopped' ||
      state.panel.conclusion !== undefined;

    if (!shouldFetchHistory) {
      ++meetingHistorySeq;
      if (state.meetingHistory !== null) {
        state.meetingHistory = null;
        notify(true);
      }
    }

    await Promise.all([
      fetchStatementsWindow(meetingId),
      fetchFollowupsWindow(meetingId),
      shouldFetchHistory ? fetchMeetingHistory(meetingId) : Promise.resolve()
    ]);

    if (state.panel?.state === 'meeting' && state.panel.meetingId === meetingId) {
      await Promise.all([
        ensureAnswerFollowupDetails(meetingId, false),
        probeMeetingFollowupCapability(),
        state.followupDraft?.open ? checkDraftTargetCapability() : Promise.resolve()
      ]);
    }
  }

  async function syncHistoryAfterPanelLoad(
    seq: number,
    mode: 'initial' | 'manual_reload' | 'event_sync',
    prevPanelState: PanelSnapshot['state'] | null
  ): Promise<void> {
    const panel = state.panel;
    if (!panel) return;

    const justClosed = prevPanelState === 'meeting' && panel.state !== 'meeting';
    const readingOpenPackage = state.viewMode === 'history' && state.decisionPackageOpen;
    if (justClosed && !readingOpenPackage) {
      state.userPinnedSetup = false;
      state.historyOpenedManually = false;
    }

    if (panel.state === 'meeting') {
      if (
        prevPanelState !== 'meeting' &&
        !state.historyOpenedManually &&
        !state.decisionPackageOpen &&
        state.viewMode === 'history'
      ) {
        state.viewMode = 'current';
        state.historyDrawerOpen = false;
        state.decisionPackageOpen = false;
        state.decisionPackageTocOpen = false;
        state.decisionPackageRawSelected = false;
        notify(true);
      }
      await fetchHistoryList();
      if (seq !== requestSeq) {
        return;
      }
      if (mode === 'manual_reload') {
        if (state.viewMode === 'history' && state.selectedHistoryMeetingId) {
          await refreshSelectedHistoryAndPackage(state.selectedHistoryMeetingId);
        } else {
          invalidateDecisionPackageCache();
        }
      }
      return;
    }

    await fetchHistoryList();
    if (seq !== requestSeq || state.panel?.state === 'meeting') {
      return;
    }

    const newest = state.historyItems[0];
    if (!newest) {
      if (mode === 'manual_reload') {
        invalidateDecisionPackageCache();
      }
      return;
    }

    if (justClosed && !state.dirty && !(state.viewMode === 'history' && state.decisionPackageOpen)) {
      await openHistoryMeetingById(newest.meetingId, false);
      return;
    }

    if (state.viewMode === 'history' && state.selectedHistoryMeetingId) {
      if (mode === 'manual_reload') {
        await refreshSelectedHistoryAndPackage(state.selectedHistoryMeetingId);
      }
      return;
    }

    if (mode === 'manual_reload') {
      invalidateDecisionPackageCache();
    }

    if (!state.dirty && !state.userPinnedSetup && state.viewMode === 'current') {
      await openHistoryMeetingById(newest.meetingId, false);
    }
  }

  async function fetchAuthoritativeState(
    mode: 'initial' | 'manual_reload' | 'event_sync'
  ): Promise<void> {
    if (!client) {
      state.hostStatus = 'no_host';
      state.isRefreshing = false;
      notify(true);
      return;
    }

    const seq = ++requestSeq;
    if (mode === 'manual_reload') {
      if (state.decisionPackageOpen) {
        ++decisionPackageSeq;
      } else {
        invalidateDecisionPackageCache();
      }
    }
    if (mode !== 'event_sync') {
      ++saveSeq;
      state.saveStatus = 'idle';
    }
    const preserveView =
      mode !== 'initial' &&
      (state.hostStatus === 'ready' || state.hostStatus === 'integration');
    if (preserveView) {
      state.isRefreshing = true;
    } else {
      state.hostStatus = 'loading';
      state.isRefreshing = false;
    }
    if (mode !== 'event_sync') {
      state.readError = null;
    }
    notify(true);

    const catalogPromise =
      mode === 'initial' || mode === 'manual_reload' ? fetchAgentCatalog() : Promise.resolve();

    const [panelRes, configRes] = await Promise.all([
      client.readPanel(),
      client.readConfiguration()
    ]);

    if (seq !== requestSeq) {
      await catalogPromise;
      return;
    }

    state.isRefreshing = false;

    const businessError = !panelRes.ok ? panelRes.error : !configRes.ok ? configRes.error : null;
    if (businessError) {
      state.readError = businessError;
      state.decisionPackageRawSelected = false;
      if (mode === 'manual_reload') {
        invalidateDecisionPackageCache();
      }
      if (
        businessError.code === 'integration_required' ||
        businessError.code === 'integration_unavailable'
      ) {
        const nextStatus = await integrationCoordinator.syncFromBusinessFailure(businessError);
        if (seq !== requestSeq) {
          await catalogPromise;
          return;
        }
        ++saveSeq;
        state.saveStatus = 'idle';
        state.hostStatus = nextStatus;
        notify(true);
        await catalogPromise;
        return;
      }
      state.hostStatus = 'error';
      notify(true);
      await catalogPromise;
      return;
    }

    if (!panelRes.ok || !configRes.ok) {
      return;
    }

    const postReadyCatalogPromise =
      mode === 'event_sync' && state.catalogStatus !== 'ready'
        ? fetchAgentCatalog()
        : Promise.resolve();

    if (!sameProjectIdentity(panelRes.value.project, configRes.value.project)) {
      state.hostStatus = 'error';
      state.decisionPackageRawSelected = false;
      if (mode === 'manual_reload') {
        invalidateDecisionPackageCache();
      }
      state.readError = {
        code: 'project_changed',
        message: '面板状态与配置快照所属项目不一致，请重新读取。'
      };
      notify(true);
      await catalogPromise;
      return;
    }

    const prevProject = state.configProject;
    const prevRevision = state.configRevision;
    const prevPanelState = state.panel?.state ?? null;
    const prevMeetingId = state.panel?.state === 'meeting' ? state.panel.meetingId : null;
    const nextMeetingId = panelRes.value.state === 'meeting' ? panelRes.value.meetingId : null;
    const isSameProject =
      prevProject !== null && sameProjectIdentity(prevProject, configRes.value.project);

    if (prevProject !== null && !isSameProject) {
      ++saveSeq;
      state.saveStatus = 'idle';
      ++historyListSeq;
      ++historyDetailSeq;
      ++historyStatementsSeq;
      ++historyFollowupsSeq;
      ++decisionPackageSeq;
      clearAllHistoryState(state);
    }

    state.hostStatus = 'ready';
    state.panel = panelRes.value;
    state.readError = null;
    integrationCoordinator.markBusinessReady();

    if (prevMeetingId !== nextMeetingId) {
      state.meetingTab = 'discussion';
      state.highlightedStatementId = null;
    }

    if (mode === 'event_sync' && state.dirty) {
      if (!isSameProject || prevRevision !== configRes.value.revision) {
        state.remoteConfigNotice = {
          revision: configRes.value.revision,
          projectChanged: !isSameProject
        };
      }
      notify(true);
      await Promise.all([
        catalogPromise,
        postReadyCatalogPromise,
        syncMeetingDetailsForCurrentPanel(),
        syncHistoryAfterPanelLoad(seq, mode, prevPanelState)
      ]);
      return;
    }

    state.configProject = configRes.value.project;
    state.configRevision = configRes.value.revision;
    state.savedConfiguration = configRes.value.configuration
      ? cloneConfiguration(configRes.value.configuration)
      : null;
    state.draft = cloneConfiguration(configRes.value.configuration);
    state.maxRoundsInput = String(
      configRes.value.configuration?.maxDiscussionRounds ?? defaultMaxDiscussionRounds
    );
    state.maxRoundsError = null;
    state.dirty = false;
    state.remoteConfigNotice = null;
    state.saveStatus = 'idle';
    state.saveError = null;
    state.customRoleSeatIds = {};
    if (
      state.expandedSeatId &&
      !state.draft.seats.some((seat) => seat.seatId === state.expandedSeatId)
    ) {
      state.expandedSeatId = null;
    }
    notify(true);
    await Promise.all([
      catalogPromise,
      postReadyCatalogPromise,
      syncMeetingDetailsForCurrentPanel(),
      syncHistoryAfterPanelLoad(seq, mode, prevPanelState)
    ]);
  }

  return {
    getState(): Readonly<PluginPanelState> {
      return state;
    },

    async load(): Promise<void> {
      await fetchAuthoritativeState('initial');
    },

    async reload(): Promise<void> {
      await fetchAuthoritativeState('manual_reload');
    },

    async reloadCatalog(): Promise<void> {
      await fetchAgentCatalog();
    },

    async reloadStatements(): Promise<void> {
      if (state.viewMode === 'history') {
        if (state.selectedHistoryMeetingId) {
          const meetingId = state.selectedHistoryMeetingId;
          await fetchHistoryStatementsWindow(meetingId);
          if (state.selectedHistoryMeetingId === meetingId) {
            await ensureAnswerFollowupDetails(meetingId, true);
          }
        }
        return;
      }
      if (state.panel?.state !== 'meeting') return;
      const meetingId = state.panel.meetingId;
      await fetchStatementsWindow(meetingId);
      if (state.panel?.state === 'meeting' && state.panel.meetingId === meetingId) {
        await ensureAnswerFollowupDetails(meetingId, false);
      }
    },

    async loadMoreStatements(): Promise<void> {
      if (state.viewMode === 'history') {
        if (
          !state.selectedHistoryMeetingId ||
          state.historyStatementsLoadingMore ||
          state.historyStatementsNextCursor === null
        ) {
          return;
        }
        const meetingId = state.selectedHistoryMeetingId;
        await fetchHistoryStatementsWindow(meetingId, state.historyStatementsNextCursor);
        if (state.selectedHistoryMeetingId === meetingId) {
          await ensureAnswerFollowupDetails(meetingId, true);
        }
        return;
      }
      if (
        state.panel?.state !== 'meeting' ||
        state.statementsLoadingMore ||
        state.statementsNextCursor === null
      ) {
        return;
      }
      const meetingId = state.panel.meetingId;
      await fetchStatementsWindow(meetingId, state.statementsNextCursor);
      if (state.panel?.state === 'meeting' && state.panel.meetingId === meetingId) {
        await ensureAnswerFollowupDetails(meetingId, false);
      }
    },

    async toggleStatementExpanded(statementId: string): Promise<void> {
      if (state.viewMode === 'history') {
        const isOpen = state.historyReaderStatementId === statementId;
        state.historyReaderStatementId = isOpen ? null : statementId;
        state.historyExpandedStatements[statementId] = !isOpen;
        notify(true);
        if (!isOpen) {
          const cached = state.historyStatementTexts[statementId];
          if (!cached || (cached.error && !cached.text)) {
            await fetchHistoryStatementPage(statementId);
          }
        }
        return;
      }
      const isOpen = state.readerStatementId === statementId;
      state.readerStatementId = isOpen ? null : statementId;
      state.expandedStatements[statementId] = !isOpen;
      notify(true);
      if (!isOpen) {
        const cached = state.statementTexts[statementId];
        if (!cached || (cached.error && !cached.text)) {
          await fetchStatementPage(statementId);
        }
      }
    },

    async loadStatementMoreText(statementId: string): Promise<void> {
      if (state.viewMode === 'history') {
        const cached = state.historyStatementTexts[statementId];
        if (!cached || (cached.error && !cached.text)) {
          await fetchHistoryStatementPage(statementId);
          return;
        }
        if (cached.nextOffset !== null) {
          await fetchHistoryStatementPage(statementId, cached.nextOffset);
        }
        return;
      }
      const cached = state.statementTexts[statementId];
      if (!cached) {
        await fetchStatementPage(statementId);
        return;
      }
      if (cached.error && !cached.text) {
        await fetchStatementPage(statementId);
        return;
      }
      if (cached.nextOffset !== null) {
        await fetchStatementPage(statementId, cached.nextOffset);
      }
    },

    async toggleHistory(): Promise<void> {
      if (!client || state.hostStatus !== 'ready') return;
      if (state.viewMode === 'history') {
        state.viewMode = 'current';
        state.historyDrawerOpen = false;
        state.historyOpenedManually = false;
        state.decisionPackageOpen = false;
        state.decisionPackageTocOpen = false;
        state.decisionPackageRawSelected = false;
        if (state.panel?.state !== 'meeting') {
          state.userPinnedSetup = true;
        }
        notify(true);
        return;
      }

      state.viewMode = 'history';
      state.historyOpenedManually = true;
      state.historyDrawerOpen = true;
      notify(true);

      if (state.historyListStatus === 'idle' || state.historyListStatus === 'error') {
        await fetchHistoryList();
      }
      if (state.viewMode !== 'history') return;
      if (!state.selectedHistoryMeetingId && state.historyItems.length > 0) {
        await openHistoryMeetingById(state.historyItems[0]!.meetingId, true);
      }
    },

    toggleHistoryDrawer(open?: boolean): void {
      const next = open === undefined ? !state.historyDrawerOpen : open;
      if (state.historyDrawerOpen === next) return;
      state.historyDrawerOpen = next;
      notify(true);
    },

    async openRecentHistory(): Promise<void> {
      if (!client || state.hostStatus !== 'ready') return;
      state.viewMode = 'history';
      state.historyOpenedManually = true;
      state.historyDrawerOpen = false;
      notify(true);

      if (state.historyItems.length === 0) {
        await fetchHistoryList();
      }
      if (state.viewMode !== 'history') return;
      const target = state.historyItems[0];
      if (target) {
        await openHistoryMeetingById(target.meetingId, false);
      } else {
        state.historyDrawerOpen = true;
        notify(true);
      }
    },

    returnToCurrent(): void {
      state.viewMode = 'current';
      state.historyDrawerOpen = false;
      state.historyOpenedManually = false;
      state.decisionPackageOpen = false;
      state.decisionPackageTocOpen = false;
      state.decisionPackageRawSelected = false;
      if (state.panel?.state !== 'meeting') {
        state.userPinnedSetup = true;
      }
      notify(true);
    },

    async reloadHistoryList(): Promise<void> {
      if (
        state.viewMode === 'history' &&
        state.decisionPackageOpen &&
        state.selectedHistoryMeetingId &&
        state.selectedHistoryDetail?.meetingId === state.selectedHistoryMeetingId &&
        state.selectedHistoryDetail.closedAt !== null
      ) {
        await Promise.all([
          fetchHistoryList(),
          fetchDecisionPackage(state.selectedHistoryMeetingId, { preserveViewMode: true })
        ]);
        return;
      }
      invalidateDecisionPackageCache();
      await fetchHistoryList();
    },

    async loadMoreHistory(): Promise<void> {
      if (state.historyLoadingMore || state.historyNextCursor === null) return;
      await fetchHistoryList(state.historyNextCursor);
    },

    async selectHistoryMeeting(meetingId: string): Promise<void> {
      if (!meetingId) return;
      state.historyOpenedManually = true;
      await openHistoryMeetingById(meetingId, false);
    },

    async reloadSelectedHistory(): Promise<void> {
      if (!state.selectedHistoryMeetingId) return;
      await refreshSelectedHistoryAndPackage(state.selectedHistoryMeetingId);
    },

    async openDecisionPackage(): Promise<void> {
      if (!client || state.viewMode !== 'history') return;
      const meetingId = state.selectedHistoryMeetingId;
      const detail = state.selectedHistoryDetail;
      if (!meetingId || !detail || detail.meetingId !== meetingId || detail.closedAt === null) {
        return;
      }
      if (
        state.decisionPackageStatus === 'ready' &&
        state.decisionPackageMeetingId === meetingId &&
        state.decisionPackageResult !== null
      ) {
        state.decisionPackageOpen = true;
        state.decisionPackageTocOpen = false;
        state.decisionPackageRawSelected = false;
        notify(true);
        return;
      }
      await fetchDecisionPackage(meetingId);
    },

    async reloadDecisionPackage(): Promise<void> {
      if (!client || state.viewMode !== 'history') return;
      const meetingId = state.selectedHistoryMeetingId;
      const detail = state.selectedHistoryDetail;
      if (!meetingId || !detail || detail.meetingId !== meetingId || detail.closedAt === null) {
        return;
      }
      await fetchDecisionPackage(meetingId, { preserveViewMode: true });
    },

    closeDecisionPackage(): void {
      if (!state.decisionPackageOpen) return;
      state.decisionPackageOpen = false;
      state.decisionPackageTocOpen = false;
      state.decisionPackageRawSelected = false;
      notify(true);
    },

    toggleDecisionPackageToc(open?: boolean): void {
      const next = open === undefined ? !state.decisionPackageTocOpen : open;
      if (state.decisionPackageTocOpen === next) return;
      state.decisionPackageTocOpen = next;
      notify(true);
    },

    setDecisionPackageViewMode(mode: DecisionPackageViewMode): void {
      if (
        state.decisionPackageViewMode === mode &&
        !state.decisionPackageTocOpen &&
        !state.decisionPackageRawSelected
      ) {
        return;
      }
      state.decisionPackageViewMode = mode;
      state.decisionPackageTocOpen = false;
      state.decisionPackageRawSelected = false;
      notify(true);
    },

    setDecisionPackageRawSelected(selected: boolean): void {
      if (state.decisionPackageRawSelected === selected) return;
      state.decisionPackageRawSelected = selected;
      notify(true);
    },

    setMeetingTab(tab: MeetingViewTab): void {
      if (state.viewMode === 'history') {
        if (state.historyMeetingTab === tab && state.historyReaderStatementId === null) return;
        state.historyMeetingTab = tab;
        state.historyReaderStatementId = null;
        notify(true);
        return;
      }
      if (state.meetingTab === tab && state.readerStatementId === null) return;
      state.meetingTab = tab;
      state.readerStatementId = null;
      notify(true);
    },

    setVisualMode(mode: VisualGraphMode): void {
      if (state.visualMode === mode) return;
      state.visualMode = mode;
      notify(true);
    },

    replayCharge(): void {
      state.chargeEpoch += 1;
      notify(true);
    },

    selectRoundStep(roundKey: string): void {
      const isHistory = state.viewMode === 'history';
      if (roundKey === 'conclusion') {
        if (isHistory) {
          state.historyMeetingTab = 'conclusion';
          state.historyReaderStatementId = null;
        } else {
          state.meetingTab = 'conclusion';
          state.readerStatementId = null;
        }
        notify(true);
        return;
      }
      if (isHistory) {
        state.historyMeetingTab = 'discussion';
        state.historySelectedRoundKey = roundKey;
        state.historyStanceFilter = 'all';
        state.historyCandidateExpanded = false;
        state.historyReaderStatementId = null;
      } else {
        state.meetingTab = 'discussion';
        state.selectedRoundKey = roundKey;
        state.stanceFilter = 'all';
        state.candidateExpanded = false;
        state.readerStatementId = null;
      }
      notify(true);
    },

    toggleSeatFilter(seatId: string): void {
      if (state.viewMode === 'history') {
        state.historySeatFilterId = state.historySeatFilterId === seatId ? null : seatId;
        if (state.historySeatFilterId && state.historyMeetingTab === 'conclusion') {
          state.historyMeetingTab = 'discussion';
        }
        notify(true);
        return;
      }
      state.seatFilterId = state.seatFilterId === seatId ? null : seatId;
      if (state.seatFilterId && state.meetingTab === 'conclusion') {
        state.meetingTab = 'discussion';
      }
      notify(true);
    },

    clearSeatFilter(): void {
      if (state.viewMode === 'history') {
        if (state.historySeatFilterId === null) return;
        state.historySeatFilterId = null;
        notify(true);
        return;
      }
      if (state.seatFilterId === null) return;
      state.seatFilterId = null;
      notify(true);
    },

    setStanceFilter(filter: StanceFilterKind): void {
      if (state.viewMode === 'history') {
        if (state.historyStanceFilter === filter) return;
        state.historyStanceFilter = filter;
        notify(true);
        return;
      }
      if (state.stanceFilter === filter) return;
      state.stanceFilter = filter;
      notify(true);
    },

    toggleCandidateExpanded(): void {
      if (state.viewMode === 'history') {
        state.historyCandidateExpanded = !state.historyCandidateExpanded;
        notify(true);
        return;
      }
      state.candidateExpanded = !state.candidateExpanded;
      notify(true);
    },

    async openStatementReader(statementId: string, roundKey?: string): Promise<void> {
      if (!statementId) return;
      if (state.viewMode === 'history') {
        if (!state.selectedHistoryMeetingId) return;
        const listed = state.historyStatements.find((s) => s.statementId === statementId);
        const targetRoundKey =
          roundKey ??
          (listed && state.selectedHistoryDetail
            ? resolveStatementRoundKey(state.selectedHistoryDetail, state.historyStatements, listed)
            : undefined);
        if (targetRoundKey) {
          state.historySelectedRoundKey = targetRoundKey;
          state.historyMeetingTab = 'discussion';
        }
        state.historyReaderStatementId = statementId;
        state.historyExpandedStatements[statementId] = true;
        notify(true);
        const cached = state.historyStatementTexts[statementId];
        if (!cached || (cached.error && !cached.text)) {
          await fetchHistoryStatementPage(statementId);
        }
        return;
      }
      if (state.panel?.state !== 'meeting') return;
      const listed = state.statements.find((s) => s.statementId === statementId);
      const targetRoundKey =
        roundKey ??
        (listed ? resolveStatementRoundKey(state.panel, state.statements, listed) : undefined);
      if (targetRoundKey) {
        state.selectedRoundKey = targetRoundKey;
        state.meetingTab = 'discussion';
      }
      state.readerStatementId = statementId;
      state.expandedStatements[statementId] = true;
      notify(true);
      const cached = state.statementTexts[statementId];
      if (!cached || (cached.error && !cached.text)) {
        await fetchStatementPage(statementId);
      }
    },

    closeStatementReader(): void {
      if (state.viewMode === 'history') {
        if (state.historyReaderStatementId === null) return;
        state.historyReaderStatementId = null;
        notify(true);
        return;
      }
      if (state.readerStatementId === null) return;
      state.readerStatementId = null;
      notify(true);
    },

    async stepStatementReader(delta: number): Promise<void> {
      if (!Number.isInteger(delta) || delta === 0) return;
      const isHistory = state.viewMode === 'history';
      const panel = isHistory
        ? state.selectedHistoryDetail
        : state.panel?.state === 'meeting'
          ? state.panel
          : null;
      const currentId = isHistory ? state.historyReaderStatementId : state.readerStatementId;
      if (!panel || !currentId) return;
      const stmts = isHistory ? state.historyStatements : state.statements;
      const currentStmt = stmts.find((s) => s.statementId === currentId);
      if (!currentStmt) return;
      const siblingIds =
        currentStmt.kind === 'followup_answer'
          ? stmts.filter((s) => s.kind === 'followup_answer').map((s) => s.statementId)
          : getReadableStatementIdsForRound(
              panel,
              stmts,
              resolveStatementRoundKey(panel, stmts, currentStmt)
            );
      const idx = siblingIds.indexOf(currentId);
      const nextId = idx >= 0 ? siblingIds[idx + delta] : undefined;
      if (!nextId) return;
      if (isHistory) {
        state.historyReaderStatementId = nextId;
        state.historyExpandedStatements[nextId] = true;
        notify(true);
        const cached = state.historyStatementTexts[nextId];
        if (!cached || (cached.error && !cached.text)) {
          await fetchHistoryStatementPage(nextId);
        }
      } else {
        state.readerStatementId = nextId;
        state.expandedStatements[nextId] = true;
        notify(true);
        const cached = state.statementTexts[nextId];
        if (!cached || (cached.error && !cached.text)) {
          await fetchStatementPage(nextId);
        }
      }
    },

    async locateStatement(statementId: string): Promise<void> {
      if (state.viewMode === 'history') {
        if (!state.selectedHistoryMeetingId) return;
        const listed = state.historyStatements.find((s) => s.statementId === statementId);
        state.historyMeetingTab = 'discussion';
        if (listed && state.selectedHistoryDetail) {
          state.historySelectedRoundKey = resolveStatementRoundKey(
            state.selectedHistoryDetail,
            state.historyStatements,
            listed
          );
        }
        state.historySeatFilterId = null;
        state.historyStanceFilter = 'all';
        state.historyHighlightedStatementId = statementId;
        state.historyLocatedStatement = listed ? null : statementId;
        state.historyReaderStatementId = statementId;
        state.historyExpandedStatements[statementId] = true;
        notify(true);
        const cached = state.historyStatementTexts[statementId];
        if (!cached || cached.loading || (cached.error && !cached.text)) {
          await fetchHistoryStatementPage(statementId);
        }
        return;
      }
      if (state.panel?.state !== 'meeting') return;
      const listed = state.statements.find((s) => s.statementId === statementId);
      state.meetingTab = 'discussion';
      if (listed) {
        state.selectedRoundKey = resolveStatementRoundKey(state.panel, state.statements, listed);
      }
      state.seatFilterId = null;
      state.stanceFilter = 'all';
      state.highlightedStatementId = statementId;
      state.locatedStatement = listed ? null : statementId;
      state.readerStatementId = statementId;
      state.expandedStatements[statementId] = true;
      notify(true);
      const cached = state.statementTexts[statementId];
      if (!cached || cached.loading || (cached.error && !cached.text)) {
        await fetchStatementPage(statementId);
      }
    },

    dismissLocatedStatement(): void {
      if (state.viewMode === 'history') {
        if (!state.historyLocatedStatement) return;
        if (state.historyReaderStatementId === state.historyLocatedStatement) {
          state.historyReaderStatementId = null;
        }
        state.historyLocatedStatement = null;
        notify(true);
        return;
      }
      if (!state.locatedStatement) return;
      if (state.readerStatementId === state.locatedStatement) {
        state.readerStatementId = null;
      }
      state.locatedStatement = null;
      notify(true);
    },

    clearHighlight(): void {
      if (state.viewMode === 'history') {
        if (state.historyHighlightedStatementId === null) return;
        state.historyHighlightedStatementId = null;
        notify(false);
        return;
      }
      if (state.highlightedStatementId === null) return;
      state.highlightedStatementId = null;
      notify(false);
    },

    async openFollowupComposer(statementId: string): Promise<void> {
      if (
        state.viewMode !== 'current' ||
        state.panel?.state !== 'meeting' ||
        state.panel.phase === 'stopped'
      ) {
        return;
      }
      const panel = state.panel;
      const stmt = state.statements.find((s) => s.statementId === statementId)
        ?? state.statementTexts[statementId]?.statement;
      if (!stmt || stmt.inputVersion !== panel.inputVersion) {
        return;
      }

      if (state.followupDraft?.submitting || state.followupDraft?.submitError?.retrySameRequest) {
        state.followupDraft = { ...state.followupDraft, open: true };
        notify(true);
        return;
      }
      if (
        hasNonEmptyFollowupDraft(state.followupDraft) &&
        state.followupDraft!.scope.referenceStatementId !== statementId
      ) {
        state.followupDraft = {
          ...state.followupDraft!,
          open: true,
          pendingSwitchStatementId: statementId
        };
        notify(true);
        return;
      }

      if (
        state.followupDraft &&
        state.followupDraft.scope.referenceStatementId === statementId &&
        isFollowupDraftScopeMatching(
          state.followupDraft,
          panel.project.projectId,
          panel.meetingId,
          panel.inputVersion
        )
      ) {
        state.followupDraft = {
          ...state.followupDraft,
          open: true,
          pendingSwitchStatementId: null
        };
        notify(true);
        await checkDraftTargetCapability();
        return;
      }

      const defaultSeatId = selectDefaultFollowupTargetSeat(panel.configuration.seats, stmt.seatId);
      state.followupTargetCapability = null;
      state.followupDraft = createFollowupDraft(
        {
          projectId: panel.project.projectId,
          meetingId: panel.meetingId,
          inputVersion: panel.inputVersion,
          referenceStatementId: statementId
        },
        defaultSeatId
      );
      notify(true);
      await checkDraftTargetCapability();
    },

    async confirmSwitchFollowup(): Promise<void> {
      if (state.followupDraft?.submitting || state.followupDraft?.submitError?.retrySameRequest) return;
      const targetId = state.followupDraft?.pendingSwitchStatementId;
      if (!targetId || state.panel?.state !== 'meeting') return;
      const panel = state.panel;
      const stmt = state.statements.find((s) => s.statementId === targetId)
        ?? state.statementTexts[targetId]?.statement;
      if (!stmt) return;
      const defaultSeatId = selectDefaultFollowupTargetSeat(panel.configuration.seats, stmt.seatId);
      state.followupTargetCapability = null;
      state.followupDraft = createFollowupDraft(
        {
          projectId: panel.project.projectId,
          meetingId: panel.meetingId,
          inputVersion: panel.inputVersion,
          referenceStatementId: targetId
        },
        defaultSeatId
      );
      notify(true);
      await checkDraftTargetCapability();
    },

    cancelSwitchFollowup(): void {
      if (!state.followupDraft || !state.followupDraft.pendingSwitchStatementId) return;
      state.followupDraft = {
        ...state.followupDraft,
        pendingSwitchStatementId: null
      };
      notify(true);
    },

    collapseFollowupComposer(): void {
      if (!state.followupDraft || state.followupDraft.submitting) return;
      if (!hasNonEmptyFollowupDraft(state.followupDraft)) {
        state.followupDraft = null;
        state.followupTargetCapability = null;
        notify(true);
        return;
      }
      state.followupDraft = {
        ...state.followupDraft,
        open: false,
        pendingSwitchStatementId: null
      };
      notify(true);
    },

    async resumeFollowupDraft(): Promise<void> {
      if (!state.followupDraft) return;
      state.followupDraft = {
        ...state.followupDraft,
        open: true,
        pendingSwitchStatementId: null
      };
      notify(true);
      await checkDraftTargetCapability();
    },

    cancelFollowupComposer(): void {
      if (!state.followupDraft || state.followupDraft.submitting || state.followupDraft.submitError?.retrySameRequest) return;
      ++targetCapSeq;
      state.followupDraft = null;
      state.followupTargetCapability = null;
      notify(true);
    },

    async setFollowupTargetSeat(seatId: string): Promise<void> {
      if (!state.followupDraft || state.followupDraft.submitting || state.followupDraft.submitError?.retrySameRequest) return;
      if (state.panel?.state !== 'meeting') return;
      if (!state.panel.configuration.seats.some((s) => s.seatId === seatId)) return;
      state.followupDraft = {
        ...state.followupDraft,
        targetSeatId: seatId,
        submitError: null
      };
      state.followupTargetCapability = null;
      notify(true);
      await checkDraftTargetCapability();
    },

    setFollowupQuestion(rawValue: string): void {
      if (!state.followupDraft || state.followupDraft.submitting || state.followupDraft.submitError?.retrySameRequest) return;
      state.followupDraft = {
        ...state.followupDraft,
        question: rawValue,
        submitError: null
      };
      notify(false);
    },

    async submitFollowup(): Promise<boolean> {
      const draft = state.followupDraft;
      if (!client || !draft || draft.submitting) {
        return false;
      }
      if (state.viewMode !== 'current' || state.panel?.state !== 'meeting') {
        state.followupDraft = {
          ...draft,
          submitError: {
            code: 'meeting_closed',
            message: describeFollowupReason('meeting_closed'),
            retrySameRequest: false
          }
        };
        notify(true);
        return false;
      }

      const panel = state.panel;
      if (
        !isFollowupDraftScopeMatching(
          draft,
          panel.project.projectId,
          panel.meetingId,
          panel.inputVersion
        )
      ) {
        state.followupDraft = {
          ...draft,
          submitError: {
            code: 'input_version_stale',
            message: describeFollowupReason('input_version_stale'),
            retrySameRequest: false
          }
        };
        notify(true);
        return false;
      }

      if (draft.question.trim().length === 0) {
        state.followupDraft = {
          ...draft,
          submitError: {
            code: 'invalid_input',
            message: '请输入具体的追问内容。',
            retrySameRequest: false
          }
        };
        notify(true);
        return false;
      }

      if (draft.question.length > maxFollowupQuestion) {
        state.followupDraft = {
          ...draft,
          submitError: {
            code: 'invalid_input',
            message: `追问正文最多 ${maxFollowupQuestion} 个字符，请精简后再提交。`,
            retrySameRequest: false
          }
        };
        notify(true);
        return false;
      }

      if (!draft.submitError?.retrySameRequest && state.followupTargetCapability && !state.followupTargetCapability.enabled) {
        state.followupDraft = {
          ...draft,
          submitError: {
            code: state.followupTargetCapability.reason,
            message: describeFollowupReason(state.followupTargetCapability.reason),
            retrySameRequest: false
          }
        };
        notify(true);
        return false;
      }

      const payload = {
        meetingId: draft.scope.meetingId,
        inputVersion: draft.scope.inputVersion,
        referenceStatementId: draft.scope.referenceStatementId,
        targetSeatId: draft.targetSeatId,
        requestId: draft.requestId,
        question: draft.question
      };

      state.followupDraft = {
        ...draft,
        submitting: true,
        submitError: null
      };
      notify(true);

      const res = await client.submitFollowup(payload);

      if (!state.followupDraft || state.followupDraft.requestId !== payload.requestId) {
        return false;
      }

      if (!res.ok) {
        const isUnknown =
          res.error.code === 'transport_error' ||
          res.error.code === 'receipt_pending' ||
          res.error.code === 'followup_timeout';
        state.followupDraft = {
          ...state.followupDraft,
          submitting: false,
          submitError: {
            code: res.error.code,
            message: describeFollowupReason(res.error.code, res.error.message),
            retrySameRequest: isUnknown
          }
        };
        notify(true);
        return false;
      }

      // 仅在服务端明确持久化成功后才清草稿，并将原文缓存供队列卡片立即展示
      state.followupDetails[res.value.requestId] = {
        question: payload.question,
        loading: false,
        error: null
      };
      state.followupDraft = null;
      state.followupTargetCapability = null;
      notify(true);

      await fetchFollowupsWindow(payload.meetingId);
      return true;
    },

    async reloadFollowups(): Promise<void> {
      if (state.viewMode === 'history') {
        if (state.selectedHistoryMeetingId) {
          await fetchHistoryFollowupsWindow(state.selectedHistoryMeetingId);
        }
        return;
      }
      if (state.panel?.state !== 'meeting') return;
      await fetchFollowupsWindow(state.panel.meetingId);
    },

    async loadMoreFollowups(): Promise<void> {
      if (state.viewMode === 'history') {
        if (
          !state.selectedHistoryMeetingId ||
          state.historyFollowupsLoadingMore ||
          state.historyFollowupsNextCursor === null
        ) {
          return;
        }
        await fetchHistoryFollowupsWindow(
          state.selectedHistoryMeetingId,
          state.historyFollowupsNextCursor
        );
        return;
      }
      if (
        state.panel?.state !== 'meeting' ||
        state.followupsLoadingMore ||
        state.followupsNextCursor === null
      ) {
        return;
      }
      await fetchFollowupsWindow(state.panel.meetingId, state.followupsNextCursor);
    },

    async handlePanelChanged(payload: PanelChangedPayload): Promise<void> {
      if (!client) return;
      if (state.integration.busy === 'applying' || state.integration.busy === 'removing') {
        return;
      }
      const currentProjectId = state.panel?.project.projectId ?? state.configProject?.projectId;
      if (currentProjectId && payload.projectId !== currentProjectId) {
        return;
      }
      await fetchAuthoritativeState('event_sync');
    },

    subscribeEvents(): OrcaDisposable {
      if (!client) {
        return { dispose() {} };
      }
      return client.subscribePanelChanged((payload) => {
        if (state.integration.busy === 'applying' || state.integration.busy === 'removing') {
          return;
        }
        const currentProjectId = state.panel?.project.projectId ?? state.configProject?.projectId;
        if (currentProjectId && payload.projectId !== currentProjectId) {
          return;
        }
        void fetchAuthoritativeState('event_sync').catch(() => {});
      });
    },

    toggleDiagnostics(): void {
      state.diagnosticsOpen = !state.diagnosticsOpen;
      notify(true);
    },

    toggleAgentPicker(open?: boolean): void {
      const next = open === undefined ? !state.agentPickerOpen : open;
      state.agentPickerOpen = next;
      notify(true);
    },

    toggleSeatEditor(seatId: string): void {
      state.expandedSeatId = state.expandedSeatId === seatId ? null : seatId;
      notify(true);
    },

    setTopic(rawValue: string): void {
      state.draft.topic = rawValue;
      state.dirty = computeDirty(state);
      state.saveError = clearFieldErrorsMatching(state.saveError, (f) => f === 'topic');
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(false);
    },

    setConstraints(rawValue: string): void {
      state.draft.constraints = rawValue;
      state.dirty = computeDirty(state);
      state.saveError = clearFieldErrorsMatching(state.saveError, (f) => f === 'constraints');
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(false);
    },

    setMaxDiscussionRounds(rawValue: string): void {
      state.maxRoundsInput = rawValue;
      const parsed = parseDiscussionRoundLimitInput(rawValue);
      if (parsed.ok) {
        state.draft.maxDiscussionRounds = parsed.value;
        state.maxRoundsError = null;
      } else {
        state.maxRoundsError = parsed.message;
      }
      state.dirty = computeDirty(state);
      state.saveError = clearFieldErrorsMatching(
        state.saveError,
        (f) => f === 'maxDiscussionRounds'
      );
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(false);
    },

    addSeatFromAgent(agentId: AgentKind): PreparationSeat | null {
      if (state.catalogStatus !== 'ready') return null;
      const catalogAgent = resolveCatalogAgent(state.availableAgents, agentId);
      if (!catalogAgent) return null;
      if (state.draft.seats.length >= 12) return null;

      const seatId = generateStableSeatId(
        catalogAgent.id,
        state.draft.seats.map((s) => s.seatId)
      );
      const displayName = generateDefaultSeatName(
        catalogAgent.name,
        state.draft.seats.map((s) => s.displayName)
      );
      const newSeat: PreparationSeat = {
        seatId,
        displayName,
        agent: catalogAgent.id,
        role: DEFAULT_ROLE_PRESET.roleText
      };
      state.draft.seats.push(newSeat);
      if (state.draft.seats.length >= 12) {
        state.agentPickerOpen = false;
      }
      state.dirty = computeDirty(state);
      state.saveError = clearFieldErrorsMatching(state.saveError, (f) => f === 'seats');
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(true);
      return newSeat;
    },

    removeSeat(index: number): void {
      const removed = state.draft.seats[index];
      if (!removed) return;
      state.draft.seats.splice(index, 1);
      delete state.customRoleSeatIds[removed.seatId];
      if (state.expandedSeatId === removed.seatId) {
        state.expandedSeatId = null;
      }
      state.dirty = computeDirty(state);
      state.saveError = clearFieldErrorsMatching(
        state.saveError,
        (f) => f === 'seats' || f.startsWith('seats[')
      );
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(true);
    },

    setSeatField(index: number, field: SeatEditableField, rawValue: string): void {
      const seat = state.draft.seats[index];
      if (!seat) return;
      if (field === 'agent') {
        if (!rawValue.trim()) return;
        seat.agent = rawValue;
      } else {
        seat[field] = rawValue;
        if (field === 'role' && detectRolePreset(rawValue) === 'custom') {
          state.customRoleSeatIds[seat.seatId] = true;
        }
      }
      state.dirty = computeDirty(state);
      const exactKey = `seats[${index}].${field}`;
      state.saveError = clearFieldErrorsMatching(state.saveError, (f) => f === exactKey);
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(field === 'agent');
    },

    selectSeatRolePreset(index: number, presetId: RolePresetSelection): void {
      const seat = state.draft.seats[index];
      if (!seat) return;
      if (presetId === 'custom') {
        state.customRoleSeatIds[seat.seatId] = true;
        notify(true);
        return;
      }
      const preset = getRolePresetById(presetId);
      if (!preset) return;
      delete state.customRoleSeatIds[seat.seatId];
      seat.role = preset.roleText;
      state.dirty = computeDirty(state);
      state.saveError = clearFieldErrorsMatching(
        state.saveError,
        (f) => f === `seats[${index}].role`
      );
      if (state.saveStatus === 'saved' || (state.saveStatus === 'error' && !state.saveError)) {
        state.saveStatus = 'idle';
      }
      notify(true);
    },

    discardLocalEdits(): void {
      state.draft = cloneConfiguration(state.savedConfiguration);
      state.maxRoundsInput = String(
        state.savedConfiguration?.maxDiscussionRounds ?? defaultMaxDiscussionRounds
      );
      state.maxRoundsError = null;
      state.dirty = false;
      state.agentPickerOpen = false;
      state.customRoleSeatIds = {};
      if (
        state.expandedSeatId &&
        !state.draft.seats.some((seat) => seat.seatId === state.expandedSeatId)
      ) {
        state.expandedSeatId = null;
      }
      state.remoteConfigNotice = null;
      state.saveError = null;
      state.saveStatus = 'idle';
      notify(true);
    },

    async save(): Promise<boolean> {
      if (
        !client ||
        state.hostStatus !== 'ready' ||
        !state.configProject ||
        state.configRevision === null
      ) {
        return false;
      }
      if (state.saveStatus === 'saving') {
        return false;
      }

      const parsedRounds = parseDiscussionRoundLimitInput(state.maxRoundsInput);
      if (!parsedRounds.ok) {
        state.maxRoundsError = parsedRounds.message;
        state.dirty = true;
        state.saveStatus = 'error';
        state.saveError = {
          code: 'invalid_input',
          message: '请按标红提示修正后再保存。',
          fields: [
            {
              field: 'maxDiscussionRounds',
              code: 'invalid',
              message: parsedRounds.message
            }
          ]
        };
        notify(true);
        return false;
      }

      const payloadConfig: PreparationConfiguration = {
        ...cloneConfiguration(state.draft),
        maxDiscussionRounds: parsedRounds.value
      };
      const input: SaveConfigurationInput = {
        project: {
          hostId: state.configProject.hostId,
          projectId: state.configProject.projectId,
          workspaceId: state.configProject.workspaceId
        },
        expectedRevision: state.configRevision,
        configuration: payloadConfig
      };

      const seq = ++saveSeq;
      state.saveStatus = 'saving';
      state.saveError = null;
      notify(true);

      const res = await client.saveConfiguration(input);

      if (seq !== saveSeq) {
        return false;
      }

      if (!res.ok) {
        state.saveStatus = 'error';
        state.saveError = res.error;
        const errSeatIndices = getSeatErrorIndices(res.error.fields);
        if (errSeatIndices.length > 0) {
          const targetSeat = state.draft.seats[errSeatIndices[0]!];
          if (targetSeat) {
            state.expandedSeatId = targetSeat.seatId;
          }
        }
        notify(true);
        return false;
      }

      state.configRevision = res.value.revision;
      state.draft.maxDiscussionRounds = parsedRounds.value;
      state.maxRoundsInput = String(parsedRounds.value);
      state.maxRoundsError = null;
      state.savedConfiguration = cloneConfiguration(payloadConfig);
      state.dirty = computeDirty(state);
      if (!state.remoteConfigNotice || state.remoteConfigNotice.revision <= res.value.revision) {
        state.remoteConfigNotice = null;
      }
      state.saveStatus = 'saved';
      state.saveError = null;
      notify(true);
      return true;
    },

    async planInstallIntegration(): Promise<boolean> {
      return await integrationCoordinator.planInstall();
    },

    async applyInstallIntegration(): Promise<boolean> {
      return await integrationCoordinator.applyInstall();
    },

    async planRemoveIntegration(): Promise<boolean> {
      return await integrationCoordinator.planRemove();
    },

    async applyRemoveIntegration(): Promise<boolean> {
      return await integrationCoordinator.applyRemove();
    },

    cancelIntegrationPlan(): void {
      integrationCoordinator.cancelPlan();
    },

    dismissIntegrationRemoval(): void {
      integrationCoordinator.dismissRemoval();
    },

    toggleIntegrationFullPaths(): void {
      integrationCoordinator.toggleShowFullPaths();
    }
  };
}

function renderIcon(name: string, cls = ''): string {
  return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function renderAgentBadge(agentId: string, label: string, compact = false): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge${compact ? ' is-sm' : ''}" aria-hidden="true" title="${escapeHtml(label)}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

function renderFieldErrorText(fields: readonly FieldError[] | undefined, fieldKey: string): string {
  const matched = getFieldErrorsFor(fields, fieldKey);
  if (matched.length === 0) return '';
  return matched
    .map((err) => `<span class="field-error-msg" role="alert">${escapeHtml(err.message)}</span>`)
    .join('');
}

function renderDiagnosticsDrawer(
  state: Readonly<PluginPanelState>,
  nowMs?: number
): string {
  if (!state.diagnosticsOpen) return '';

  const rows: string[] = [];
  if (state.configProject) {
    rows.push(`<dt>项目</dt><dd><code>${escapeHtml(state.configProject.projectId)}</code></dd>`);
    rows.push(`<dt>工作区</dt><dd><code>${escapeHtml(state.configProject.workspaceId)}</code></dd>`);
  }
  if (state.configRevision !== null) {
    rows.push(`<dt>配置版本</dt><dd><code>v${state.configRevision}</code></dd>`);
  }
  if (state.panel) {
    const panelStateDesc =
      state.panel.state === 'unbound'
        ? `unbound (${state.panel.reason})`
        : state.panel.state === 'empty'
          ? `empty (binding: ${state.panel.binding})`
          : `meeting (${state.panel.phase}, binding: ${state.panel.binding})`;
    rows.push(`<dt>面板状态</dt><dd><code>${escapeHtml(panelStateDesc)}</code></dd>`);
    if (state.panel.state === 'meeting') {
      rows.push(`<dt>会议 ID</dt><dd><code>${escapeHtml(state.panel.meetingId)}</code></dd>`);
      rows.push(
        `<dt>会议版本</dt><dd><code>input v${state.panel.inputVersion} / config v${state.panel.configurationRevision}</code></dd>`
      );
      rows.push(
        `<dt>进度计数</dt><dd><code>dispatched=${state.panel.dispatchedCount}, answered=${state.panel.answeredCount}</code></dd>`
      );
      if (state.panel.configuration.maxDiscussionRounds !== undefined) {
        rows.push(
          `<dt>轮数上限</dt><dd><code>maxDiscussionRounds=${state.panel.configuration.maxDiscussionRounds}</code></dd>`
        );
      }
      if (state.panel.budget) {
        rows.push(
          `<dt>首轮预算</dt><dd><code>reserved=${state.panel.budget.reservedCount}/${state.panel.budget.callLimit}, concurrency=${state.panel.budget.concurrencyLimit}</code></dd>`
        );
      }
      if (state.panel.discussion) {
        const d = state.panel.discussion;
        const roundBudgetLimit = getDiscussionRoundBudgetLimit(d);
        rows.push(
          `<dt>交叉轮次</dt><dd><code>round=${d.roundNumber} (${escapeHtml(d.roundId)}), candidate=${escapeHtml(d.candidate.candidateId)}#r${d.candidate.revision}, budget=${d.reservedCount}/${roundBudgetLimit} (alloc=${d.allocatedCallLimit ?? 0}, add=${d.additionalCallLimit})</code></dd>`
        );
      }
      if (state.panel.conclusion) {
        const c = state.panel.conclusion;
        rows.push(
          `<dt>收口结果</dt><dd><code>outcome=${c.outcome}, candidate=${escapeHtml(c.candidateId)}#r${c.candidateRevision}, statements=${c.statementIds.length}</code></dd>`
        );
      }
      if (state.followups.length > 0 || state.followupDraft) {
        const pendingCount = state.followups.filter(isActivePendingFollowup).length;
        rows.push(
          `<dt>定向追问</dt><dd><code>total=${state.followups.length}, pending=${pendingCount}${
            state.followupDraft ? `, draftReq=${escapeHtml(state.followupDraft.requestId)}` : ''
          }</code></dd>`
        );
      }
      if (state.panel.seatProgress.length > 0) {
        rows.push(
          `<dt>席位原态</dt><dd><code>${escapeHtml(
            state.panel.seatProgress.map((s) => `${s.seatId}:${s.status}`).join(', ')
          )}</code></dd>`
        );
      }
    }
  }
  rows.push(
    `<dt>历史列表</dt><dd><code>${escapeHtml(state.historyListStatus)} (${state.historyItems.length}${
      state.historyNextCursor ? '+' : ''
    })</code></dd>`
  );
  if (state.viewMode === 'history' && state.selectedHistoryMeetingId) {
    rows.push(
      `<dt>回看会议</dt><dd><code>${escapeHtml(state.selectedHistoryMeetingId)}${
        state.selectedHistoryDetail
          ? ` (${state.selectedHistoryDetail.phase}, closedAt=${String(state.selectedHistoryDetail.closedAt)})`
          : ''
      }</code></dd>`
    );
  }
  rows.push(
    `<dt>Agent 目录</dt><dd><code>${escapeHtml(state.catalogStatus)}${
      state.catalogStatus === 'ready' ? ` (${state.availableAgents.length})` : ''
    }</code></dd>`
  );
  if (state.integration.status) {
    rows.push(
      `<dt>应用级接入</dt><dd><code>${escapeHtml(state.integration.status.state)} (${escapeHtml(
        state.integration.status.mode
      )})</code></dd>`
    );
  }
  rows.push(`<dt>共享合同</dt><dd><code>v${contractVersion}</code></dd>`);

  const integrationSettingsHtml =
    state.hostStatus === 'ready'
      ? renderIntegrationSettingsSection({ integration: state.integration, nowMs })
      : '';

  return `<section class="diagnostics-drawer" id="diagnostics-drawer" aria-label="设置与诊断信息">
    <div class="diagnostics-head">
      <span>设置与诊断</span>
      <button type="button" class="orca-icon-btn" data-action="toggle-diagnostics" aria-label="关闭设置与诊断">
        ${renderIcon('close')}
      </button>
    </div>
    <dl class="kv-grid">${rows.join('')}</dl>
    ${integrationSettingsHtml}
  </section>`;
}

function renderNoHostBody(): string {
  return `<div class="plugin-state-view">
    <section class="orca-callout is-warn" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>请在 Orca 中打开此插件</span></div>
      <p>当前未检测到 Orca 宿主环境，无法读取项目状态与可用 Agent。</p>
    </section>
  </div>`;
}

function renderLoadingBody(): string {
  return `<div class="plugin-state-view">
    <section class="orca-callout is-info" role="status" aria-live="polite">
      <div class="callout-title">${renderIcon('refra')}<span>正在读取 Refra 配置…</span></div>
      <p>正在连接当前工作区并加载可用 Agent。</p>
    </section>
  </div>`;
}

function renderErrorBody(
  error: ClientError,
  hasLocalDraft: boolean,
  state?: Readonly<PluginPanelState>
): string {
  const nextStep = describeFailureNextStep(error.code);
  const removalReceiptHtml =
    state?.integration.lastRemoval ? renderRemovalReceipt(state.integration.lastRemoval) : '';
  const extraDetail =
    error.code === 'integration_unavailable' &&
    state?.integration.status?.detail &&
    state.integration.status.detail !== error.message
      ? `<p class="integration-backend-detail">${escapeHtml(state.integration.status.detail)}</p>`
      : '';
  return `<div class="plugin-state-view">
    ${removalReceiptHtml}
    <section class="orca-callout is-error" role="alert">
      <div class="callout-title">${renderIcon('alert')}<span>读取失败</span></div>
      <p>${escapeHtml(error.message)}</p>
      ${extraDetail}
      <p class="callout-note">${escapeHtml(nextStep)}${hasLocalDraft ? '（未保存的本地内容已保留）' : ''}</p>
      <div class="callout-actions">
        <button type="button" class="orca-btn orca-btn-outline" data-action="reload">
          ${renderIcon('refresh')}<span>重试</span>
        </button>
      </div>
    </section>
  </div>`;
}

function renderWorkspaceStrip(state: Readonly<PluginPanelState>): string {
  if (!state.configProject) return '';
  const hasSaved = state.savedConfiguration !== null;
  const badgeText = state.dirty ? '未保存更改' : hasSaved ? '已保存' : '尚未保存';
  return `<section class="workspace-strip" aria-label="当前工作区">
    <strong class="workspace-name">${escapeHtml(state.configProject.workspaceName)}</strong>
    <span class="dirty-badge ${state.dirty ? 'is-dirty' : ''}" id="dirty-indicator">${badgeText}</span>
  </section>`;
}

function renderRemoteSyncBanner(notice: RemoteConfigNotice | null): string {
  if (!notice) return '';
  const detail = notice.projectChanged
    ? '工作区已切换，本地草稿暂未覆盖；请重新读取以对齐当前项目。'
    : '配置已在外部更新，本地草稿已保留；请重新读取后再决定是否保存。';
  return `<section class="orca-callout is-warn" id="remote-sync-banner" role="status">
    <div class="callout-title">${renderIcon('alert')}<span>配置已变更</span></div>
    <p>${escapeHtml(detail)}</p>
    <div class="callout-actions">
      <button type="button" class="orca-btn orca-btn-outline" data-action="reload">
        ${renderIcon('refresh')}<span>重新读取</span>
      </button>
    </div>
  </section>`;
}

function renderStatusNotice(state: Readonly<PluginPanelState>): string {
  const panel = state.panel;
  if (!panel) return '';

  if (panel.state === 'unbound') {
    if (panel.reason === 'host_binding_expired') {
      return `<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>原主持会话已过期</span></div>
        <p>原终端主持会话已失效，系统不会静默沿用旧会话。请在原终端重新确认后再刷新。</p>
      </section>`;
    }
    if (panel.reason === 'host_binding_unverified') {
      return `<section class="orca-callout is-warn" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>原主持状态待核验</span></div>
        <p>暂时无法确认原终端主持状态，请在原终端核对后再刷新。</p>
      </section>`;
    }
    return `<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${renderIcon('refra')}<span>等待原主持发起会议</span></div>
      <p>保存配置后，在原主持对话中确认开会。</p>
    </section>`;
  }

  if (panel.state === 'empty') {
    return `<section class="waiting-strip" role="status">
      <div class="waiting-strip-title">${renderIcon('refra')}<span>等待原主持发起会议</span></div>
      <p>保存配置后，在原主持对话中确认开会。</p>
    </section>`;
  }

  return '';
}

function renderAgentPicker(state: Readonly<PluginPanelState>): string {
  if (!state.agentPickerOpen) return '';

  if (state.catalogStatus === 'loading') {
    return `<div class="agent-picker" id="agent-picker" role="region" aria-label="选择 Agent">
      <div class="agent-picker-head">
        <span>选择要加入会议的 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${renderIcon('close')}</button>
      </div>
      <p class="picker-status-text">正在读取 Orca 可用 Agent…</p>
    </div>`;
  }

  if (state.catalogStatus === 'error') {
    return `<div class="agent-picker is-error" id="agent-picker" role="alert">
      <div class="agent-picker-head">
        <span>无法读取可用 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${renderIcon('close')}</button>
      </div>
      <p class="picker-status-text">${escapeHtml(
        state.catalogError?.message ?? '暂时无法获取 Orca 可用 Agent 列表。'
      )}</p>
      <div class="picker-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
          ${renderIcon('refresh')}<span>重试加载</span>
        </button>
      </div>
    </div>`;
  }

  if (state.availableAgents.length === 0) {
    return `<div class="agent-picker" id="agent-picker" role="status">
      <div class="agent-picker-head">
        <span>选择要加入会议的 Agent</span>
        <button type="button" class="orca-icon-btn" data-action="close-agent-picker" aria-label="关闭选择列表">${renderIcon('close')}</button>
      </div>
      <p class="picker-status-text">当前 Orca 未提供可用 Agent，请先在 Orca 中启用或配置 Agent 后重试。</p>
      <div class="picker-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
          ${renderIcon('refresh')}<span>重新检查</span>
        </button>
      </div>
    </div>`;
  }

  const seatCountByAgent = new Map<string, number>();
  for (const seat of state.draft.seats) {
    seatCountByAgent.set(seat.agent, (seatCountByAgent.get(seat.agent) ?? 0) + 1);
  }

  return `<div class="agent-picker" id="agent-picker" role="region" aria-label="选择 Agent">
    <div class="agent-picker-head">
      <span>点选可连续添加多席位（Esc 收起）</span>
      <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="close-agent-picker" aria-label="关闭选择列表">完成</button>
    </div>
    <div class="agent-picker-grid">
      ${state.availableAgents
        .map((agent) => {
          const addedCount = seatCountByAgent.get(agent.id) ?? 0;
          const trailingHtml =
            addedCount > 0
              ? `<span class="agent-count-pill" aria-label="已添加 ${addedCount} 席">${addedCount}</span>`
              : agent.default
                ? '<span class="agent-default-tag">默认</span>'
                : '';
          return `<button type="button" class="agent-option-btn" data-action="pick-agent" data-agent-id="${escapeHtml(agent.id)}">
            ${renderAgentBadge(agent.id, agent.name)}
            <span class="agent-option-name">${escapeHtml(agent.name)}</span>
            ${trailingHtml}
          </button>`;
        })
        .join('')}
    </div>
  </div>`;
}

function renderSeatRow(
  state: Readonly<PluginPanelState>,
  seat: PreparationSeat,
  index: number
): string {
  const fields = state.saveError?.fields;
  const displayNameKey = `seats[${index}].displayName`;
  const agentKey = `seats[${index}].agent`;
  const roleKey = `seats[${index}].role`;
  const displayNameErr = renderFieldErrorText(fields, displayNameKey);
  const agentErr = renderFieldErrorText(fields, agentKey);
  const roleErr = renderFieldErrorText(fields, roleKey);
  const hasAnyError = Boolean(displayNameErr || agentErr || roleErr);

  const isSaving = state.saveStatus === 'saving';
  const isExpanded = state.expandedSeatId === seat.seatId || hasAnyError;

  const catalogAgent = resolveCatalogAgent(state.availableAgents, seat.agent);
  const agentLabel = catalogAgent ? catalogAgent.name : seat.agent;
  const agentUnavailable =
    state.catalogStatus === 'ready' && catalogAgent === undefined;

  const roleSummary = formatSeatRoleSummary(seat.role);
  const activePreset: RolePresetSelection = state.customRoleSeatIds[seat.seatId]
    ? 'custom'
    : roleSummary.presetId;
  const showRoleTextarea = activePreset === 'custom' || Boolean(roleErr);
  const showAgentTag = seat.displayName.trim() !== '' && seat.displayName.trim() !== agentLabel;

  const agentOptionsHtml = [
    ...(agentUnavailable || state.catalogStatus !== 'ready'
      ? [
          `<option value="${escapeHtml(seat.agent)}" selected>${escapeHtml(agentLabel)}${
            agentUnavailable ? '（当前不可用）' : ''
          }</option>`
        ]
      : []),
    ...state.availableAgents.map(
      (opt) =>
        `<option value="${escapeHtml(opt.id)}" ${seat.agent === opt.id ? 'selected' : ''}>${escapeHtml(
          opt.name
        )}${opt.default ? ' · 默认' : ''}</option>`
    )
  ].join('');

  const editorHtml = isExpanded
    ? `<div class="seat-editor" data-seat-editor="${escapeHtml(seat.seatId)}">
        <div class="seat-editor-row">
          <label class="seat-field">
            <span>席位名称</span>
            <input class="orca-input ${displayNameErr ? 'is-invalid' : ''}" type="text" data-seat-index="${index}" data-seat-field="displayName" name="${displayNameKey}" value="${escapeHtml(seat.displayName)}" placeholder="输入席位名称" aria-invalid="${String(Boolean(displayNameErr))}" ${isSaving ? 'disabled' : ''}>
            <span class="field-error-slot" data-error-for="${displayNameKey}">${displayNameErr}</span>
          </label>
          <label class="seat-field">
            <span>Agent</span>
            <select class="orca-select ${agentErr ? 'is-invalid' : ''}" data-seat-index="${index}" data-seat-field="agent" name="${agentKey}" aria-invalid="${String(Boolean(agentErr))}" ${isSaving ? 'disabled' : ''}>
              ${agentOptionsHtml}
            </select>
            <span class="field-error-slot" data-error-for="${agentKey}">${agentErr}</span>
          </label>
        </div>

        <div class="seat-role-picker">
          <span class="seat-field-label">职责角色</span>
          <div class="role-chip-group" role="group" aria-label="职责预设">
            ${ROLE_PRESETS.map(
              (preset) => `<button type="button" class="role-chip ${
                activePreset === preset.id ? 'is-active' : ''
              }" data-action="select-role-preset" data-seat-index="${index}" data-preset-id="${preset.id}" aria-pressed="${String(
                activePreset === preset.id
              )}" ${isSaving ? 'disabled' : ''}>${escapeHtml(preset.label)}</button>`
            ).join('')}
            <button type="button" class="role-chip ${
              activePreset === 'custom' ? 'is-active' : ''
            }" data-action="select-role-preset" data-seat-index="${index}" data-preset-id="custom" aria-pressed="${String(
              activePreset === 'custom'
            )}" ${isSaving ? 'disabled' : ''}>自定义</button>
          </div>
          ${
            showRoleTextarea
              ? `<textarea class="orca-textarea seat-role-textarea ${roleErr ? 'is-invalid' : ''}" data-seat-index="${index}" data-seat-field="role" name="${roleKey}" rows="2" placeholder="描述该席位的审查视角或分工职责" aria-label="自定义职责说明" aria-invalid="${String(
                  Boolean(roleErr)
                )}" ${isSaving ? 'disabled' : ''}>${escapeHtml(seat.role)}</textarea>`
              : `<p class="role-preset-preview">${escapeHtml(seat.role)}</p>`
          }
          <span class="field-error-slot" data-error-for="${roleKey}">${roleErr}</span>
        </div>

        <div class="seat-editor-foot">
          <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="toggle-seat-editor" data-seat-id="${escapeHtml(seat.seatId)}">
            ${renderIcon('check')}<span>收起</span>
          </button>
        </div>
      </div>`
    : '';

  return `<div class="seat-item ${isExpanded ? 'is-expanded' : ''} ${
    hasAnyError ? 'has-error' : ''
  }" data-seat-id="${escapeHtml(seat.seatId)}" data-seat-index="${index}">
    <div class="seat-row-main">
      <button type="button" class="seat-row-trigger" data-action="toggle-seat-editor" data-seat-id="${escapeHtml(
        seat.seatId
      )}" aria-label="${isExpanded ? '收起席位编辑' : '编辑席位'} ${escapeHtml(
        seat.displayName || agentLabel
      )}" title="${isExpanded ? '收起编辑' : '点击编辑名称与角色'}" aria-expanded="${String(
        isExpanded
      )}" ${isSaving ? 'disabled' : ''}>
        <div class="seat-row-identity">
          ${renderAgentBadge(seat.agent, agentLabel)}
          <div class="seat-row-text">
            <div class="seat-row-title-line">
              <span class="seat-row-name">${escapeHtml(seat.displayName || agentLabel)}</span>
              <span class="seat-role-badge ${
                roleSummary.presetId === 'custom' ? 'is-custom' : ''
              }">${escapeHtml(roleSummary.badgeLabel)}</span>
              ${
                agentUnavailable
                  ? '<span class="seat-warn-badge">当前不可用</span>'
                  : ''
              }
            </div>
            ${
              showAgentTag || roleSummary.previewText
                ? `<div class="seat-row-sub">${
                    showAgentTag ? `<span>${escapeHtml(agentLabel)}</span>` : ''
                  }${
                    showAgentTag && roleSummary.previewText ? '<span class="stat-sep">·</span>' : ''
                  }${
                    roleSummary.previewText
                      ? `<span class="seat-role-snippet">${escapeHtml(roleSummary.previewText)}</span>`
                      : ''
                  }</div>`
                : ''
            }
          </div>
        </div>
        ${renderIcon('chevron', `seat-row-chevron ${isExpanded ? 'is-rotated' : ''}`)}
      </button>
      <div class="seat-trash-wrap">
        <button type="button" class="orca-icon-btn is-danger" data-action="remove-seat" data-seat-index="${index}" aria-label="删除席位 ${escapeHtml(
          seat.displayName || agentLabel
        )}" title="删除席位" ${isSaving ? 'disabled' : ''}>
          ${renderIcon('trash')}
        </button>
      </div>
    </div>
    ${editorHtml}
  </div>`;
}

function renderConfigurationForm(state: Readonly<PluginPanelState>): string {
  const fields = state.saveError?.fields;
  const topicErrors = renderFieldErrorText(fields, 'topic');
  const constraintsErrors = renderFieldErrorText(fields, 'constraints');
  const serverRoundErrors = renderFieldErrorText(fields, 'maxDiscussionRounds');
  const roundErrors =
    serverRoundErrors ||
    (state.maxRoundsError
      ? `<span class="field-error-msg" role="alert">${escapeHtml(state.maxRoundsError)}</span>`
      : '');
  const seatsListErrors = renderFieldErrorText(fields, 'seats');
  const isSaving = state.saveStatus === 'saving';
  const showConflictReload =
    state.saveError?.code === 'revision_conflict' ||
    state.saveError?.code === 'project_changed' ||
    state.saveError?.code === 'transport_error' ||
    state.saveError?.code === 'receipt_pending';
  const showCatalogRetry = state.saveError?.code === 'agent_catalog_unavailable';

  const feedbackHtml =
    state.saveStatus === 'error' && state.saveError
      ? `<div class="orca-callout is-error" id="save-error-banner" role="alert">
          <div class="callout-title">${renderIcon('alert')}<span>保存失败</span></div>
          <p>${escapeHtml(state.saveError.message)}</p>
          <p class="callout-note">${escapeHtml(describeFailureNextStep(state.saveError.code))}</p>
          ${
            showConflictReload
              ? `<div class="callout-actions">
                  <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload">
                    ${renderIcon('refresh')}<span>重新读取</span>
                  </button>
                </div>`
              : showCatalogRetry
                ? `<div class="callout-actions">
                    <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
                      ${renderIcon('refresh')}<span>重试加载 Agent 目录</span>
                    </button>
                  </div>`
                : ''
          }
        </div>`
      : '';

  const catalogInlineAlert =
    state.catalogStatus === 'error' && !state.agentPickerOpen
      ? `<div class="catalog-inline-alert" role="alert">
          <span>${renderIcon('alert')}<span>可用 Agent 目录加载失败</span></span>
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="reload-catalog">
            ${renderIcon('refresh')}<span>重试</span>
          </button>
        </div>`
      : '';

  const seatsHtml =
    state.draft.seats.length === 0
      ? `<div class="empty-seats-box">
          <p>还没有会议席位，点击“添加席位”选择 Orca 可用 Agent。</p>
        </div>`
      : `<div class="seat-list">${state.draft.seats
          .map((seat, index) => renderSeatRow(state, seat, index))
          .join('')}</div>`;

  const constraintsOpen = state.draft.constraints.length > 0 || Boolean(constraintsErrors);

  return `<form class="setup-form" id="config-form" novalidate>
    ${feedbackHtml}

    <div class="field-group">
      <label class="field-label" for="config-topic">议题</label>
      <textarea class="orca-textarea ${topicErrors ? 'is-invalid' : ''}" id="config-topic" name="topic" rows="2" placeholder="输入本次会议要讨论的问题" aria-invalid="${String(Boolean(topicErrors))}" ${isSaving ? 'disabled' : ''}>${escapeHtml(state.draft.topic)}</textarea>
      <span class="field-error-slot" data-error-for="topic">${topicErrors}</span>
    </div>

    <details class="constraints-fold" data-fold-id="setup-constraints" ${constraintsOpen ? 'open' : ''}>
      <summary>
        <span class="disclosure-summary-left">${renderIcon('chevron', 'disclosure-chevron')}<span>补充约束</span></span>
        <span class="agent-default-tag">选填</span>
      </summary>
      <div class="field-group constraints-fold-body">
        <textarea class="orca-textarea ${constraintsErrors ? 'is-invalid' : ''}" id="config-constraints" name="constraints" rows="3" placeholder="填写边界条件、技术前提或不可妥协的要求" aria-label="补充约束" aria-invalid="${String(Boolean(constraintsErrors))}" ${isSaving ? 'disabled' : ''}>${escapeHtml(state.draft.constraints)}</textarea>
        <span class="field-error-slot" data-error-for="constraints">${constraintsErrors}</span>
      </div>
    </details>

    ${renderDiscussionSettingsFold({
      fieldName: 'maxDiscussionRounds',
      rawInputValue: state.maxRoundsInput,
      effectiveValue: state.maxRoundsError
        ? null
        : (state.draft.maxDiscussionRounds ?? defaultMaxDiscussionRounds),
      errorHtml: roundErrors,
      disabled: isSaving,
      open: Boolean(roundErrors)
    })}

    <div class="field-group">
      <div class="field-label-row">
        <span class="field-label">会议席位（${state.draft.seats.length}）</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="toggle-agent-picker" aria-expanded="${String(
          state.agentPickerOpen
        )}" ${isSaving || state.draft.seats.length >= 12 ? 'disabled' : ''}>
          ${renderIcon('plus')}<span>${state.agentPickerOpen ? '收起选择' : '添加席位'}</span>
        </button>
      </div>
      ${catalogInlineAlert}
      ${renderAgentPicker(state)}
      <span class="field-error-slot" data-error-for="seats">${seatsListErrors}</span>
      ${seatsHtml}
    </div>

    <div class="setup-submit-row">
      <span class="setup-submit-hint">保存后在原终端发起</span>
      <div class="setup-submit-actions">
        <button type="button" class="orca-btn orca-btn-ghost" data-action="discard-edits" ${
          !state.dirty || isSaving ? 'disabled' : ''
        }>${renderIcon('undo')}<span>还原</span></button>
        <button type="submit" class="orca-btn orca-btn-solid" id="save-config-btn" ${
          isSaving ? 'disabled' : ''
        }>${renderIcon('check')}<span>${isSaving ? '保存中…' : '保存配置'}</span></button>
      </div>
    </div>
  </form>`;
}

export function renderPluginPanelView(
  state: Readonly<PluginPanelState>,
  options?: { readonly nowMs?: number }
): RenderedPluginPanelView {
  const nowMs = options?.nowMs;
  if (state.hostStatus === 'no_host') {
    return {
      phasePillText: '未连接',
      phasePillClass: 'status-pill is-warn',
      historyActive: false,
      historyDisabled: true,
      refreshDisabled: true,
      diagnosticsOpen: state.diagnosticsOpen,
      bodyHtml: renderDiagnosticsDrawer(state) + renderNoHostBody(),
      composerHtml: '',
      footerDotClass: 'status-dot status-warn',
      footerHostText: '未检测到 Orca 宿主',
      footerMetaText: ''
    };
  }

  if (state.hostStatus === 'loading') {
    return {
      phasePillText: '读取中',
      phasePillClass: 'status-pill is-working',
      historyActive: false,
      historyDisabled: true,
      refreshDisabled: true,
      diagnosticsOpen: state.diagnosticsOpen,
      bodyHtml: renderDiagnosticsDrawer(state) + renderLoadingBody(),
      composerHtml: '',
      footerDotClass: 'status-dot status-working',
      footerHostText: '正在读取…',
      footerMetaText: ''
    };
  }

  if (state.hostStatus === 'integration') {
    const headerMeta = describeIntegrationHeader(state.integration);
    return {
      phasePillText: headerMeta.pillText,
      phasePillClass: headerMeta.pillClass,
      historyActive: false,
      historyDisabled: true,
      refreshDisabled: state.integration.busy !== 'idle',
      diagnosticsOpen: state.diagnosticsOpen,
      bodyHtml:
        renderDiagnosticsDrawer(state, nowMs) +
        renderIntegrationOnboardingView({
          integration: state.integration,
          readError: state.readError,
          hasLocalDraft: state.dirty,
          nowMs
        }),
      composerHtml: '',
      footerDotClass: headerMeta.footerDotClass,
      footerHostText: headerMeta.footerHostText,
      footerMetaText: headerMeta.footerMetaText
    };
  }

  if (
    state.hostStatus === 'error' ||
    !state.panel ||
    !state.configProject ||
    state.configRevision === null
  ) {
    const err = state.readError ?? {
      code: 'invalid_response',
      message: '未能获取当前项目状态。'
    };
    return {
      phasePillText: '读取失败',
      phasePillClass: 'status-pill is-error',
      historyActive: false,
      historyDisabled: true,
      refreshDisabled: state.integration.busy !== 'idle',
      diagnosticsOpen: state.diagnosticsOpen,
      bodyHtml: renderDiagnosticsDrawer(state) + renderErrorBody(err, state.dirty, state),
      composerHtml: '',
      footerDotClass: 'status-dot status-error',
      footerHostText: '读取失败',
      footerMetaText: ''
    };
  }

  let phasePillText: string;
  let phasePillClass: string;
  let footerDotClass: string;
  let footerHostText: string;
  let footerMetaText: string;

  const isHistoryMode = state.viewMode === 'history';
  const hasActiveMeeting = state.panel.state === 'meeting';
  const isDecisionPackageActive =
    isHistoryMode &&
    state.decisionPackageOpen &&
    state.selectedHistoryDetail !== null &&
    state.selectedHistoryDetail.closedAt !== null;

  if (isHistoryMode) {
    if (isDecisionPackageActive) {
      const pkgMeeting = state.decisionPackageResult?.package.meeting ?? state.selectedHistoryDetail!;
      const pkgHeader = mapDecisionPackageHeader(pkgMeeting);
      phasePillText = pkgHeader.pillText;
      phasePillClass = pkgHeader.pillClass;
      footerMetaText = pkgHeader.footerMeta;
    } else if (state.selectedHistoryDetail) {
      const closedHeader = mapClosedMeetingHeader(state.selectedHistoryDetail);
      phasePillText = closedHeader.pillText;
      phasePillClass = closedHeader.pillClass;
      footerMetaText = closedHeader.footerMeta;
    } else {
      phasePillText = '历史记录';
      phasePillClass = 'status-pill';
      footerMetaText = '历史会议（只读）';
    }
    const headerMeeting =
      isDecisionPackageActive && state.decisionPackageResult
        ? state.decisionPackageResult.package.meeting
        : state.selectedHistoryDetail;
    footerDotClass = hasActiveMeeting
      ? 'status-dot status-working'
      : headerMeeting?.conclusion?.outcome === 'consensus'
        ? 'status-dot status-ok'
        : headerMeeting?.conclusion?.outcome === 'disagreement'
          ? 'status-dot status-warn'
          : 'status-dot status-info';
    footerHostText = hasActiveMeeting ? '当前另有活动会议进行中' : '历史会议只读回看';
  } else if (state.panel.state === 'unbound') {
    if (state.panel.reason === 'host_binding_expired') {
      phasePillText = '主持已过期';
      phasePillClass = 'status-pill is-warn';
      footerDotClass = 'status-dot status-warn';
      footerHostText = '原主持会话已过期';
      footerMetaText = '';
    } else if (state.panel.reason === 'host_binding_unverified') {
      phasePillText = '待核验';
      phasePillClass = 'status-pill is-warn';
      footerDotClass = 'status-dot status-warn';
      footerHostText = '原主持状态待核验';
      footerMetaText = '';
    } else {
      phasePillText = '未发起';
      phasePillClass = 'status-pill';
      footerDotClass = 'status-dot status-info';
      footerHostText = '当前终端主持';
      footerMetaText = '在原主持对话确认后发起';
    }
  } else if (state.panel.state === 'empty') {
    phasePillText = '无会议';
    phasePillClass = 'status-pill';
    footerDotClass = 'status-dot status-ok';
    footerHostText = '原终端主持已就绪';
    footerMetaText = '在原主持对话确认后发起';
  } else {
    const mapped = mapMeetingPhaseHeader(
      state.panel.phase,
      state.panel.discussion?.roundNumber,
      state.panel.configuration.maxDiscussionRounds
    );
    phasePillText = mapped.pillText;
    phasePillClass =
      state.panel.binding === 'bound' ? mapped.pillClass : 'status-pill is-warn';
    footerDotClass =
      state.panel.binding !== 'bound'
        ? 'status-dot status-warn'
        : state.panel.phase === 'consensus' || state.panel.phase === 'proposals_complete'
          ? 'status-dot status-ok'
          : state.panel.phase === 'needs_attention' || state.panel.phase === 'disagreement'
            ? 'status-dot status-warn'
            : state.panel.phase === 'proposals_running' || state.panel.phase === 'discussion_running'
              ? 'status-dot status-working'
              : 'status-dot status-info';
    footerHostText =
      state.panel.binding === 'bound'
        ? '当前终端主持'
        : state.panel.binding === 'expired'
          ? '原主持会话已过期'
          : '原主持状态待核验';
    footerMetaText = mapped.footerMeta;
  }

  const diagnosticsHtml = renderDiagnosticsDrawer(state, nowMs);
  const workspaceStrip = isDecisionPackageActive ? '' : renderWorkspaceStrip(state);
  const remoteBanner = renderRemoteSyncBanner(state.remoteConfigNotice);

  let mainBody: string;
  if (isHistoryMode && isDecisionPackageActive) {
    mainBody = renderDecisionPackageView({
      status: state.decisionPackageStatus,
      result: state.decisionPackageResult,
      jsonText: state.decisionPackageJsonText,
      error: state.decisionPackageError,
      viewMode: state.decisionPackageViewMode,
      tocOpen: state.decisionPackageTocOpen,
      rawSelected: state.decisionPackageRawSelected,
      availableAgents: state.availableAgents
    });
  } else if (isHistoryMode) {
    const canOpenDecisionPackage =
      state.selectedHistoryDetail !== null && state.selectedHistoryDetail.closedAt !== null;
    const topBarHtml = renderHistoryTopBar({
      hasActiveMeeting,
      hasUnsavedDraft: state.dirty,
      historyCount: state.historyItems.length,
      hasMoreHistory: state.historyNextCursor !== null,
      drawerOpen: state.historyDrawerOpen,
      closedAt: state.selectedHistoryDetail?.closedAt ?? null,
      canOpenDecisionPackage
    });
    const activeNoticeHtml = hasActiveMeeting ? renderHistoryActiveMeetingNotice() : '';
    const showListDrawer = state.historyDrawerOpen || state.historyItems.length === 0;
    const listDrawerHtml = showListDrawer
      ? renderHistoryListPanel({
          status: state.historyListStatus,
          items: state.historyItems,
          nextCursor: state.historyNextCursor,
          loadingMore: state.historyLoadingMore,
          error: state.historyListError,
          selectedMeetingId: state.selectedHistoryMeetingId,
          hasActiveMeeting
        })
      : '';

    let detailHtml = '';
    if (state.selectedHistoryMeetingId) {
      if (state.selectedHistoryStatus === 'loading' && !state.selectedHistoryDetail) {
        detailHtml = renderHistoryDetailLoading();
      } else if (state.selectedHistoryStatus === 'error' && !state.selectedHistoryDetail) {
        detailHtml = renderHistoryDetailError(
          state.selectedHistoryError ?? { code: 'meeting_not_found', message: '无法读取历史会议详情。' }
        );
      } else if (state.selectedHistoryDetail) {
        detailHtml = renderMeetingMainSection({
          panel: state.selectedHistoryDetail,
          isReadOnlyHistory: true,
          availableAgents: state.availableAgents,
          statementsStatus: state.historyStatementsStatus,
          statements: state.historyStatements,
          statementsNextCursor: state.historyStatementsNextCursor,
          statementsLoadingMore: state.historyStatementsLoadingMore,
          statementsError: state.historyStatementsError,
          expandedStatements: state.historyExpandedStatements,
          statementTexts: state.historyStatementTexts,
          meetingHistory: state.selectedHistoryDetail,
          activeTab: state.historyMeetingTab,
          highlightedStatementId: state.historyHighlightedStatementId,
          followupsStatus: state.historyFollowupsStatus,
          followups: state.historyFollowups,
          followupsNextCursor: state.historyFollowupsNextCursor,
          followupsLoadingMore: state.historyFollowupsLoadingMore,
          followupsError: state.historyFollowupsError,
          followupDetails: state.historyFollowupDetails,
          locatedStatement: state.historyLocatedStatement,
          visualMode: state.visualMode,
          chargeEpoch: state.chargeEpoch,
          selectedRoundKey: state.historySelectedRoundKey,
          seatFilterId: state.historySeatFilterId,
          stanceFilter: state.historyStanceFilter,
          candidateExpanded: state.historyCandidateExpanded,
          readerStatementId: state.historyReaderStatementId
        });
      }
    }

    mainBody = topBarHtml + activeNoticeHtml + listDrawerHtml + detailHtml;
  } else if (state.panel.state === 'meeting') {
    const keepConfigOpen =
      state.dirty || state.saveStatus === 'error' || state.saveStatus === 'saved';
    mainBody =
      renderMeetingMainSection({
        panel: state.panel,
        availableAgents: state.availableAgents,
        statementsStatus: state.statementsStatus,
        statements: state.statements,
        statementsNextCursor: state.statementsNextCursor,
        statementsLoadingMore: state.statementsLoadingMore,
        statementsError: state.statementsError,
        expandedStatements: state.expandedStatements,
        statementTexts: state.statementTexts,
        meetingHistory: state.meetingHistory,
        activeTab: state.meetingTab,
        highlightedStatementId: state.highlightedStatementId,
        followupsStatus: state.followupsStatus,
        followups: state.followups,
        followupsNextCursor: state.followupsNextCursor,
        followupsLoadingMore: state.followupsLoadingMore,
        followupsError: state.followupsError,
        followupDetails: state.followupDetails,
        meetingFollowupCapability: state.meetingFollowupCapability,
        activeComposerSourceId: state.followupDraft?.scope.referenceStatementId ?? null,
        composerOpen: Boolean(state.followupDraft?.open),
        locatedStatement: state.locatedStatement,
        visualMode: state.visualMode,
        chargeEpoch: state.chargeEpoch,
        selectedRoundKey: state.selectedRoundKey,
        seatFilterId: state.seatFilterId,
        stanceFilter: state.stanceFilter,
        candidateExpanded: state.candidateExpanded,
        readerStatementId: state.readerStatementId
      }) +
      `<details class="meeting-config-details" data-fold-id="meeting-config" ${keepConfigOpen ? 'open' : ''}>
        <summary><span class="disclosure-summary-left">${renderIcon('chevron', 'disclosure-chevron')}<span>准备配置</span></span></summary>
        ${renderConfigurationForm(state)}
      </details>`;
  } else {
    const recentStrip =
      state.historyItems.length > 0
        ? renderRecentHistoryShortcutStrip(state.historyItems[0]!)
        : '';
    mainBody = recentStrip + renderStatusNotice(state) + renderConfigurationForm(state);
  }

  let composerHtml = '';
  if (!isHistoryMode && state.panel.state === 'meeting' && state.followupDraft) {
    const meetingPanel = state.panel;
    const seatById = new Map(meetingPanel.configuration.seats.map((s) => [s.seatId, s]));
    const busySeats = new Set(
      state.followups
        .filter(isActivePendingFollowup)
        .map((f) => f.targetSeatId)
    );
    const resolveQuote = (stmtId: string | null): FollowupQuoteRefView | null => {
      if (!stmtId) return null;
      const loaded = state.statementTexts[stmtId];
      const listed = state.statements.find((s) => s.statementId === stmtId);
      const stmt = listed ?? loaded?.statement;
      if (!stmt) return null;
      const seat = seatById.get(stmt.seatId);
      const agentLabel = seat
        ? (resolveCatalogAgent(state.availableAgents, seat.agent)?.name ?? seat.agent)
        : '';
      return {
        statementId: stmtId,
        authorName: seat?.displayName || agentLabel || '原发言',
        preview: loaded?.text || listed?.preview || ''
      };
    };

    const seatOptions: FollowupSeatOptionView[] = meetingPanel.configuration.seats.map((seat) => {
      const agentLabel =
        resolveCatalogAgent(state.availableAgents, seat.agent)?.name ?? seat.agent;
      const progressStatus = meetingPanel.seatProgress.find(
        (p) => p.seatId === seat.seatId
      )?.status;
      const isBusy =
        busySeats.has(seat.seatId) ||
        progressStatus === 'dispatched' ||
        progressStatus === 'reserved';
      return {
        seatId: seat.seatId,
        displayName: seat.displayName || agentLabel,
        agentId: seat.agent,
        agentLabel,
        role: seat.role,
        busy: isBusy
      };
    });

    const capabilityDisabledReason =
      state.followupTargetCapability && !state.followupTargetCapability.enabled
        ? describeFollowupReason(state.followupTargetCapability.reason)
        : null;

    composerHtml = renderFollowupComposer({
      draft: state.followupDraft,
      seats: seatOptions,
      referenceQuote: resolveQuote(state.followupDraft.scope.referenceStatementId),
      pendingSwitchQuote: resolveQuote(state.followupDraft.pendingSwitchStatementId),
      capabilityDisabledReason
    });
  }

  return {
    phasePillText,
    phasePillClass,
    historyActive: isHistoryMode,
    historyDisabled: false,
    refreshDisabled: state.isRefreshing || state.saveStatus === 'saving',
    diagnosticsOpen: state.diagnosticsOpen,
    bodyHtml: diagnosticsHtml + workspaceStrip + remoteBanner + mainBody,
    composerHtml,
    footerDotClass,
    footerHostText,
    footerMetaText: state.isRefreshing ? '刷新中…' : footerMetaText
  };
}
