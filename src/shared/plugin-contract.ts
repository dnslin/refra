export const contractVersion = 1

export const pluginRequests = {
  readPanel: 'refra.panel.read',
  readConfiguration: 'refra.configuration.read',
  saveConfiguration: 'refra.configuration.save',
  readRuntime: 'refra.runtime.read',
  listAvailableAgents: 'refra.agents.available',
  listStatements: 'refra.statements.list',
  readStatement: 'refra.statement.read',
  readMeeting: 'refra.meeting.read',
  readDecisionPackage: 'refra.decision-package.read',
  listHistory: 'refra.history.list',
  followupCapability: 'refra.followup.capability',
  submitFollowup: 'refra.followup.submit',
  listFollowups: 'refra.followup.list',
  readFollowup: 'refra.followup.read',
} as const

export const panelChanged = 'refra.panel.changed'

export type ProjectIdentity = {
  hostId: string
  projectId: string
  // Opaque in the panel; return the value from a read unchanged when saving.
  workspaceId: string
}

export type PanelProject = ProjectIdentity & { workspaceName: string }

export type AgentKind = string

export type AvailableAgent = { id: AgentKind; name: string; default: boolean }

// This describes agents Orca can launch on the local host, not running sessions.
export type AvailableAgents = { agents: AvailableAgent[] }

export type PreparationSeat = {
  seatId: string
  displayName: string
  agent: AgentKind
  role: string
}

export const defaultMaxDiscussionRounds = 3
export const discussionRoundRange = { min: 1, max: 10 } as const

// Saving these fields prepares an agenda; it does not bind a host or start a meeting.
export type PreparationConfiguration = {
  topic: string
  constraints: string
  seats: PreparationSeat[]
  // Legacy preparations and historical snapshots may omit the setting.
  maxDiscussionRounds?: number
}

export type BindingState = 'bound' | 'expired' | 'unverified'

export type MeetingPhase = 'awaiting_dispatch' | 'proposals_running' | 'needs_attention' | 'proposals_complete' | 'stopped'
  | 'discussion_running' | 'consensus' | 'disagreement'
export type DiscussionRef = { roundId: string; candidateId: string; candidateRevision: number }
export type DiscussionStance = 'endorse' | 'object' | 'abstain'
export type DiscussionVote = { stance: DiscussionStance; reason: string; suggestion?: string }
export type DiscussionRound = {
  roundId: string; roundNumber: number; additionalCallLimit: number; concurrencyLimit: number; reservedCount: number
  allocatedCallLimit?: number
  candidate: { candidateId: string; revision: number; inputVersion: number; text: string; sourceStatementIds: string[] }
}
export type MeetingConclusion = DiscussionRef & {
  inputVersion: number; outcome: 'consensus' | 'disagreement'; statementIds: string[]
}
export type ProposalSeatStatus = 'waiting' | 'reserved' | 'dispatched' | 'answered' | 'failed' | 'unknown'
export type CallLimits = { callLimit: number; concurrencyLimit: number }
export const maxFollowupQuestion = 2000
export type FollowupRef = { requestId: string; referenceStatementId: string; candidate?: DiscussionRef }
export type FollowupTarget = { meetingId: string; inputVersion: number; referenceStatementId: string; targetSeatId: string }
export type FollowupSubmit = FollowupTarget & { requestId: string; question: string }
export type FollowupPhase = 'queued' | 'reserved' | 'dispatched' | 'answered' | 'unknown' | 'failed' | 'cancelled'
export type FollowupReminder = 'pending' | 'sent' | 'unknown' | 'failed'
export type FollowupItem = FollowupTarget & {
  requestId: string; phase: FollowupPhase; createdAt: number; reminder: FollowupReminder
  reason?: PluginFailureCode; answerStatementId?: string
}
export type FollowupDetail = FollowupItem & { question: string; candidate?: DiscussionRef }
export type FollowupListQuery = { meetingId: string; after?: number }
export type FollowupList = { items: FollowupItem[]; nextCursor: number | null }
export type FollowupReadQuery = { meetingId: string; requestId: string }
export type FollowupSubmitted = { requestId: string; phase: FollowupPhase }
export type FollowupCapability = { enabled: true } | { enabled: false; reason: PluginFailureCode }
export type AttemptScope = { meetingId: string; inputVersion: number; seatId: string; attemptId: string; discussion?: DiscussionRef; followup?: FollowupRef }
export type ProposalWork = AttemptScope & { agent: string; dispatchName: string; spec: string;
  artifacts?: { specPath: string; stdoutPath: string; stderrPath: string; summaryPath: string } }
