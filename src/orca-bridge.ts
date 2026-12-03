// Orca HTML Frame 宿主桥接与共享合同运行时校验层（不造假宿主、不兜底示例数据或静态 Agent 目录）。

import {
  contractVersion,
  discussionRoundRange,
  panelChanged,
  pluginRequests,
  type AgentKind,
  type AvailableAgent,
  type AvailableAgents,
  type BindingState,
  type CallLimits,
  type ConfigurationSaved,
  type ConfigurationSnapshot,
  type DecisionPackageResult,
  type DecisionRound,
  type DecisionStatement,
  type DiscussionRef,
  type DiscussionRound,
  type DiscussionStance,
  type FieldError,
  type FollowupCapability,
  type FollowupDetail,
  type FollowupItem,
  type FollowupList,
  type FollowupListQuery,
  type FollowupPhase,
  type FollowupReadQuery,
  type FollowupReminder,
  type FollowupSubmit,
  type FollowupSubmitted,
  type FollowupTarget,
  type MeetingConclusion,
  type MeetingHistory,
  type MeetingHistoryCursor,
  type MeetingHistoryList,
  type MeetingHistoryListItem,
  type MeetingHistoryListQuery,
  type MeetingPhase,
  type MeetingSummary,
  type PanelProject,
  type PanelSnapshot,
  type PluginFailureCode,
  type PreparationConfiguration,
  type PreparationSeat,
  type ProjectIdentity,
  type ProposalSeatStatus,
  type ProposalStatement,
  type SaveConfigurationInput,
  type StatementPage,
  type StatementQuery,
  type StatementsQuery,
  type StatementsWindow
} from './shared/plugin-contract.ts';
import {
  integrationRequests,
  type IntegrationConfirmation,
  type IntegrationOperation,
  type IntegrationPlanInput,
  type IntegrationPlanView,
  type IntegrationRemoval,
  type IntegrationStatus
} from './shared/integration-contract.ts';

export type FrameColorScheme = 'light' | 'dark';

export interface OrcaDisposable {
  dispose(): void;
}

export interface OrcaPluginBridge {
  request(name: string, input?: unknown): Promise<unknown>;
  on?(event: string, handler: (payload: unknown) => void): OrcaDisposable;
}

export interface OrcaFrameHostBridge {
  readonly plugin: OrcaPluginBridge;
  on?(
    event: 'theme',
    handler: (payload: { colorScheme: FrameColorScheme }) => void
  ): OrcaDisposable;
}

export type ClientErrorCode =
  | PluginFailureCode
  | 'contract_version_unsupported'
  | 'invalid_response'
  | 'transport_error';

export interface ClientError {
  readonly code: ClientErrorCode;
  readonly message: string;
  readonly fields?: readonly FieldError[];
}

export type ClientCallResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ClientError };

export interface PanelChangedPayload {
  readonly projectId: string;
}

export interface RefraPluginClient {
  readIntegration(): Promise<ClientCallResult<IntegrationStatus>>;
  planIntegration(operation: IntegrationOperation): Promise<ClientCallResult<IntegrationPlanView>>;
  applyIntegration(planId: string): Promise<ClientCallResult<IntegrationStatus>>;
  removeIntegration(planId: string): Promise<ClientCallResult<IntegrationRemoval>>;
  readPanel(): Promise<ClientCallResult<PanelSnapshot>>;
  readConfiguration(): Promise<ClientCallResult<ConfigurationSnapshot>>;
  saveConfiguration(input: SaveConfigurationInput): Promise<ClientCallResult<ConfigurationSaved>>;
  listAvailableAgents(): Promise<ClientCallResult<AvailableAgents>>;
  listStatements(query: StatementsQuery): Promise<ClientCallResult<StatementsWindow>>;
  readStatement(query: StatementQuery): Promise<ClientCallResult<StatementPage>>;
  readMeeting(meetingId: string, roundId?: string): Promise<ClientCallResult<MeetingHistory>>;
  readDecisionPackage(meetingId: string): Promise<ClientCallResult<DecisionPackageResult>>;
  listHistory(query?: MeetingHistoryListQuery): Promise<ClientCallResult<MeetingHistoryList>>;
  followupCapability(target: FollowupTarget): Promise<ClientCallResult<FollowupCapability>>;
  submitFollowup(input: FollowupSubmit): Promise<ClientCallResult<FollowupSubmitted>>;
  listFollowups(query: FollowupListQuery): Promise<ClientCallResult<FollowupList>>;
  readFollowup(query: FollowupReadQuery): Promise<ClientCallResult<FollowupDetail>>;
  subscribePanelChanged(handler: (payload: PanelChangedPayload) => void): OrcaDisposable;
}

