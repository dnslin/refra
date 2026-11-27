import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
  type FollowupCapability,
  type FollowupDetail,
  type FollowupItem,
  type FollowupListQuery,
  type FollowupReadQuery,
  type FollowupSubmit,
  type FollowupTarget,
  type MeetingHistory,
  type MeetingSummary,
  type PanelProject,
  type PanelSnapshot,
  type PreparationConfiguration,
  type StatementPage,
  type StatementQuery,
  type StatementsQuery,
  type StatementsWindow
} from '../src/shared/plugin-contract.ts';
import type { OrcaFrameHostBridge } from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-followup-01',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

const DUPLICATE_AGENT_CONFIG: PreparationConfiguration = {
  topic: '定向追问真实链路验收',
  constraints: '保留首尾空格与多行正文',
  maxDiscussionRounds: 3,
  seats: [
    { seatId: 'seat-claude-1', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-claude-2', displayName: '安全席位', agent: 'claude', role: '反方评审' },
    { seatId: 'seat-codex-1', displayName: '工程席位', agent: 'codex', role: '工程实现' }
  ]
};

function makeActiveMeetingSnapshot(
  overrides: Partial<MeetingSummary> & { revision?: number } = {}
): PanelSnapshot {
  const { revision = 1, ...meetingOverrides } = overrides;
  return {
    project: TEST_PROJECT,
    revision,
    state: 'meeting',
    binding: 'bound',
    meetingId: 'mtg-fu-001',
    inputVersion: 2,
    topic: DUPLICATE_AGENT_CONFIG.topic,
    phase: 'discussion_running',
    dispatchedCount: 3,
    answeredCount: 2,
    budget: { callLimit: 6, concurrencyLimit: 1, reservedCount: 5 },
    seatProgress: [
      { seatId: 'seat-claude-1', status: 'answered' },
      { seatId: 'seat-claude-2', status: 'answered' },
      { seatId: 'seat-codex-1', status: 'waiting' }
    ],
    configurationRevision: 1,
    configuration: DUPLICATE_AGENT_CONFIG,
    discussion: {
      roundId: 'rnd-fu-1',
      roundNumber: 1,
      allocatedCallLimit: 3,
      additionalCallLimit: 0,
      concurrencyLimit: 1,
      reservedCount: 2,
      candidate: {
        candidateId: 'cand-fu-1',
        revision: 1,
        inputVersion: 2,
        text: '候选方案 v1：持久队列 + 原主持受理派发。',
        sourceStatementIds: ['stmt-old-v1']
      }
    },
    ...meetingOverrides
  };
}

function createFollowupBridge(options: {
  panel: PanelSnapshot;
  statements?: (query: StatementsQuery) => Promise<unknown> | unknown;
  readStatement?: (query: StatementQuery) => Promise<unknown> | unknown;
  capability?: (target: FollowupTarget) => Promise<unknown> | unknown;
  submitFollowup?: (input: FollowupSubmit) => Promise<unknown> | unknown;
  listFollowups?: (query: FollowupListQuery) => Promise<unknown> | unknown;
  readFollowup?: (query: FollowupReadQuery) => Promise<unknown> | unknown;
  historyItems?: {
    meetingId: string;
    closedAt: number;
    topic: string;
    seatCount: number;
    outcome: 'consensus' | 'disagreement' | null;
  }[];
  readMeeting?: (meetingId: string) => Promise<unknown> | unknown;
}) {
  let panel = options.panel;
  const submittedPayloads: FollowupSubmit[] = [];
  const capabilityTargets: FollowupTarget[] = [];

  const bridge: OrcaFrameHostBridge = {
    plugin: {
      async request(name: string, input?: unknown): Promise<unknown> {
        if (name === pluginRequests.listAvailableAgents) {
          return { contractVersion, ok: true, value: { agents: TEST_CATALOG } };
        }
        if (name === pluginRequests.readPanel) {
          return { contractVersion, ok: true, value: panel };
        }
        if (name === pluginRequests.readConfiguration) {
          return {
            contractVersion,
            ok: true,
            value: { project: TEST_PROJECT, revision: 1, configuration: DUPLICATE_AGENT_CONFIG }
          };
        }
        if (name === pluginRequests.listHistory) {
          return {
            contractVersion,
            ok: true,
            value: { items: options.historyItems ?? [], nextCursor: null }
          };
        }
        if (name === pluginRequests.readMeeting) {
          const req = input as { meetingId: string };
          if (options.readMeeting) return await options.readMeeting(req.meetingId);
          return {
            contractVersion,
            ok: false,
            error: { code: 'meeting_not_found', message: '未找到会议' }
          };
        }
        if (name === pluginRequests.listStatements) {
          if (options.statements) return await options.statements(input as StatementsQuery);
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }
        if (name === pluginRequests.readStatement) {
          if (options.readStatement) return await options.readStatement(input as StatementQuery);
          return {
            contractVersion,
            ok: false,
            error: { code: 'statement_not_found', message: '未找到发言' }
          };
        }
        if (name === pluginRequests.followupCapability) {
          const target = input as FollowupTarget;
          capabilityTargets.push(structuredClone(target));
          if (options.capability) return await options.capability(target);
          return { contractVersion, ok: true, value: { enabled: true } satisfies FollowupCapability };
        }
        if (name === pluginRequests.submitFollowup) {
          const payload = input as FollowupSubmit;
          submittedPayloads.push(structuredClone(payload));
          if (options.submitFollowup) return await options.submitFollowup(payload);
          return {
            contractVersion,
            ok: true,
            value: { requestId: payload.requestId, phase: 'queued' }
          };
        }
        if (name === pluginRequests.listFollowups) {
          if (options.listFollowups) return await options.listFollowups(input as FollowupListQuery);
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }
        if (name === pluginRequests.readFollowup) {
          if (options.readFollowup) return await options.readFollowup(input as FollowupReadQuery);
          return {
            contractVersion,
            ok: false,
            error: { code: 'followup_not_found', message: '未找到追问' }
          };
        }
        throw new Error(`Unexpected request: ${name}`);
      }
    }
  };

  return {
    bridge,
    submittedPayloads,
    capabilityTargets,
    setPanel(next: PanelSnapshot) {
      panel = next;
    }
  };
}

describe('formal Orca plugin targeted follow-up UI (real contract, no simulated dispatch)', () => {
  it('verifies composer slot in index.html, quote selection, duplicate-agent seat selection, switch guard, and collapse restore bar', async () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.equal(html.includes('id="composer-slot"'), true);
    assert.equal(html.includes('id="i-reply"'), true);
    assert.equal(html.includes('id="i-arrow"'), true);
    assert.equal(html.includes('id="i-clock"'), true);

    const statements: StatementsWindow['items'] = [
      {
        statementId: 'stmt-old-v1',
        seatId: 'seat-claude-1',
        inputVersion: 1,
        kind: 'proposal',
        preview: '旧输入版本 v1 的首轮提案'
      },
      {
        statementId: 'stmt-v2-a',
        seatId: 'seat-claude-1',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-fu-1',
        candidateId: 'cand-fu-1',
        candidateRevision: 1,
        preview: '架构席位当前版本 v2 发言'
      },
      {
        statementId: 'stmt-v2-b',
        seatId: 'seat-claude-2',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'object',
        roundId: 'rnd-fu-1',
        candidateId: 'cand-fu-1',
        candidateRevision: 1,
        preview: '安全席位当前版本 v2 反对意见'
      }
    ];

    const env = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      statements: () => ({ contractVersion, ok: true, value: { items: statements, nextCursor: null } })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Current round shows current inputVersion statement with 请成员回应; older inputVersion proposal on 首轮 step MUST NOT be askable
    const initialView = renderPluginPanelView(controller.getState());
    assert.equal(initialView.bodyHtml.includes('data-action="ask-followup" data-statement-id="stmt-v2-a"'), true);
    controller.selectRoundStep('proposals');
    const proposalsView = renderPluginPanelView(controller.getState());
    assert.equal(proposalsView.bodyHtml.includes('较早版本发言（不可追问）'), true);
    assert.equal(proposalsView.bodyHtml.includes('data-action="ask-followup" data-statement-id="stmt-old-v1"'), false);
    controller.selectRoundStep('round:1');

    // Attempting to open composer on stale inputVersion statement is ignored
    await controller.openFollowupComposer('stmt-old-v1');
    assert.equal(controller.getState().followupDraft, null);

    // Open composer on stmt-v2-a -> selects a seat from current meeting (different from author seat-claude-1!)
    await controller.openFollowupComposer('stmt-v2-a');
    const draft1 = controller.getState().followupDraft;
    assert.ok(draft1);
    assert.equal(draft1.scope.referenceStatementId, 'stmt-v2-a');
    assert.equal(draft1.targetSeatId, 'seat-claude-2'); // same agent 'claude' but distinct seat!
    assert.ok(draft1.requestId.length > 0);

    // Composer compacts member strip into pills so reading area isn't squeezed
    const openView = renderPluginPanelView(controller.getState());
    assert.equal(openView.bodyHtml.includes('member-compact-pills'), true);
    assert.equal(openView.composerHtml.includes('引用 架构席位'), true);
    assert.equal(openView.composerHtml.includes('安全席位'), true);
    assert.equal(openView.composerHtml.includes('工程席位'), true);
    assert.equal(
      openView.composerHtml.includes('data-action="select-followup-target" data-seat-id="seat-claude-2" aria-pressed="true"'),
      true
    );
    // Technical IDs must not appear in visible composer text
    assert.equal(openView.composerHtml.includes(draft1.requestId), false);

    // Enter verbatim draft with leading/trailing spaces, multiline, emoji -> switch to another quote triggers guard!
    const verbatim = '  第一行：请说明重入保护？\n第二行：含 emoji 🚀  ';
    controller.setFollowupQuestion(verbatim);
    await controller.openFollowupComposer('stmt-v2-b');
    assert.equal(controller.getState().followupDraft?.scope.referenceStatementId, 'stmt-v2-a');
    assert.equal(controller.getState().followupDraft?.pendingSwitchStatementId, 'stmt-v2-b');
    assert.equal(controller.getState().followupDraft?.question, verbatim);
    assert.equal(
      renderPluginPanelView(controller.getState()).composerHtml.includes('清空草稿并切换'),
      true
    );

    // Cancel switch keeps original quote and draft
    controller.cancelSwitchFollowup();
    assert.equal(controller.getState().followupDraft?.pendingSwitchStatementId, null);
    assert.equal(controller.getState().followupDraft?.question, verbatim);

    // Collapse preserves non-empty draft in restore bar; resume restores verbatim
    controller.collapseFollowupComposer();
    assert.equal(controller.getState().followupDraft?.open, false);
    const collapsedView = renderPluginPanelView(controller.getState());
    assert.equal(collapsedView.composerHtml.includes('id="followup-draft-restore"'), true);
    assert.equal(collapsedView.composerHtml.includes('继续编辑'), true);

    await controller.resumeFollowupDraft();
    assert.equal(controller.getState().followupDraft?.open, true);
    assert.equal(controller.getState().followupDraft?.question, verbatim);

    // Confirm switch clears draft and creates new scope + new requestId
    await controller.openFollowupComposer('stmt-v2-b');
    await controller.confirmSwitchFollowup();
    const draft2 = controller.getState().followupDraft;
    assert.ok(draft2);
    assert.equal(draft2.scope.referenceStatementId, 'stmt-v2-b');
    assert.equal(draft2.question, '');
    assert.notEqual(draft2.requestId, draft1.requestId);
  });

  it('prevents double-click submit, reuses exact requestId & payload after unknown failure, and distinguishes reminder=sent from dispatched and answered', async () => {
    let submitCall = 0;
    let signalFirstSubmitStarted!: () => void;
    const firstSubmitStarted = new Promise<void>((resolve) => {
      signalFirstSubmitStarted = resolve;
    });
    let resolveFirstSubmit!: (val: unknown) => void;
    const firstSubmitDeferred = new Promise((resolve) => {
      resolveFirstSubmit = resolve;
    });

    let serverFollowups: FollowupItem[] = [];
    const serverDetails = new Map<string, FollowupDetail>();
    let serverStatements: StatementsWindow['items'] = [
      {
        statementId: 'stmt-v2-a',
        seatId: 'seat-claude-1',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-fu-1',
        candidateId: 'cand-fu-1',
        candidateRevision: 1,
        preview: '架构席位当前版本 v2 发言'
      }
    ];

    let allowNewFollowups = true;
    const env = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      capability: () => ({ contractVersion, ok: true, value: allowNewFollowups
        ? { enabled: true } : { enabled: false, reason: 'budget_exhausted' } }),
      statements: () => ({ contractVersion, ok: true, value: { items: serverStatements, nextCursor: null } }),
      listFollowups: () => ({
        contractVersion,
        ok: true,
        value: { items: structuredClone(serverFollowups), nextCursor: null }
      }),
      readFollowup: (q) => {
        const d = serverDetails.get(q.requestId);
        return d
          ? { contractVersion, ok: true, value: d }
          : { contractVersion, ok: false, error: { code: 'followup_not_found', message: '未找到' } };
      },
      submitFollowup: (payload) => {
        submitCall += 1;
        if (submitCall === 1) {
          signalFirstSubmitStarted();
          return firstSubmitDeferred;
        }
        const item: FollowupItem = {
          meetingId: payload.meetingId,
          inputVersion: payload.inputVersion,
          referenceStatementId: payload.referenceStatementId,
          targetSeatId: payload.targetSeatId,
          requestId: payload.requestId,
          phase: 'queued',
          createdAt: Date.UTC(2026, 10, 25, 8, 0, 0),
          reminder: 'sent'
        };
        serverFollowups = [item];
        serverDetails.set(payload.requestId, { ...item, question: payload.question });
        return { contractVersion, ok: true, value: { requestId: payload.requestId, phase: 'queued' } };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.openFollowupComposer('stmt-v2-a');
    await controller.setFollowupTargetSeat('seat-codex-1');

    const verbatimQuestion = '  请补充幂等键冲突时的处理路径。\n支持 emoji ✅  ';
    controller.setFollowupQuestion(verbatimQuestion);
    const stableRequestId = controller.getState().followupDraft!.requestId;

    // Trigger submit and immediately double-click -> second call MUST be ignored while in flight
    const p1 = controller.submitFollowup();
    await firstSubmitStarted;
    assert.equal(await controller.submitFollowup(), false);
    assert.equal(submitCall, 1);

    // Simulate transport timeout (unknown outcome) -> draft + stable requestId MUST be preserved
    resolveFirstSubmit({
      contractVersion,
      ok: false,
      error: { code: 'receipt_pending', message: '提交结果不明' }
    });
    assert.equal(await p1, false);
    assert.equal(controller.getState().followupDraft?.requestId, stableRequestId);
    assert.equal(controller.getState().followupDraft?.question, verbatimQuestion);
    assert.equal(controller.getState().followupDraft?.submitError?.retrySameRequest, true);
    controller.setFollowupQuestion('不能改变已提交的问题');
    await controller.setFollowupTargetSeat('seat-claude-1');
    controller.cancelFollowupComposer();
    assert.equal(controller.getState().followupDraft?.question, verbatimQuestion);
    assert.equal(controller.getState().followupDraft?.targetSeatId, 'seat-codex-1');
    assert.equal(controller.getState().followupDraft?.requestId, stableRequestId);
    allowNewFollowups = false;
    await controller.resumeFollowupDraft();
    const retryHtml = renderPluginPanelView(controller.getState()).composerHtml;
    const retryButton = /<button[^>]*id="followup-submit-btn"[^>]*>/.exec(retryHtml);
    assert.ok(retryButton);
    assert.equal(retryButton[0].includes('disabled'), false);
    assert.match(renderPluginPanelView(controller.getState()).composerHtml, /<textarea[^>]*id="followup-question-input"[^>]*disabled/);
    assert.equal(
      renderPluginPanelView(controller.getState()).composerHtml.includes('重试原请求'),
      true
    );

    // Retry reuses the EXACT same requestId and verbatim question
    assert.equal(await controller.submitFollowup(), true);
    assert.equal(submitCall, 2);
    assert.equal(env.submittedPayloads[0]?.requestId, stableRequestId);
    assert.equal(env.submittedPayloads[1]?.requestId, stableRequestId);
    assert.equal(env.submittedPayloads[1]?.question, verbatimQuestion);
    assert.equal(controller.getState().followupDraft, null);

    // reminder='sent' MUST show 已排队 & explicitly NOT dispatched!
    const queuedView = renderPluginPanelView(controller.getState());
    assert.equal(queuedView.bodyHtml.includes('1 条追问待答'), true);
    assert.equal(queuedView.bodyHtml.includes('已排队'), true);
    assert.equal(queuedView.bodyHtml.includes('尚未派发给成员'), true);
    assert.equal(queuedView.bodyHtml.includes('已派发</span>'), false);

    // Server advances follow-up to dispatched -> now shows 已派发 & member busy
    serverFollowups = [{ ...serverFollowups[0]!, phase: 'dispatched' }];
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const dispatchedView = renderPluginPanelView(controller.getState());
    assert.equal(dispatchedView.bodyHtml.includes('已派发</span>'), true);
    assert.equal(dispatchedView.bodyHtml.includes('追问处理中'), true);

    // Server records official followup_answer -> shows question + quote jump, does NOT inflate round/votes
    serverFollowups = [
      { ...serverFollowups[0]!, phase: 'answered', answerStatementId: 'stmt-ans-1' }
    ];
    serverStatements = [
      ...serverStatements,
      {
        statementId: 'stmt-ans-1',
        seatId: 'seat-codex-1',
        inputVersion: 2,
        kind: 'followup_answer',
        requestId: stableRequestId,
        referenceStatementId: 'stmt-v2-a',
        preview: '冲突时校验 payload 哈希一致返回原回执，不一致返回 request_id_conflict。'
      }
    ];
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const answeredView = renderPluginPanelView(controller.getState());
    assert.equal(answeredView.bodyHtml.includes('定向回答'), true);
    assert.equal(answeredView.bodyHtml.includes('请补充幂等键冲突时的处理路径。'), true);
    assert.equal(answeredView.bodyHtml.includes('引用 架构席位'), true);
    assert.equal(answeredView.bodyHtml.includes('定位原文'), true);
    assert.equal(answeredView.bodyHtml.includes('条追问待答'), false);
    assert.equal(answeredView.bodyHtml.includes('已达成全员共识'), false);
  });

  it('locates out-of-page referenced statements via bounded readStatement and ignores stale out-of-order locate responses', async () => {
    let readCall = 0;
    let signalFirstLocateStarted!: () => void;
    const firstLocateStarted = new Promise<void>((resolve) => {
      signalFirstLocateStarted = resolve;
    });
    let resolveStaleLocate!: (val: unknown) => void;
    const staleLocateDeferred = new Promise((resolve) => {
      resolveStaleLocate = resolve;
    });

    const env = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      statements: () => ({
        contractVersion,
        ok: true,
        value: {
          items: [
            {
              statementId: 'stmt-ans-page2',
              seatId: 'seat-codex-1',
              inputVersion: 2,
              kind: 'followup_answer',
              requestId: 'req-out-1',
              referenceStatementId: 'stmt-page0-origin',
              preview: '基于第 0 页原文的正式定向回答。'
            }
          ],
          nextCursor: null
        }
      }),
      readStatement: (query) => {
        readCall += 1;
        if (query.statementId === 'stmt-slow-old') {
          signalFirstLocateStarted();
          return staleLocateDeferred;
        }
        const page: StatementPage = {
          statementId: query.statementId,
          seatId: 'seat-claude-1',
          inputVersion: 1,
          kind: 'proposal',
          text: '这是位于早期分页之外的完整原文内容 🚀，可一键定位回看。',
          nextOffset: null
        };
        return { contractVersion, ok: true, value: page };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Start slow out-of-page locate #1, then immediately trigger locate #2 (fast)
    const slowLocate = controller.locateStatement('stmt-slow-old');
    await firstLocateStarted;
    await controller.locateStatement('stmt-page0-origin');

    // Stale locate #1 resolves late -> MUST be ignored!
    resolveStaleLocate({
      contractVersion,
      ok: true,
      value: {
        statementId: 'stmt-slow-old',
        seatId: 'seat-claude-2',
        inputVersion: 1,
        kind: 'proposal',
        text: '过期原文不应覆盖最新定位',
        nextOffset: null
      } satisfies StatementPage
    });
    await slowLocate;

    assert.equal(readCall, 2);
    assert.equal(controller.getState().locatedStatement, 'stmt-page0-origin');
    const locatedHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(locatedHtml.includes('statement-reader'), true);
    assert.equal(locatedHtml.includes('这是位于早期分页之外的完整原文内容 🚀'), true);
    assert.equal(locatedHtml.includes('过期原文不应覆盖最新定位'), false);

    controller.dismissLocatedStatement();
    assert.equal(controller.getState().locatedStatement, null);
    assert.equal(controller.getState().readerStatementId, null);
  });

  it('reflects server capability refusals (permission_required, budget_exhausted, discussion_not_ready, busy target) and keeps closed history strictly read-only', async () => {
    const baseStatements: StatementsWindow['items'] = [
      {
        statementId: 'stmt-cur-1',
        seatId: 'seat-claude-1',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-fu-1',
        candidateId: 'cand-fu-1',
        candidateRevision: 1,
        preview: '当前发言'
      }
    ];

    // 1. permission_required -> explicit unavailability notice, no active ask button
    const permEnv = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      statements: () => ({ contractVersion, ok: true, value: { items: baseStatements, nextCursor: null } }),
      capability: () => ({
        contractVersion,
        ok: true,
        value: { enabled: false, reason: 'permission_required' } satisfies FollowupCapability
      })
    });
    const permCtrl = createPluginPanelController(permEnv.bridge);
    await permCtrl.load();
    const permHtml = renderPluginPanelView(permCtrl.getState()).bodyHtml;
    assert.equal(permHtml.includes('未获自动提醒原主持权限'), true);
    assert.equal(permHtml.includes('data-action="ask-followup"'), false);

    // 2. budget_exhausted -> explicit budget notice, no active ask button
    const budgetEnv = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      statements: () => ({ contractVersion, ok: true, value: { items: baseStatements, nextCursor: null } }),
      capability: () => ({
        contractVersion,
        ok: true,
        value: { enabled: false, reason: 'budget_exhausted' } satisfies FollowupCapability
      })
    });
    const budgetCtrl = createPluginPanelController(budgetEnv.bridge);
    await budgetCtrl.load();
    assert.equal(
      renderPluginPanelView(budgetCtrl.getState()).bodyHtml.includes('调用预算已用尽'),
      true
    );

    // 3. Round-1 blind proposals (discussion_not_ready) -> explicit blind-proposal refusal
    const r1Env = createFollowupBridge({
      panel: makeActiveMeetingSnapshot({ phase: 'proposals_running', inputVersion: 1, discussion: undefined }),
      statements: () => ({
        contractVersion,
        ok: true,
        value: {
          items: [
            {
              statementId: 'stmt-r1',
              seatId: 'seat-claude-1',
              inputVersion: 1,
              kind: 'proposal',
              preview: '首轮盲提中'
            }
          ],
          nextCursor: null
        }
      }),
      capability: () => ({
        contractVersion,
        ok: true,
        value: { enabled: false, reason: 'discussion_not_ready' } satisfies FollowupCapability
      })
    });
    const r1Ctrl = createPluginPanelController(r1Env.bridge);
    await r1Ctrl.load();
    assert.equal(
      renderPluginPanelView(r1Ctrl.getState()).bodyHtml.includes('盲提阶段暂不可定向追问'),
      true
    );

    // 4. Target busy (followup_pending) on seat-claude-2, but seat-codex-1 is available!
    const busyEnv = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      statements: () => ({ contractVersion, ok: true, value: { items: baseStatements, nextCursor: null } }),
      capability: (target) => ({
        contractVersion,
        ok: true,
        value:
          target.targetSeatId === 'seat-claude-2'
            ? ({ enabled: false, reason: 'followup_pending' } satisfies FollowupCapability)
            : ({ enabled: true } satisfies FollowupCapability)
      })
    });
    const busyCtrl = createPluginPanelController(busyEnv.bridge);
    await busyCtrl.load();
    await busyCtrl.openFollowupComposer('stmt-cur-1');
    // Default seat is seat-claude-2 (busy) -> composer shows busy reason & refuses submit
    assert.equal(
      renderPluginPanelView(busyCtrl.getState()).composerHtml.includes('目标席位当前正在处理任务'),
      true
    );
    busyCtrl.setFollowupQuestion('等待切目标后提问');
    assert.equal(await busyCtrl.submitFollowup(), false);

    // Switch target to seat-codex-1 -> capability re-checks and enables submit cleanly!
    await busyCtrl.setFollowupTargetSeat('seat-codex-1');
    assert.equal(busyCtrl.getState().followupTargetCapability?.enabled, true);
    assert.equal(await busyCtrl.submitFollowup(), true);

    // 5. Closed historical meeting MUST remain strictly read-only (no ask button, no composer)
    const closedDetail: MeetingHistory = {
      meetingId: 'mtg-closed-fu-hist',
      inputVersion: 2,
      topic: '已关闭历史会议',
      phase: 'disagreement',
      dispatchedCount: 3,
      answeredCount: 3,
      budget: { callLimit: 6, concurrencyLimit: 1, reservedCount: 6 },
      seatProgress: [
        { seatId: 'seat-claude-1', status: 'answered' },
        { seatId: 'seat-claude-2', status: 'answered' },
        { seatId: 'seat-codex-1', status: 'answered' }
      ],
      configurationRevision: 1,
      configuration: DUPLICATE_AGENT_CONFIG,
      closedAt: Date.UTC(2026, 10, 25, 7, 0, 0),
      hostSummary: '历史分歧总结'
    };
    const histEnv = createFollowupBridge({
      panel: { project: TEST_PROJECT, revision: 2, state: 'empty', binding: 'bound' },
      historyItems: [
        {
          meetingId: closedDetail.meetingId,
          closedAt: closedDetail.closedAt!,
          topic: closedDetail.topic,
          seatCount: 3,
          outcome: 'disagreement'
        }
      ],
      readMeeting: () => ({ contractVersion, ok: true, value: closedDetail }),
      statements: () => ({ contractVersion, ok: true, value: { items: baseStatements, nextCursor: null } })
    });
    const histCtrl = createPluginPanelController(histEnv.bridge);
    await histCtrl.load();
    histCtrl.setMeetingTab('discussion');
    const histView = renderPluginPanelView(histCtrl.getState());
    assert.equal(histView.bodyHtml.includes('data-action="ask-followup"'), false);
    assert.equal(histView.composerHtml, '');
  });

  it('keeps pagination available when the first followup page contains only completed requests', async () => {
    const completed: FollowupItem[] = Array.from({ length: 10 }, (_, index) => ({
      meetingId: 'mtg-fu-001', inputVersion: 2, referenceStatementId: 'stmt-reference',
      targetSeatId: 'seat-codex-1', requestId: `completed-${index}`,
      phase: 'cancelled', createdAt: 1700000000000 + index, reminder: 'sent'
    }));
    const queued: FollowupDetail = { ...completed[0]!, requestId: 'queued-next-page', phase: 'queued', question: '下一页待答追问正文' };
    const env = createFollowupBridge({
      panel: makeActiveMeetingSnapshot(),
      listFollowups: query => ({ contractVersion, ok: true, value: query.after === undefined
        ? { items: completed, nextCursor: 10 }
        : { items: [queued], nextCursor: null } }),
      readFollowup: () => ({ contractVersion, ok: true, value: queued })
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('data-action="load-more-followups"'), true);
    await controller.loadMoreFollowups();
    const html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(html.includes(queued.question), true);
    assert.equal(html.includes('data-action="load-more-followups"'), false);
  });

  for (const history of [false, true]) {
    it(`reads a located long statement through the shared ${history ? 'history' : 'current'} text cache`, async () => {
      const meeting = makeActiveMeetingSnapshot();
      assert.ok(meeting.state === 'meeting');
      const statementId = 'located-long-body';
      const text = '甲'.repeat(1000) + '乙'.repeat(1000) + '完整尾段';
      const label = { statementId, seatId: 'seat-claude-1', inputVersion: 2, kind: 'proposal' as const };
      const detail: MeetingHistory = { ...meeting, phase: 'stopped', closedAt: 1700000000000 };
      const env = createFollowupBridge({
        panel: history ? { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' } : meeting,
        historyItems: history ? [{ meetingId: meeting.meetingId, closedAt: detail.closedAt!, topic: detail.topic, seatCount: 3, outcome: null }] : [],
        readMeeting: () => ({ contractVersion, ok: true, value: detail }),
        statements: query => ({ contractVersion, ok: true, value: query.after === undefined
          ? { items: [], nextCursor: 1 }
          : { items: [{ ...label, preview: '预览' }], nextCursor: null } }),
        readStatement: query => {
          const offset = query.offset ?? 0;
          const end = Math.min(offset + 1000, text.length);
          return { contractVersion, ok: true, value: { ...label, text: text.slice(offset, end), nextOffset: end < text.length ? end : null } };
        }
      });
      const controller = createPluginPanelController(env.bridge);
      await controller.load();
      if (history) await controller.selectHistoryMeeting(meeting.meetingId);
      await controller.locateStatement(statementId);
      assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('加载后续正文'), true);
      await controller.loadStatementMoreText(statementId);
      await controller.loadStatementMoreText(statementId);
      let html = renderPluginPanelView(controller.getState()).bodyHtml;
      assert.equal(html.includes(text), true);
      assert.equal(html.includes('加载后续正文'), false);
      await controller.locateStatement(statementId);
      await controller.loadMoreStatements();
      html = renderPluginPanelView(controller.getState()).bodyHtml;
      assert.equal(html.includes(text), true);
      assert.equal(html.match(/id="stmt-located-long-body"/g)?.length, 1);
      assert.equal(html.includes('已定位到分页外原文'), false);
    });
  }
});