export type ProposalStatement = { statementId: string; seatId: string; inputVersion: number } & (
  | { kind: 'proposal' }
  | ({ kind: 'discussion'; stance: DiscussionStance } & DiscussionRef)
  | { kind: 'followup_answer'; requestId: string; referenceStatementId: string; candidate?: DiscussionRef }
)
export type StatementsQuery = { meetingId: string; after?: number }
export type StatementsWindow = { items: (ProposalStatement & { preview: string })[]; nextCursor: number | null }
export type StatementQuery = { meetingId: string; statementId: string; offset?: number }
export type StatementPage = ProposalStatement & { text: string; nextOffset: number | null; suggestion?: string }

export type MeetingSummary = {
  meetingId: string
  inputVersion: number
  topic: string
  phase: MeetingPhase
  dispatchedCount: number
  answeredCount: number
  budget: (CallLimits & { reservedCount: number }) | null
  seatProgress: { seatId: string; status: ProposalSeatStatus }[]
  configurationRevision: number
  configuration: PreparationConfiguration
  discussion?: DiscussionRound
  conclusion?: MeetingConclusion
}

export type MeetingHistory = MeetingSummary & { closedAt: number | null; hostSummary?: string }

export type DecisionRound = {
  round: DiscussionRound
  scopeConfirmation: string
  materialStatementIds: string[]
  phase: MeetingPhase
  conclusion?: MeetingConclusion
  seatProgress: MeetingSummary['seatProgress']
  budget: MeetingSummary['budget']
}
export type DecisionStatement = ProposalStatement & { text: string; suggestion?: string }
export type DecisionPackage = {
  readAt: number
  meeting: Omit<MeetingHistory, 'closedAt'> & { closedAt: number }
  rounds: DecisionRound[]
  statements: DecisionStatement[]
  followups: FollowupDetail[]
}
export type DecisionPackageResult = { package: DecisionPackage; markdown: string }

export type MeetingHistoryCursor = { closedAt: number; meetingId: string }
export type MeetingHistoryListQuery = { before?: MeetingHistoryCursor }
export type MeetingHistoryListItem = MeetingHistoryCursor & {
  topic: string; seatCount: number; outcome: MeetingConclusion['outcome'] | null
}
// Newest closure first, then descending meeting ID. Pass nextCursor back as before.
export type MeetingHistoryList = { items: MeetingHistoryListItem[]; nextCursor: MeetingHistoryCursor | null }

export type PanelSnapshot = { project: PanelProject; revision: number } & (
  | { state: 'unbound'; reason: 'host_binding_required' | 'host_binding_expired' | 'host_binding_unverified' }
  | { state: 'empty'; binding: 'bound' }
  | ({ state: 'meeting'; binding: BindingState } & MeetingSummary)
)

export type WorkerRuntime = { nodeVersion: string; sqlite: boolean; detail?: string }
export type CreateIntent = { configurationRevision: number; requestId: string; limits?: CallLimits; allowFollowups?: true }
export type HostRecoveryIntent = { meetingId: string; requestId: string; expectedOwner: string; expectedRun: string; confirmation: string }
export type HostRecoveryAction = HostRecoveryIntent & ({ operation: 'recover-host' } | { operation: 'prepare-recover' })
type RecoveryOwner = { handle: string; incarnationId: string; runId: string }
export type HostRecoveryReceipt = { state: 'host_recovered'; meetingId: string; requestId: string; recoveredAt: number;
  oldOwner: RecoveryOwner; newOwner: RecoveryOwner }

export type HostAction =
  | { operation: 'bind' }
  | { operation: 'status' }
  | { operation: 'configuration' }
  | ({ operation: 'create' | 'prepare-create' } & CreateIntent)
  | HostRecoveryAction
  | { operation: 'claim'; meetingId: string; inputVersion: number; seatId: string; requestId: string; discussion?: DiscussionRef }
  | { operation: 'claim-followup'; meetingId: string }
  | { operation: 'open-discussion'; meetingId: string; inputVersion: number; authorizationId: string
      additionalCallLimit: number; allocatedCallLimit?: number; concurrencyLimit: number
      scopeConfirmation: string; candidateText: string; sourceStatementIds: string[] }
  | { operation: 'history'; meetingId: string; roundId?: string }
  | ({ operation: 'statements' } & StatementsQuery)
  | ({ operation: 'statement' } & StatementQuery)
  | ({ operation: 'dispatch'; exitCode: number | null; stdout: string; stderr: string } & AttemptScope)
  | ({ operation: 'report'; messageId: string; taskId: string; dispatchId: string } & AttemptScope)
  | { operation: 'stop'; meetingId: string }
  | { operation: 'close'; meetingId: string; hostSummary?: string }