const VALID_FIELD_ERROR_CODES = new Set<FieldError['code']>([
  'required',
  'invalid',
  'too_long',
  'too_few',
  'too_many',
  'duplicate'
]);

const VALID_FAILURE_CODES = new Set<PluginFailureCode>([
  'invalid_input',
  'project_unresolved',
  'project_changed',
  'revision_conflict',
  'storage_unavailable',
  'not_implemented',
  'sqlite_unavailable',
  'host_binding_required',
  'host_binding_expired',
  'host_binding_unverified',
  'active_meeting_exists',
  'meeting_not_found',
  'meeting_not_closed',
  'meeting_in_flight',
  'request_id_conflict',
  'command_id_conflict',
  'command_expired',
  'protocol_invalid',
  'receipt_pending',
  'project_root_unverified',
  'agent_catalog_unavailable',
  'agent_unavailable',
  'budget_required',
  'budget_exhausted',
  'concurrency_limit',
  'claim_unavailable',
  'attempt_mismatch',
  'dispatch_mismatch',
  'report_unverified',
  'report_conflict',
  'statement_not_found',
  'discussion_not_ready',
  'discussion_mismatch',
  'materials_too_large',
  'discussion_round_limit',
  'host_run_pending',
  'permission_required',
  'followup_scope_denied',
  'input_version_stale',
  'meeting_closed',
  'meeting_stopped',
  'followup_not_found',
  'followup_pending',
  'followup_timeout',
  'reminder_unavailable',
  'member_failed',
  'integration_required',
  'integration_unavailable'
]);

const VALID_UNBOUND_REASONS = new Set([
  'host_binding_required',
  'host_binding_expired',
  'host_binding_unverified'
]);

const VALID_BINDING_STATES = new Set<BindingState>(['bound', 'expired', 'unverified']);

const VALID_MEETING_PHASES = new Set<MeetingPhase>([
  'awaiting_dispatch',
  'proposals_running',
  'needs_attention',
  'proposals_complete',
  'stopped',
  'discussion_running',
  'consensus',
  'disagreement'
]);

const VALID_SEAT_STATUSES = new Set<ProposalSeatStatus>([
  'waiting',
  'reserved',
  'dispatched',
  'answered',
  'failed',
  'unknown'
]);

const VALID_STANCES = new Set<DiscussionStance>(['endorse', 'object', 'abstain']);

const VALID_FOLLOWUP_PHASES = new Set<FollowupPhase>([
  'queued',
  'reserved',
  'dispatched',
  'answered',
  'unknown',
  'failed',
  'cancelled'
]);

const VALID_FOLLOWUP_REMINDERS = new Set<FollowupReminder>([
  'pending',
  'sent',
  'unknown',
  'failed'
]);

const VALID_INTEGRATION_STATES = new Set<IntegrationStatus['state']>([
  'approval_required',
  'disabled',
  'unavailable',
  'ready'
]);

const VALID_INTEGRATION_MODES = new Set<IntegrationStatus['mode']>([
  'inactive',
  'application'
]);

const VALID_INTEGRATION_OPERATIONS = new Set<IntegrationOperation>(['install', 'remove']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isSafePathText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 4096 &&
    !value.includes('\0')
  );
}

function isSafeNonEmptyText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 8192 &&
    !value.includes('\0')
  );
}

export function parseIntegrationStatus(raw: unknown): ClientCallResult<IntegrationStatus> {
  if (!isRecord(raw)) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '应用级接入状态响应格式无效。'
      }
    };
  }
  const state = raw.state;
  const mode = raw.mode;
  if (
    typeof state !== 'string' ||
    !VALID_INTEGRATION_STATES.has(state as IntegrationStatus['state']) ||
    typeof mode !== 'string' ||
    !VALID_INTEGRATION_MODES.has(mode as IntegrationStatus['mode'])
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '应用级接入状态缺少合法的 state 或 mode 字段。'
      }
    };
  }
  const typedState = state as IntegrationStatus['state'];
  const typedMode = mode as IntegrationStatus['mode'];
  const modeConsistent =
    (typedState === 'ready' && typedMode === 'application') ||
    (typedState !== 'ready' && typedMode === 'inactive');
  if (!modeConsistent) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '应用级接入状态与运行模式不一致，已拒绝使用。'
      }
    };
  }
  if (
    raw.detail !== undefined &&
    (typeof raw.detail !== 'string' || raw.detail.includes('\0') || raw.detail.length > 8192)
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '应用级接入状态说明字段格式无效。'
      }
    };
  }
  const value: IntegrationStatus =
    raw.detail !== undefined
      ? { state: typedState, mode: typedMode, detail: raw.detail }
      : { state: typedState, mode: typedMode };
  return { ok: true, value };
}

export function parseIntegrationPlanView(
  raw: unknown,
  expectedOperation?: IntegrationOperation
): ClientCallResult<IntegrationPlanView> {
  if (!isRecord(raw)) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划响应格式无效，无法预览或确认。'
      }
    };
  }
  if (
    typeof raw.planId !== 'string' ||
    raw.planId.trim().length === 0 ||
    raw.planId.length > 128 ||
    raw.planId.includes('\0')
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划缺少有效的 planId，无法确认。'
      }
    };
  }
  if (
    typeof raw.operation !== 'string' ||
    !VALID_INTEGRATION_OPERATIONS.has(raw.operation as IntegrationOperation) ||
    (expectedOperation !== undefined && raw.operation !== expectedOperation)
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划操作类型与请求不匹配，已拒绝展示。'
      }
    };
  }
  if (typeof raw.expiresAt !== 'number' || !Number.isFinite(raw.expiresAt) || raw.expiresAt <= 0) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划缺少有效的过期时间，无法确认。'
      }
    };
  }
  if (
    typeof raw.scope !== 'string' ||
    raw.scope.trim().length === 0 ||
    raw.scope.length > 256 ||
    raw.scope.includes('\0')
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划缺少有效的作用范围说明。'
      }
    };
  }
  if (
    !Array.isArray(raw.directories) ||
    raw.directories.length === 0 ||
    !raw.directories.every(isSafePathText)
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划目录清单无效，已拒绝展示。'
      }
    };
  }
  if (
    !Array.isArray(raw.files) ||
    !raw.files.every(
      (item) =>
        isRecord(item) &&
        isSafePathText(item.path) &&
        (item.action === 'create' || item.action === 'update')
    )
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划文件变更清单无效，已拒绝展示。'
      }
    };
  }
  if (!Array.isArray(raw.conflicts) || !raw.conflicts.every(isSafeNonEmptyText)) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划冲突清单格式无效。'
      }
    };
  }
  if (
    !isRecord(raw.resources) ||
    !isSafePathText(raw.resources.node) ||
    !isSafePathText(raw.resources.cli) ||
    !isSafePathText(raw.resources.client) ||
    !isSafePathText(raw.resources.launcher)
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '安装计划运行时资源路径无效，已拒绝展示。'
      }
    };
  }
  const files = (raw.files as { path: string; action: 'create' | 'update' }[]).map((item) => ({
    path: item.path,
    action: item.action
  }));
  return {
    ok: true,
    value: {
      planId: raw.planId,
      operation: raw.operation as IntegrationOperation,
      expiresAt: raw.expiresAt,
      scope: raw.scope,
      directories: [...(raw.directories as string[])],
      files,
      conflicts: [...(raw.conflicts as string[])],
      resources: {
        node: raw.resources.node,
        cli: raw.resources.cli,
        client: raw.resources.client,
        launcher: raw.resources.launcher
      }
    }
  };
}

export function parseIntegrationRemoval(raw: unknown): ClientCallResult<IntegrationRemoval> {
  if (!isRecord(raw)) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '移除结果响应格式无效，请重新检查状态。'
      }
    };
  }
  if (
    !Array.isArray(raw.removed) ||
    !raw.removed.every(isSafePathText) ||
    !Array.isArray(raw.preserved) ||
    !raw.preserved.every(isSafePathText)
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '移除结果的已清理/已保留路径清单格式无效。'
      }
    };
  }
  if (
    !Array.isArray(raw.issues) ||
    !raw.issues.every(
      (item) => isRecord(item) && isSafePathText(item.path) && isSafeNonEmptyText(item.message)
    )
  ) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '移除结果的异常清单格式无效。'
      }
    };
  }
  const parsedState = parseIntegrationStatus(raw.state);
  if (!parsedState.ok) {
    return parsedState;
  }
  const issues = (raw.issues as { path: string; message: string }[]).map((item) => ({
    path: item.path,
    message: item.message
  }));
  return {
    ok: true,
    value: {
      removed: [...(raw.removed as string[])],
      preserved: [...(raw.preserved as string[])],
      issues,
      state: parsedState.value
    }
  };
}