export type HostReceipt =
  | { state: 'bound' }
  | { state: 'bootstrap_granted'; grantId: string }
  | HostRecoveryReceipt
  | { state: 'unbound' | 'empty' }
  | ({ state: 'configuration' } & ConfigurationSnapshot)
  | ({ state: 'meeting'; binding: BindingState } & MeetingSummary)
  | { state: 'closed'; meetingId: string }
  | { state: 'claimed'; attemptId: string; executionGranted: false }
  | { state: 'no_work' }
  | { state: 'claimed'; attemptId: string; executionGranted: true; work: ProposalWork }
  | { state: 'dispatch_recorded'; attemptId: string; status: 'dispatched' | 'unknown' | 'failed' }
  | { state: 'report_recorded'; statementId: string; phase: MeetingPhase }
  | { state: 'stopped'; meetingId: string }
  | { state: 'discussion_opened'; discussion: DiscussionRound }
  | ({ state: 'history' } & MeetingHistory)
  | ({ state: 'statements' } & StatementsWindow)
  | ({ state: 'statement' } & StatementPage)

export type ConfigurationSnapshot = {
  project: PanelProject
  revision: number
  configuration: PreparationConfiguration | null
}

export type SaveConfigurationInput = {
  project: ProjectIdentity
  expectedRevision: number
  configuration: PreparationConfiguration
}

export type ConfigurationSaved = {
  project: ProjectIdentity
  revision: number
}

export type FieldError = {
  field: string
  code: 'required' | 'invalid' | 'too_long' | 'too_few' | 'too_many' | 'duplicate'
  message: string
}

export type PluginFailureCode = 'invalid_input' | 'project_unresolved' | 'project_changed'
  | 'revision_conflict' | 'storage_unavailable' | 'not_implemented'
  | 'sqlite_unavailable' | 'host_binding_required' | 'host_binding_expired' | 'host_binding_unverified'
  | 'active_meeting_exists' | 'meeting_not_found' | 'meeting_not_closed' | 'meeting_in_flight' | 'request_id_conflict'
  | 'command_id_conflict' | 'command_expired' | 'protocol_invalid' | 'receipt_pending' | 'project_root_unverified'
  | 'agent_catalog_unavailable' | 'agent_unavailable'
  | 'budget_required' | 'budget_exhausted' | 'concurrency_limit' | 'claim_unavailable'
  | 'attempt_mismatch' | 'dispatch_mismatch' | 'report_unverified' | 'report_conflict' | 'statement_not_found'
  | 'discussion_not_ready' | 'discussion_mismatch' | 'materials_too_large'
  | 'discussion_round_limit' | 'host_run_pending'
  | 'permission_required' | 'followup_scope_denied' | 'input_version_stale' | 'meeting_closed' | 'meeting_stopped'
  | 'followup_not_found' | 'followup_pending' | 'followup_timeout' | 'reminder_unavailable' | 'member_failed'
  | 'integration_required' | 'integration_unavailable'

export type PluginResult<T> = { contractVersion: typeof contractVersion } & (
  | { ok: true; value: T }
  | { ok: false; error: { code: PluginFailureCode; message: string; fields?: FieldError[] } }
)

declare module 'orca' {
  interface PluginRequests {
    [pluginRequests.readPanel]: { output: PluginResult<PanelSnapshot> }
    [pluginRequests.readConfiguration]: { output: PluginResult<ConfigurationSnapshot> }
    [pluginRequests.saveConfiguration]: { input: SaveConfigurationInput; output: PluginResult<ConfigurationSaved> }
    [pluginRequests.readRuntime]: { output: PluginResult<WorkerRuntime> }
    [pluginRequests.listAvailableAgents]: { output: PluginResult<AvailableAgents> }
    [pluginRequests.listStatements]: { input: StatementsQuery; output: PluginResult<StatementsWindow> }
    [pluginRequests.readStatement]: { input: StatementQuery; output: PluginResult<StatementPage> }
    [pluginRequests.readMeeting]: { input: { meetingId: string; roundId?: string }; output: PluginResult<MeetingHistory> }
    [pluginRequests.readDecisionPackage]: { input: { meetingId: string }; output: PluginResult<DecisionPackageResult> }
    [pluginRequests.listHistory]: { input: MeetingHistoryListQuery; output: PluginResult<MeetingHistoryList> }
    [pluginRequests.followupCapability]: { input: FollowupTarget; output: PluginResult<FollowupCapability> }
    [pluginRequests.submitFollowup]: { input: FollowupSubmit; output: PluginResult<FollowupSubmitted> }
    [pluginRequests.listFollowups]: { input: FollowupListQuery; output: PluginResult<FollowupList> }
    [pluginRequests.readFollowup]: { input: FollowupReadQuery; output: PluginResult<FollowupDetail> }
  }
  interface PluginPanelEvents {
    [panelChanged]: { projectId: string }
  }
}