export function isAgentKind(value: unknown): value is AgentKind {
  return typeof value === 'string' && value.trim().length > 0;
}

function isBindingState(value: unknown): value is BindingState {
  return typeof value === 'string' && VALID_BINDING_STATES.has(value as BindingState);
}

function isMeetingPhase(value: unknown): value is MeetingPhase {
  return typeof value === 'string' && VALID_MEETING_PHASES.has(value as MeetingPhase);
}

function isProposalSeatStatus(value: unknown): value is ProposalSeatStatus {
  return typeof value === 'string' && VALID_SEAT_STATUSES.has(value as ProposalSeatStatus);
}

function isDiscussionStance(value: unknown): value is DiscussionStance {
  return typeof value === 'string' && VALID_STANCES.has(value as DiscussionStance);
}

function isProjectIdentity(value: unknown): value is ProjectIdentity {
  return (
    isRecord(value) &&
    typeof value.hostId === 'string' &&
    typeof value.projectId === 'string' &&
    typeof value.workspaceId === 'string'
  );
}

function isPanelProject(value: unknown): value is PanelProject {
  return isRecord(value) && typeof value.workspaceName === 'string' && isProjectIdentity(value);
}

function isAvailableAgent(value: unknown): value is AvailableAgent {
  return (
    isRecord(value) &&
    isAgentKind(value.id) &&
    typeof value.name === 'string' &&
    typeof value.default === 'boolean'
  );
}

function isAvailableAgents(value: unknown): value is AvailableAgents {
  return (
    isRecord(value) &&
    Array.isArray(value.agents) &&
    value.agents.every(isAvailableAgent)
  );
}

function isPreparationSeat(value: unknown): value is PreparationSeat {
  return (
    isRecord(value) &&
    typeof value.seatId === 'string' &&
    typeof value.displayName === 'string' &&
    isAgentKind(value.agent) &&
    typeof value.role === 'string'
  );
}

function isOptionalDiscussionRoundLimit(value: unknown): value is number | undefined {
  if (value === undefined) return true;
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= discussionRoundRange.min &&
    value <= discussionRoundRange.max
  );
}

function isPreparationConfiguration(value: unknown): value is PreparationConfiguration {
  return (
    isRecord(value) &&
    typeof value.topic === 'string' &&
    typeof value.constraints === 'string' &&
    Array.isArray(value.seats) &&
    value.seats.every(isPreparationSeat) &&
    isOptionalDiscussionRoundLimit(value.maxDiscussionRounds)
  );
}

function isMeetingBudget(value: unknown): value is (CallLimits & { reservedCount: number }) | null {
  if (value === null) return true;
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.callLimit) &&
    isNonNegativeInteger(value.concurrencyLimit) &&
    isNonNegativeInteger(value.reservedCount)
  );
}

function isSeatProgressEntry(
  value: unknown
): value is { seatId: string; status: ProposalSeatStatus } {
  return (
    isRecord(value) &&
    typeof value.seatId === 'string' &&
    isProposalSeatStatus(value.status)
  );
}

function isDiscussionRound(value: unknown): value is DiscussionRound {
  return (
    isRecord(value) &&
    typeof value.roundId === 'string' &&
    isPositiveInteger(value.roundNumber) &&
    isNonNegativeInteger(value.additionalCallLimit) &&
    (value.allocatedCallLimit === undefined || isNonNegativeInteger(value.allocatedCallLimit)) &&
    isNonNegativeInteger(value.concurrencyLimit) &&
    isNonNegativeInteger(value.reservedCount) &&
    isRecord(value.candidate) &&
    typeof value.candidate.candidateId === 'string' &&
    isPositiveInteger(value.candidate.revision) &&
    isNonNegativeInteger(value.candidate.inputVersion) &&
    typeof value.candidate.text === 'string' &&
    isStringArray(value.candidate.sourceStatementIds)
  );
}

function isMeetingConclusion(value: unknown): value is MeetingConclusion {
  return (
    isRecord(value) &&
    typeof value.roundId === 'string' &&
    typeof value.candidateId === 'string' &&
    isPositiveInteger(value.candidateRevision) &&
    isNonNegativeInteger(value.inputVersion) &&
    (value.outcome === 'consensus' || value.outcome === 'disagreement') &&
    isStringArray(value.statementIds)
  );
}

function isMeetingSummaryFields(value: Record<string, unknown>): value is Record<string, unknown> & MeetingSummary {
  return (
    typeof value.meetingId === 'string' &&
    isNonNegativeInteger(value.inputVersion) &&
    typeof value.topic === 'string' &&
    isMeetingPhase(value.phase) &&
    isNonNegativeInteger(value.dispatchedCount) &&
    isNonNegativeInteger(value.answeredCount) &&
    isMeetingBudget(value.budget) &&
    Array.isArray(value.seatProgress) &&
    value.seatProgress.every(isSeatProgressEntry) &&
    isNonNegativeInteger(value.configurationRevision) &&
    isPreparationConfiguration(value.configuration) &&
    (value.discussion === undefined || isDiscussionRound(value.discussion)) &&
    (value.conclusion === undefined || isMeetingConclusion(value.conclusion))
  );
}

function isMeetingHistory(value: unknown): value is MeetingHistory {
  return (
    isRecord(value) &&
    isMeetingSummaryFields(value) &&
    (value.closedAt === null || (typeof value.closedAt === 'number' && Number.isFinite(value.closedAt))) &&
    (value.hostSummary === undefined || typeof value.hostSummary === 'string')
  );
}

function isMeetingHistoryCursor(value: unknown): value is MeetingHistoryCursor {
  return (
    isRecord(value) &&
    typeof value.closedAt === 'number' &&
    Number.isFinite(value.closedAt) &&
    typeof value.meetingId === 'string' &&
    value.meetingId.length > 0
  );
}

function isMeetingHistoryListItem(value: unknown): value is MeetingHistoryListItem {
  if (!isRecord(value) || !isMeetingHistoryCursor(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.topic === 'string' &&
    isNonNegativeInteger(record.seatCount) &&
    (record.outcome === null || record.outcome === 'consensus' || record.outcome === 'disagreement')
  );
}

function isMeetingHistoryList(value: unknown): value is MeetingHistoryList {
  return (
    isRecord(value) &&
    Array.isArray(value.items) &&
    value.items.every(isMeetingHistoryListItem) &&
    (value.nextCursor === null || isMeetingHistoryCursor(value.nextCursor))
  );
}

function isPanelSnapshot(value: unknown): value is PanelSnapshot {
  if (!isRecord(value) || !isPanelProject(value.project) || !isNonNegativeInteger(value.revision)) {
    return false;
  }
  if (value.state === 'unbound') {
    return typeof value.reason === 'string' && VALID_UNBOUND_REASONS.has(value.reason);
  }
  if (value.state === 'empty') {
    return value.binding === 'bound';
  }
  if (value.state === 'meeting') {
    return isBindingState(value.binding) && isMeetingSummaryFields(value);
  }
  return false;
}

function isDiscussionRef(value: unknown): value is DiscussionRef {
  return (
    isRecord(value) &&
    typeof value.roundId === 'string' &&
    typeof value.candidateId === 'string' &&
    isPositiveInteger(value.candidateRevision)
  );
}

function isFollowupPhase(value: unknown): value is FollowupPhase {
  return typeof value === 'string' && VALID_FOLLOWUP_PHASES.has(value as FollowupPhase);
}

function isFollowupReminder(value: unknown): value is FollowupReminder {
  return typeof value === 'string' && VALID_FOLLOWUP_REMINDERS.has(value as FollowupReminder);
}

function isFollowupItem(value: unknown): value is FollowupItem {
  return (
    isRecord(value) &&
    typeof value.meetingId === 'string' &&
    isNonNegativeInteger(value.inputVersion) &&
    typeof value.referenceStatementId === 'string' &&
    typeof value.targetSeatId === 'string' &&
    typeof value.requestId === 'string' &&
    isFollowupPhase(value.phase) &&
    typeof value.createdAt === 'number' &&
    Number.isFinite(value.createdAt) &&
    isFollowupReminder(value.reminder) &&
    (value.reason === undefined || isPluginFailureCode(value.reason)) &&
    (value.answerStatementId === undefined || typeof value.answerStatementId === 'string')
  );
}

function isFollowupDetail(value: unknown): value is FollowupDetail {
  if (!isRecord(value)) return false;
  const { question, candidate } = value;
  return isFollowupItem(value) && typeof question === 'string' &&
    (candidate === undefined || isDiscussionRef(candidate));
}

function isFollowupList(value: unknown): value is FollowupList {
  return (
    isRecord(value) &&
    Array.isArray(value.items) &&
    value.items.every(isFollowupItem) &&
    (value.nextCursor === null || isNonNegativeInteger(value.nextCursor))
  );
}

function isFollowupSubmitted(value: unknown): value is FollowupSubmitted {
  return (
    isRecord(value) &&
    typeof value.requestId === 'string' &&
    isFollowupPhase(value.phase)
  );
}

function isFollowupCapability(value: unknown): value is FollowupCapability {
  if (!isRecord(value) || typeof value.enabled !== 'boolean') return false;
  if (value.enabled === true) return true;
  return isPluginFailureCode(value.reason);
}

function isProposalStatementFields(value: Record<string, unknown>): value is Record<string, unknown> & ProposalStatement {
  if (
    typeof value.statementId !== 'string' ||
    typeof value.seatId !== 'string' ||
    !isNonNegativeInteger(value.inputVersion)
  ) {
    return false;
  }
  if (value.kind === 'proposal') {
    return true;
  }
  if (value.kind === 'discussion') {
    return (
      isDiscussionStance(value.stance) &&
      typeof value.roundId === 'string' &&
      typeof value.candidateId === 'string' &&
      isPositiveInteger(value.candidateRevision)
    );
  }
  if (value.kind === 'followup_answer') {
    return (
      typeof value.requestId === 'string' &&
      typeof value.referenceStatementId === 'string' &&
      (value.candidate === undefined || isDiscussionRef(value.candidate))
    );
  }
  return false;
}

function isStatementSummaryItem(
  value: unknown
): value is StatementsWindow['items'][number] {
  return (
    isRecord(value) &&
    isProposalStatementFields(value) &&
    typeof value.preview === 'string'
  );
}

function isStatementsWindow(value: unknown): value is StatementsWindow {
  return (
    isRecord(value) &&
    Array.isArray(value.items) &&
    value.items.every(isStatementSummaryItem) &&
    (value.nextCursor === null || isNonNegativeInteger(value.nextCursor))
  );
}

function isStatementPage(value: unknown): value is StatementPage {
  return (
    isRecord(value) &&
    isProposalStatementFields(value) &&
    typeof value.text === 'string' &&
    (value.nextOffset === null || isNonNegativeInteger(value.nextOffset)) &&
    (value.suggestion === undefined || typeof value.suggestion === 'string')
  );
}

function isDecisionStatement(value: unknown): value is DecisionStatement {
  return isRecord(value) && isProposalStatementFields(value) && typeof value.text === 'string' &&
    (value.suggestion === undefined || typeof value.suggestion === 'string');
}

function isDecisionRound(value: unknown): value is DecisionRound {
  return isRecord(value) && isDiscussionRound(value.round) && typeof value.scopeConfirmation === 'string' &&
    isStringArray(value.materialStatementIds) && isMeetingPhase(value.phase) &&
    (value.conclusion === undefined || isMeetingConclusion(value.conclusion)) &&
    Array.isArray(value.seatProgress) && value.seatProgress.every(isSeatProgressEntry) && isMeetingBudget(value.budget);
}

function isDecisionPackageResult(value: unknown): value is DecisionPackageResult {
  if (!isRecord(value) || typeof value.markdown !== 'string' || !isRecord(value.package)) return false;
  const data = value.package;
  return isNonNegativeInteger(data.readAt) && isMeetingHistory(data.meeting) && data.meeting.closedAt !== null &&
    Array.isArray(data.rounds) && data.rounds.every(isDecisionRound) &&
    Array.isArray(data.statements) && data.statements.every(isDecisionStatement) &&
    Array.isArray(data.followups) && data.followups.every(isFollowupDetail);
}

function isConfigurationSnapshot(value: unknown): value is ConfigurationSnapshot {
  return (
    isRecord(value) &&
    isPanelProject(value.project) &&
    isNonNegativeInteger(value.revision) &&
    (value.configuration === null || isPreparationConfiguration(value.configuration))
  );
}

function isConfigurationSaved(value: unknown): value is ConfigurationSaved {
  return (
    isRecord(value) &&
    isProjectIdentity(value.project) &&
    isNonNegativeInteger(value.revision)
  );
}

function isFieldError(value: unknown): value is FieldError {
  return (
    isRecord(value) &&
    typeof value.field === 'string' &&
    typeof value.code === 'string' &&
    VALID_FIELD_ERROR_CODES.has(value.code as FieldError['code']) &&
    typeof value.message === 'string'
  );
}

function isPluginFailureCode(value: unknown): value is PluginFailureCode {
  return typeof value === 'string' && VALID_FAILURE_CODES.has(value as PluginFailureCode);
}

export function isPanelChangedPayload(value: unknown): value is PanelChangedPayload {
  return isRecord(value) && typeof value.projectId === 'string' && value.projectId.length > 0;
}

export function detectOrcaHostBridge(globalObj: unknown): OrcaFrameHostBridge | null {
  if (!isRecord(globalObj)) return null;
  const orcaVal = globalObj.orca;
  if (!isRecord(orcaVal)) return null;
  const pluginVal = orcaVal.plugin;
  if (!isRecord(pluginVal) || typeof pluginVal.request !== 'function') {
    return null;
  }
  return orcaVal as unknown as OrcaFrameHostBridge;
}

export function parsePluginResult<T>(
  raw: unknown,
  validateValue: (value: unknown) => value is T
): ClientCallResult<T> {
  if (!isRecord(raw)) {
    return {
      ok: false,
      error: {
        code: 'invalid_response',
        message: '插件服务返回了无法解析的响应。'
      }
    };
  }

  if (raw.contractVersion !== contractVersion) {
    return {
      ok: false,
      error: {
        code: 'contract_version_unsupported',
        message: `插件接口版本不兼容（期望 v${contractVersion}，实际 ${String(raw.contractVersion)}）。`
      }
    };
  }

  if (raw.ok === true) {
    if (!validateValue(raw.value)) {
      return {
        ok: false,
        error: {
          code: 'invalid_response',
          message: '插件返回数据格式不符合预期，已停止加载。'
        }
      };
    }
    return { ok: true, value: raw.value };
  }

  if (raw.ok === false && isRecord(raw.error)) {
    const code = isPluginFailureCode(raw.error.code) ? raw.error.code : 'invalid_response';
    const message =
      typeof raw.error.message === 'string' && raw.error.message.length > 0
        ? raw.error.message
        : `请求失败（${String(raw.error.code ?? 'unknown')}）`;
    const fields =
      Array.isArray(raw.error.fields) && raw.error.fields.every(isFieldError)
        ? raw.error.fields
        : undefined;
    return {
      ok: false,
      error: fields ? { code, message, fields } : { code, message }
    };
  }

  return {
    ok: false,
    error: {
      code: 'invalid_response',
      message: '插件响应缺少有效状态字段。'
    }
  };
}

function formatTransportError(err: unknown): ClientError {
  if (err instanceof Error) {
    const rawCode = isRecord(err) && typeof err.code === 'string' ? err.code : '';
    const detail = rawCode ? `${err.message}（${rawCode}）` : err.message;
    return {
      code: 'transport_error',
      message: detail || '与插件后台通信失败或结果不明。'
    };
  }
  return {
    code: 'transport_error',
    message: typeof err === 'string' && err.length > 0 ? err : '与插件后台通信失败或结果不明。'
  };
}

export function createRefraClient(bridge: OrcaFrameHostBridge): RefraPluginClient {
  return {
    async readIntegration(): Promise<ClientCallResult<IntegrationStatus>> {
      try {
        const raw = await bridge.plugin.request(integrationRequests.read);
        return parseIntegrationStatus(raw);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async planIntegration(
      operation: IntegrationOperation
    ): Promise<ClientCallResult<IntegrationPlanView>> {
      if (operation !== 'install' && operation !== 'remove') {
        return {
          ok: false,
          error: { code: 'invalid_input', message: '安装计划操作类型无效。' }
        };
      }
      try {
        const input: IntegrationPlanInput = { operation };
        const raw = await bridge.plugin.request(integrationRequests.plan, input);
        return parseIntegrationPlanView(raw, operation);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async applyIntegration(planId: string): Promise<ClientCallResult<IntegrationStatus>> {
      if (typeof planId !== 'string' || planId.trim().length === 0 || planId.length > 128) {
        return {
          ok: false,
          error: { code: 'invalid_input', message: '缺少有效的安装计划标识。' }
        };
      }
      try {
        const input: IntegrationConfirmation = { planId };
        const raw = await bridge.plugin.request(integrationRequests.apply, input);
        return parseIntegrationStatus(raw);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async removeIntegration(planId: string): Promise<ClientCallResult<IntegrationRemoval>> {
      if (typeof planId !== 'string' || planId.trim().length === 0 || planId.length > 128) {
        return {
          ok: false,
          error: { code: 'invalid_input', message: '缺少有效的移除计划标识。' }
        };
      }
      try {
        const input: IntegrationConfirmation = { planId };
        const raw = await bridge.plugin.request(integrationRequests.remove, input);
        return parseIntegrationRemoval(raw);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async readPanel(): Promise<ClientCallResult<PanelSnapshot>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.readPanel);
        return parsePluginResult(raw, isPanelSnapshot);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async readConfiguration(): Promise<ClientCallResult<ConfigurationSnapshot>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.readConfiguration);
        return parsePluginResult(raw, isConfigurationSnapshot);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async saveConfiguration(
      input: SaveConfigurationInput
    ): Promise<ClientCallResult<ConfigurationSaved>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.saveConfiguration, input);
        return parsePluginResult(raw, isConfigurationSaved);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async listAvailableAgents(): Promise<ClientCallResult<AvailableAgents>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.listAvailableAgents);
        return parsePluginResult(raw, isAvailableAgents);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async listStatements(query: StatementsQuery): Promise<ClientCallResult<StatementsWindow>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.listStatements, query);
        return parsePluginResult(raw, isStatementsWindow);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async readStatement(query: StatementQuery): Promise<ClientCallResult<StatementPage>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.readStatement, query);
        return parsePluginResult(raw, isStatementPage);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async readMeeting(meetingId: string, roundId?: string): Promise<ClientCallResult<MeetingHistory>> {
      try {
        const input = roundId ? { meetingId, roundId } : { meetingId };
        const raw = await bridge.plugin.request(pluginRequests.readMeeting, input);
        return parsePluginResult(raw, isMeetingHistory);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async readDecisionPackage(meetingId: string): Promise<ClientCallResult<DecisionPackageResult>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.readDecisionPackage, { meetingId });
        return parsePluginResult(raw, isDecisionPackageResult);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async listHistory(
      query: MeetingHistoryListQuery = {}
    ): Promise<ClientCallResult<MeetingHistoryList>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.listHistory, query);
        return parsePluginResult(raw, isMeetingHistoryList);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async followupCapability(
      target: FollowupTarget
    ): Promise<ClientCallResult<FollowupCapability>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.followupCapability, target);
        return parsePluginResult(raw, isFollowupCapability);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async submitFollowup(input: FollowupSubmit): Promise<ClientCallResult<FollowupSubmitted>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.submitFollowup, input);
        return parsePluginResult(raw, isFollowupSubmitted);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async listFollowups(query: FollowupListQuery): Promise<ClientCallResult<FollowupList>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.listFollowups, query);
        return parsePluginResult(raw, isFollowupList);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    async readFollowup(query: FollowupReadQuery): Promise<ClientCallResult<FollowupDetail>> {
      try {
        const raw = await bridge.plugin.request(pluginRequests.readFollowup, query);
        return parsePluginResult(raw, isFollowupDetail);
      } catch (err) {
        return { ok: false, error: formatTransportError(err) };
      }
    },

    subscribePanelChanged(handler: (payload: PanelChangedPayload) => void): OrcaDisposable {
      if (typeof bridge.plugin.on !== 'function') {
        return { dispose() {} };
      }
      return bridge.plugin.on(panelChanged, (rawPayload) => {
        if (isPanelChangedPayload(rawPayload)) {
          handler(rawPayload);
        }
      });
    }
  };
}
