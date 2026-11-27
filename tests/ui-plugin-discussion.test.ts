import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
  type DiscussionRound,
  type MeetingConclusion,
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
import { mapDiscussionStance } from '../src/plugin-meeting-view.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-refra-discussion',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

const TEST_CONFIG: PreparationConfiguration = {
  topic: '交叉讨论、候选修订与收口协议设计',
  constraints: '仅消费服务端权威事实，绝不自动扩轮或伪造共识',
  seats: [
    { seatId: 'seat-arch', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-impl', displayName: '工程席位', agent: 'codex', role: '工程实现' },
    { seatId: 'seat-critic', displayName: '反方席位', agent: 'antigravity', role: '反方评审' }
  ]
};

const ROUND_1_PROPOSALS: StatementsWindow['items'] = [
  {
    statementId: 'stmt-p1',
    seatId: 'seat-arch',
    inputVersion: 1,
    kind: 'proposal',
    preview: '首轮架构提案：采用单一协议真源与修订号投影。'
  },
  {
    statementId: 'stmt-p2',
    seatId: 'seat-impl',
    inputVersion: 1,
    kind: 'proposal',
    preview: '首轮工程提案：所有写操作留给原主持，面板保持只读投影。'
  },
  {
    statementId: 'stmt-p3',
    seatId: 'seat-critic',
    inputVersion: 1,
    kind: 'proposal',
    preview: '首轮反方提案：严防 2 赞成 1 反对被美化为共识。'
  }
];

function makeDiscussionRound(overrides: Partial<DiscussionRound> = {}): DiscussionRound {
  return {
    roundId: 'rnd-uuid-0001',
    roundNumber: 1,
    additionalCallLimit: 3,
    concurrencyLimit: 2,
    reservedCount: 0,
    candidate: {
      candidateId: 'cand-uuid-0001',
      revision: 1,
      inputVersion: 2,
      text: '候选方案 v1：面板按轮次展示首轮提案与交叉表态，共识仅由服务端判定。',
      sourceStatementIds: ['stmt-p1', 'stmt-p2']
    },
    ...overrides
  };
}

function makeMeetingSnapshot(
  overrides: Partial<MeetingSummary> & { binding?: 'bound' | 'expired' | 'unverified'; revision?: number } = {}
): PanelSnapshot {
  const { binding = 'bound', revision = 1, ...meetingOverrides } = overrides;
  return {
    project: TEST_PROJECT,
    revision,
    state: 'meeting',
    binding,
    meetingId: 'mtg-disc-001',
    inputVersion: 1,
    topic: TEST_CONFIG.topic,
    phase: 'proposals_complete',
    dispatchedCount: 3,
    answeredCount: 3,
    budget: { callLimit: 3, concurrencyLimit: 2, reservedCount: 3 },
    seatProgress: [
      { seatId: 'seat-arch', status: 'answered' },
      { seatId: 'seat-impl', status: 'answered' },
      { seatId: 'seat-critic', status: 'answered' }
    ],
    configurationRevision: 1,
    configuration: TEST_CONFIG,
    ...meetingOverrides
  };
}

function createDiscussionBridge(options: {
  panel: PanelSnapshot;
  statements?: (query: StatementsQuery) => Promise<unknown> | unknown;
  readStatement?: (query: StatementQuery) => Promise<unknown> | unknown;
  readMeeting?: (meetingId: string) => Promise<unknown> | unknown;
}) {
  let panel = options.panel;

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
            value: { project: TEST_PROJECT, revision: 1, configuration: TEST_CONFIG }
          };
        }
        if (name === pluginRequests.listStatements) {
          if (options.statements) {
            return await options.statements(input as StatementsQuery);
          }
          return { contractVersion, ok: true, value: { items: ROUND_1_PROPOSALS, nextCursor: null } };
        }
        if (name === pluginRequests.readStatement) {
          if (options.readStatement) {
            return await options.readStatement(input as StatementQuery);
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'statement_not_found', message: '未找到对应发言。' }
          };
        }
        if (name === pluginRequests.readMeeting) {
          const req = input as { meetingId: string };
          if (options.readMeeting) {
            return await options.readMeeting(req.meetingId);
          }
          if (panel.state === 'meeting') {
            const history: MeetingHistory = {
              meetingId: panel.meetingId,
              inputVersion: panel.inputVersion,
              topic: panel.topic,
              phase: panel.phase,
              dispatchedCount: panel.dispatchedCount,
              answeredCount: panel.answeredCount,
              budget: panel.budget,
              seatProgress: panel.seatProgress,
              configurationRevision: panel.configurationRevision,
              configuration: panel.configuration,
              discussion: panel.discussion,
              conclusion: panel.conclusion,
              closedAt: null
            };
            return { contractVersion, ok: true, value: history };
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'meeting_not_found', message: '未找到会议。' }
          };
        }
        throw new Error(`Unexpected request: ${name}`);
      }
    }
  };

  return {
    bridge,
    setPanel(next: PanelSnapshot) {
      panel = next;
    }
  };
}

describe('formal Orca plugin cross-discussion, candidate revisions & evidence-backed conclusion', () => {
  it('transitions from proposals_complete (3/3) to discussion_running (0/3) without reusing round-1 progress or fabricating actions', async () => {
    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        revision: 1,
        phase: 'proposals_complete',
        dispatchedCount: 3,
        answeredCount: 3
      })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // proposals_complete MUST NOT map to consensus even on conclusion tab
    controller.setMeetingTab('conclusion');
    const r1ConclusionView = renderPluginPanelView(controller.getState());
    assert.equal(r1ConclusionView.phasePillText, '首轮已收齐');
    assert.equal(r1ConclusionView.bodyHtml.includes('首轮提案已收齐，待交叉讨论'), true);
    assert.equal(r1ConclusionView.bodyHtml.includes('已达成全员共识'), false);
    assert.equal(r1ConclusionView.bodyHtml.includes('请成员回应'), false);

    // Host opens Cross-Discussion Round 1 -> current round progress resets to 0/3 while Round-1 statements stay preserved
    controller.setMeetingTab('discussion');
    env.setPanel(
      makeMeetingSnapshot({
        revision: 2,
        inputVersion: 2,
        phase: 'discussion_running',
        dispatchedCount: 0,
        answeredCount: 0,
        budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 3 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'waiting' },
          { seatId: 'seat-impl', status: 'waiting' },
          { seatId: 'seat-critic', status: 'waiting' }
        ],
        discussion: makeDiscussionRound({
          roundNumber: 1,
          additionalCallLimit: 3,
          reservedCount: 0
        })
      })
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    const discView = renderPluginPanelView(controller.getState());
    assert.equal(discView.phasePillText, '交叉第 1 轮');
    assert.equal(discView.bodyHtml.includes('交叉第 1 轮'), true);
    assert.equal(discView.bodyHtml.includes('已提交 0/3'), true);
    assert.equal(discView.bodyHtml.includes('已提交 3/3'), false);
    assert.equal(discView.bodyHtml.includes('本轮预算 0/3'), true);
    assert.equal(discView.bodyHtml.includes('累计预算 3/6'), true);
    // Current round explicitly shows 0-progress waiting block without mixing round-1 statements in the same list
    assert.equal(discView.bodyHtml.includes('本轮交叉讨论尚未收到成员表态（0/3）'), true);
    // Active candidate focus bar with clickable Round-1 source links
    assert.equal(discView.bodyHtml.includes('第 1 轮候选'), true);
    assert.equal(discView.bodyHtml.includes('第 1 版'), true);
    assert.equal(discView.bodyHtml.includes('架构席位 · 首轮提案'), true);
    assert.equal(discView.bodyHtml.includes('data-action="locate-statement"'), true);
    // Switching stepper back to 首轮 preserves all Round-1 proposals cleanly
    controller.selectRoundStep('proposals');
    const r1ProposalsView = renderPluginPanelView(controller.getState());
    assert.equal(r1ProposalsView.bodyHtml.includes('首轮独立提案（3）'), true);
    assert.equal(r1ProposalsView.bodyHtml.includes('首轮架构提案：采用单一协议真源与修订号投影。'), true);
    // No raw UUIDs in default view, no fake follow-up/stop/close buttons
    assert.equal(discView.bodyHtml.includes('cand-uuid-0001'), false);
    assert.equal(discView.bodyHtml.includes('rnd-uuid-0001'), false);
    assert.equal(discView.bodyHtml.includes('请成员回应'), false);
    assert.equal(discView.bodyHtml.includes('已达成全员共识'), false);
  });

  it('renders explicit stances, revision progression, suggestions, source jumps, and NEVER shows consensus for 2 endorse + 1 object', async () => {
    assert.deepEqual(mapDiscussionStance('endorse'), { badgeClass: 'is-ok', label: '认可' });
    assert.deepEqual(mapDiscussionStance('object'), { badgeClass: 'is-error', label: '反对' });
    assert.deepEqual(mapDiscussionStance('abstain'), { badgeClass: 'is-muted', label: '弃权' });

    const statements: StatementsWindow['items'] = [
      ...ROUND_1_PROPOSALS,
      // Round 1 (superseded revision 1)
      {
        statementId: 'stmt-d1-arch',
        seatId: 'seat-arch',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-uuid-0001',
        candidateId: 'cand-uuid-0001',
        candidateRevision: 1,
        preview: '第一版结构清晰，建议补充失败回退说明。'
      },
      {
        statementId: 'stmt-d1-critic',
        seatId: 'seat-critic',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'object',
        roundId: 'rnd-uuid-0001',
        candidateId: 'cand-uuid-0001',
        candidateRevision: 1,
        preview: '第一版未区分在途席位与空会议关闭边界，反对直接定稿。'
      },
      // Round 2 (current revision 2): 2 endorse + 1 object -> server concludes disagreement
      {
        statementId: 'stmt-d2-arch',
        seatId: 'seat-arch',
        inputVersion: 3,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-uuid-0002',
        candidateId: 'cand-uuid-0001',
        candidateRevision: 2,
        preview: '第二版已补齐在途与空会议区分，认可。'
      },
      {
        statementId: 'stmt-d2-impl',
        seatId: 'seat-impl',
        inputVersion: 3,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-uuid-0002',
        candidateId: 'cand-uuid-0001',
        candidateRevision: 2,
        preview: '工程实现成本可控，认可第二版。'
      },
      {
        statementId: 'stmt-d2-critic',
        seatId: 'seat-critic',
        inputVersion: 3,
        kind: 'discussion',
        stance: 'object',
        roundId: 'rnd-uuid-0002',
        candidateId: 'cand-uuid-0001',
        candidateRevision: 2,
        preview: '第二版仍缺离线恢复校验细节，维持反对。'
      }
    ];

    const conclusion: MeetingConclusion = {
      roundId: 'rnd-uuid-0002',
      candidateId: 'cand-uuid-0001',
      candidateRevision: 2,
      inputVersion: 3,
      outcome: 'disagreement',
      statementIds: ['stmt-d2-arch', 'stmt-d2-impl', 'stmt-d2-critic']
    };

    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        revision: 4,
        inputVersion: 3,
        phase: 'disagreement',
        dispatchedCount: 3,
        answeredCount: 3,
        budget: { callLimit: 9, concurrencyLimit: 2, reservedCount: 9 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-impl', status: 'answered' },
          { seatId: 'seat-critic', status: 'answered' }
        ],
        discussion: makeDiscussionRound({
          roundId: 'rnd-uuid-0002',
          roundNumber: 2,
          additionalCallLimit: 3,
          reservedCount: 3,
          candidate: {
            candidateId: 'cand-uuid-0001',
            revision: 2,
            inputVersion: 3,
            text: '候选方案 v2：补齐在途不可空关闭说明与轮次预算投影。',
            sourceStatementIds: ['stmt-p1', 'stmt-p3']
          }
        }),
        conclusion
      }),
      statements: () => ({ contractVersion, ok: true, value: { items: statements, nextCursor: null } }),
      readStatement: (query) => {
        if (query.statementId === 'stmt-d2-critic') {
          const page: StatementPage = {
            statementId: 'stmt-d2-critic',
            seatId: 'seat-critic',
            inputVersion: 3,
            kind: 'discussion',
            stance: 'object',
            roundId: 'rnd-uuid-0002',
            candidateId: 'cand-uuid-0001',
            candidateRevision: 2,
            text: '第二版仍缺离线恢复校验细节，在未补齐断线恢复测试前反对收口为共识。',
            suggestion: '在下一版补充 worker 重启后未提交回执的幂等测试清单。',
            nextOffset: null
          };
          return { contractVersion, ok: true, value: page };
        }
        return {
          contractVersion,
          ok: false,
          error: { code: 'statement_not_found', message: '未找到发言。' }
        };
      },
      readMeeting: () => ({
        contractVersion,
        ok: true,
        value: {
          meetingId: 'mtg-disc-001',
          inputVersion: 3,
          topic: TEST_CONFIG.topic,
          phase: 'disagreement',
          dispatchedCount: 3,
          answeredCount: 3,
          budget: { callLimit: 9, concurrencyLimit: 2, reservedCount: 9 },
          seatProgress: [
            { seatId: 'seat-arch', status: 'answered' },
            { seatId: 'seat-impl', status: 'answered' },
            { seatId: 'seat-critic', status: 'answered' }
          ],
          configurationRevision: 1,
          configuration: TEST_CONFIG,
          discussion: makeDiscussionRound({
            roundId: 'rnd-uuid-0002',
            roundNumber: 2,
            additionalCallLimit: 3,
            reservedCount: 3,
            candidate: {
              candidateId: 'cand-uuid-0001',
              revision: 2,
              inputVersion: 3,
              text: '候选方案 v2：补齐在途不可空关闭说明与轮次预算投影。',
              sourceStatementIds: ['stmt-p1', 'stmt-p3']
            }
          }),
          conclusion,
          closedAt: null,
          hostSummary: '原主持总结：两席认可、反方席位反对，当前停在第 2 轮等待用户决策是否授权第 3 轮。'
        } satisfies MeetingHistory
      })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Expand objection statement to load full text & suggestion
    await controller.toggleStatementExpanded('stmt-d2-critic');
    const discussionHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(discussionHtml.includes('第二版仍缺离线恢复校验细节，在未补齐断线恢复测试前反对收口为共识。'), true);
    assert.equal(discussionHtml.includes('在下一版补充 worker 重启后未提交回执的幂等测试清单。'), true);
    assert.equal(discussionHtml.includes('交叉讨论 · 第 2 轮（第 2 版）'), true);

    // Switch to 结论与依据 tab (should show conclusion banner once without duplicating top phase notice)
    controller.setMeetingTab('conclusion');
    const conclView = renderPluginPanelView(controller.getState());
    assert.equal(conclView.phasePillText, '存在分歧');
    assert.equal(conclView.bodyHtml.includes('存在分歧 · 未达成共识'), true);
    assert.equal(conclView.bodyHtml.includes('本轮存在分歧 · 未达成共识'), false);
    assert.equal(conclView.bodyHtml.includes('已达成全员共识'), false);
    assert.equal(
      conclView.bodyHtml.includes('已停在当前轮，不会自动开启下一轮；当前已批准额度已用尽，如需继续请在原主持对话另行批准新增额度。'),
      true
    );
    assert.equal(conclView.bodyHtml.includes('原主持总结：两席认可、反方席位反对'), true);
    assert.equal(conclView.bodyHtml.includes('未解决分歧'), true);
    assert.equal(conclView.bodyHtml.includes('实施待办'), true);
    assert.equal(conclView.bodyHtml.includes('在下一版补充 worker 重启后未提交回执的幂等测试清单。'), true);

    // Candidate revisions: current v2 + superseded v1, NO raw candidateId/roundId UUIDs in default view
    assert.equal(conclView.bodyHtml.includes('第 2 版'), true);
    assert.equal(conclView.bodyHtml.includes('当前讨论版'), true);
    assert.equal(conclView.bodyHtml.includes('第 1 版'), true);
    assert.equal(conclView.bodyHtml.includes('已被新版本替代'), true);
    assert.equal(conclView.bodyHtml.includes('cand-uuid-0001'), false);
    assert.equal(conclView.bodyHtml.includes('rnd-uuid-0002'), false);

    // Diagnostics drawer exposes internal candidate/round metadata only when explicitly toggled
    controller.toggleDiagnostics();
    const diagHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(diagHtml.includes('cand-uuid-0001'), true);
    assert.equal(diagHtml.includes('rnd-uuid-0002'), true);
    controller.toggleDiagnostics();

    // Source jump switches back to discussion tab and opens highlighted statement in reader
    controller.locateStatement('stmt-d2-critic');
    assert.equal(controller.getState().meetingTab, 'discussion');
    assert.equal(controller.getState().highlightedStatementId, 'stmt-d2-critic');
    const jumpedHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(jumpedHtml.includes('id="stmt-stmt-d2-critic"'), true);
    assert.equal(jumpedHtml.includes('statement-reader is-highlighted'), true);

    controller.clearHighlight();
    assert.equal(controller.getState().highlightedStatementId, null);
  });

  it('renders unanimous consensus ONLY when backend sets phase=consensus and conclusion.outcome=consensus, with hostSummary and endorsing chips', async () => {
    const consensusStmts: StatementsWindow['items'] = [
      ...ROUND_1_PROPOSALS,
      {
        statementId: 'stmt-c-arch',
        seatId: 'seat-arch',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-c-1',
        candidateId: 'cand-c-1',
        candidateRevision: 2,
        preview: '完全认可第 2 版方案。'
      },
      {
        statementId: 'stmt-c-impl',
        seatId: 'seat-impl',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-c-1',
        candidateId: 'cand-c-1',
        candidateRevision: 2,
        preview: '认同实施路径与边界。'
      },
      {
        statementId: 'stmt-c-critic',
        seatId: 'seat-critic',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-c-1',
        candidateId: 'cand-c-1',
        candidateRevision: 2,
        preview: '分歧点已全部解决，认可。'
      }
    ];

    const conclusion: MeetingConclusion = {
      roundId: 'rnd-c-1',
      candidateId: 'cand-c-1',
      candidateRevision: 2,
      inputVersion: 2,
      outcome: 'consensus',
      statementIds: ['stmt-c-arch', 'stmt-c-impl', 'stmt-c-critic']
    };

    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        revision: 5,
        inputVersion: 2,
        phase: 'consensus',
        dispatchedCount: 3,
        answeredCount: 3,
        budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 6 },
        discussion: makeDiscussionRound({
          roundId: 'rnd-c-1',
          roundNumber: 1,
          additionalCallLimit: 3,
          reservedCount: 3,
          candidate: {
            candidateId: 'cand-c-1',
            revision: 2,
            inputVersion: 2,
            text: '最终候选方案：统一合同、独立只读面板与原主持权限闭环。',
            sourceStatementIds: ['stmt-p1', 'stmt-p2', 'stmt-p3']
          }
        }),
        conclusion
      }),
      statements: () => ({ contractVersion, ok: true, value: { items: consensusStmts, nextCursor: null } }),
      readMeeting: () => ({
        contractVersion,
        ok: true,
        value: {
          meetingId: 'mtg-disc-001',
          inputVersion: 2,
          topic: TEST_CONFIG.topic,
          phase: 'consensus',
          dispatchedCount: 3,
          answeredCount: 3,
          budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 6 },
          seatProgress: [
            { seatId: 'seat-arch', status: 'answered' },
            { seatId: 'seat-impl', status: 'answered' },
            { seatId: 'seat-critic', status: 'answered' }
          ],
          configurationRevision: 1,
          configuration: TEST_CONFIG,
          discussion: makeDiscussionRound({
            roundId: 'rnd-c-1',
            roundNumber: 1,
            additionalCallLimit: 3,
            reservedCount: 3,
            candidate: {
              candidateId: 'cand-c-1',
              revision: 2,
              inputVersion: 2,
              text: '最终候选方案：统一合同、独立只读面板与原主持权限闭环。',
              sourceStatementIds: ['stmt-p1', 'stmt-p2', 'stmt-p3']
            }
          }),
          conclusion,
          closedAt: null,
          hostSummary: '三席一致通过第 2 版方案，可按原主持指令归档实施。'
        } satisfies MeetingHistory
      })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    controller.setMeetingTab('conclusion');

    const view = renderPluginPanelView(controller.getState());
    assert.equal(view.phasePillText, '已达成共识');
    assert.equal(view.bodyHtml.includes('已达成全员共识'), true);
    assert.equal(view.bodyHtml.includes('最终方案 · 候选方案（第 2 版）'), true);
    assert.equal(view.bodyHtml.includes('三席一致通过第 2 版方案，可按原主持指令归档实施。'), true);
    assert.equal(view.bodyHtml.includes('架构席位'), true);
    assert.equal(view.bodyHtml.includes('工程席位'), true);
    assert.equal(view.bodyHtml.includes('反方席位'), true);
    assert.equal(view.bodyHtml.includes('未解决分歧'), false);
  });

  it('distinguishes in-flight seats from zero-dispatch close boundary honestly without fake stop/close buttons', async () => {
    // 1. In-flight seat -> explicitly states cannot empty-close, can stop new dispatch in host dialog
    const inFlightEnv = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        phase: 'discussion_running',
        dispatchedCount: 1,
        answeredCount: 0,
        seatProgress: [
          { seatId: 'seat-arch', status: 'dispatched' },
          { seatId: 'seat-impl', status: 'waiting' },
          { seatId: 'seat-critic', status: 'waiting' }
        ],
        discussion: makeDiscussionRound({ reservedCount: 1 })
      })
    });
    const inFlightCtrl = createPluginPanelController(inFlightEnv.bridge);
    await inFlightCtrl.load();
    const inFlightHtml = renderPluginPanelView(inFlightCtrl.getState()).bodyHtml;
    assert.equal(
      inFlightHtml.includes('当前有席位在途，不可直接空会议关闭；如需停止新派发请在原主持对话确认。'),
      true
    );
    assert.equal(inFlightHtml.includes('data-action="stop-meeting"'), false);
    assert.equal(inFlightHtml.includes('data-action="close-meeting"'), false);

    // 2. Zero in-flight awaiting_dispatch -> explicitly states empty meeting can be closed in host dialog with history preserved
    const idleEnv = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        phase: 'awaiting_dispatch',
        dispatchedCount: 0,
        answeredCount: 0,
        budget: null,
        seatProgress: [
          { seatId: 'seat-arch', status: 'waiting' },
          { seatId: 'seat-impl', status: 'waiting' },
          { seatId: 'seat-critic', status: 'waiting' }
        ]
      }),
      statements: () => ({ contractVersion, ok: true, value: { items: [], nextCursor: null } })
    });
    const idleCtrl = createPluginPanelController(idleEnv.bridge);
    await idleCtrl.load();
    const idleHtml = renderPluginPanelView(idleCtrl.getState()).bodyHtml;
    assert.equal(
      idleHtml.includes('当前无在途席位；如需结束空会议，请在原主持对话确认，历史记录会保留。'),
      true
    );
    assert.equal(idleHtml.includes('data-action="stop-meeting"'), false);
    assert.equal(idleHtml.includes('data-action="close-meeting"'), false);
  });

  it('ignores stale out-of-order readMeeting responses and clears stale hostSummary when entering a new discussion round', async () => {
    let readMeetingCall = 0;
    let signalFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      signalFirstStarted = resolve;
    });
    let resolveFirst!: (val: unknown) => void;
    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve;
    });

    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        revision: 2,
        phase: 'disagreement',
        discussion: makeDiscussionRound({ roundId: 'rnd-1', roundNumber: 1 }),
        conclusion: {
          roundId: 'rnd-1',
          candidateId: 'cand-uuid-0001',
          candidateRevision: 1,
          inputVersion: 2,
          outcome: 'disagreement',
          statementIds: []
        }
      }),
      readMeeting: () => {
        readMeetingCall += 1;
        if (readMeetingCall === 1) {
          signalFirstStarted();
          return firstPromise;
        }
        return {
          contractVersion,
          ok: true,
          value: {
            meetingId: 'mtg-disc-001',
            inputVersion: 3,
            topic: TEST_CONFIG.topic,
            phase: 'consensus',
            dispatchedCount: 3,
            answeredCount: 3,
            budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 6 },
            seatProgress: [
              { seatId: 'seat-arch', status: 'answered' },
              { seatId: 'seat-impl', status: 'answered' },
              { seatId: 'seat-critic', status: 'answered' }
            ],
            configurationRevision: 1,
            configuration: TEST_CONFIG,
            closedAt: null,
            hostSummary: '最新权威总结（第 2 轮共识）'
          } satisfies MeetingHistory
        };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    const firstLoad = controller.load();
    await firstStarted;

    // Local unsaved configuration edit must survive background meeting updates
    controller.setTopic('本地草稿不得被交叉讨论刷新覆盖');

    // Newer panelChanged arrives with round-2 consensus and resolves readMeeting #2 immediately
    env.setPanel(
      makeMeetingSnapshot({
        revision: 3,
        inputVersion: 3,
        phase: 'consensus',
        discussion: makeDiscussionRound({ roundId: 'rnd-2', roundNumber: 2 }),
        conclusion: {
          roundId: 'rnd-2',
          candidateId: 'cand-uuid-0001',
          candidateRevision: 2,
          inputVersion: 3,
          outcome: 'consensus',
          statementIds: []
        }
      })
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(readMeetingCall, 2);
    assert.equal(controller.getState().meetingHistory?.hostSummary, '最新权威总结（第 2 轮共识）');

    // Stale readMeeting #1 resolves late -> MUST be discarded!
    resolveFirst({
      contractVersion,
      ok: true,
      value: {
        meetingId: 'mtg-disc-001',
        inputVersion: 2,
        topic: TEST_CONFIG.topic,
        phase: 'disagreement',
        dispatchedCount: 3,
        answeredCount: 3,
        budget: { callLimit: 3, concurrencyLimit: 2, reservedCount: 3 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-impl', status: 'answered' },
          { seatId: 'seat-critic', status: 'answered' }
        ],
        configurationRevision: 1,
        configuration: TEST_CONFIG,
        closedAt: null,
        hostSummary: '过期总结（不应覆盖最新状态）'
      } satisfies MeetingHistory
    });
    await firstLoad;

    assert.equal(controller.getState().meetingHistory?.hostSummary, '最新权威总结（第 2 轮共识）');
    assert.equal(controller.getState().dirty, true);
    assert.equal(controller.getState().draft.topic, '本地草稿不得被交叉讨论刷新覆盖');

    // Transitioning to a newly authorized discussion_running round clears prior round's hostSummary
    env.setPanel(
      makeMeetingSnapshot({
        revision: 4,
        inputVersion: 4,
        phase: 'discussion_running',
        dispatchedCount: 0,
        answeredCount: 0,
        discussion: makeDiscussionRound({ roundId: 'rnd-3', roundNumber: 3 }),
        conclusion: undefined
      })
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(controller.getState().meetingHistory, null);
  });

  it('shows abstain and missing-seat stances explicitly during partial discussion_running without implying consensus', async () => {
    const partialStmts: StatementsWindow['items'] = [
      ...ROUND_1_PROPOSALS,
      {
        statementId: 'stmt-p-arch',
        seatId: 'seat-arch',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'endorse',
        roundId: 'rnd-part-1',
        candidateId: 'cand-part-1',
        candidateRevision: 1,
        preview: '架构席位认可当前修订。'
      },
      {
        statementId: 'stmt-p-impl',
        seatId: 'seat-impl',
        inputVersion: 2,
        kind: 'discussion',
        stance: 'abstain',
        roundId: 'rnd-part-1',
        candidateId: 'cand-part-1',
        candidateRevision: 1,
        preview: '工程席位对文案细节弃权。'
      }
    ];

    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        revision: 2,
        inputVersion: 2,
        phase: 'discussion_running',
        dispatchedCount: 3,
        answeredCount: 2,
        budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 6 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-impl', status: 'answered' },
          { seatId: 'seat-critic', status: 'dispatched' }
        ],
        discussion: makeDiscussionRound({
          roundId: 'rnd-part-1',
          roundNumber: 1,
          additionalCallLimit: 3,
          reservedCount: 3,
          candidate: {
            candidateId: 'cand-part-1',
            revision: 1,
            inputVersion: 2,
            text: '候选方案：需要全员明确认可才可收口。',
            sourceStatementIds: ['stmt-p1']
          }
        })
      }),
      statements: () => ({ contractVersion, ok: true, value: { items: partialStmts, nextCursor: null } })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    controller.setMeetingTab('conclusion');

    const html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(html.includes('交叉讨论第 1 轮进行中'), true);
    assert.equal(html.includes('已达成全员共识'), false);
    assert.equal(html.includes('认可</span>'), true);
    assert.equal(html.includes('弃权</span>'), true);
    assert.equal(html.includes('未表态</span>'), true);
  });

  it('uses budget-aware non-misleading stop copy on disagreement for remaining, exhausted, and null budgets without claiming auto-advance', async () => {
    const makeDisagreementPanel = (budget: MeetingSummary['budget'], revision: number): PanelSnapshot =>
      makeMeetingSnapshot({
        revision,
        inputVersion: 2,
        phase: 'disagreement',
        dispatchedCount: 3,
        answeredCount: 3,
        budget,
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-impl', status: 'answered' },
          { seatId: 'seat-critic', status: 'answered' }
        ],
        discussion: makeDiscussionRound({
          roundId: 'rnd-budget-copy',
          roundNumber: 1,
          allocatedCallLimit: 3,
          additionalCallLimit: 0,
          reservedCount: 3
        }),
        conclusion: {
          roundId: 'rnd-budget-copy',
          candidateId: 'cand-01',
          candidateRevision: 1,
          inputVersion: 2,
          outcome: 'disagreement',
          statementIds: []
        }
      });

    // Remaining budget (6/9)
    const env = createDiscussionBridge({
      panel: makeDisagreementPanel({ callLimit: 9, concurrencyLimit: 2, reservedCount: 6 }, 1)
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    controller.setMeetingTab('conclusion');

    const remHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(remHtml.includes('本轮预算 3/3'), true);
    assert.equal(remHtml.includes('累计预算 6/9'), true);
    assert.equal(
      remHtml.includes('已停在当前轮，不会自动开启下一轮；原主持可按已批准范围与可用额度继续组织，仅扩大范围或新增额度时需另行批准。'),
      true
    );
    assert.equal(remHtml.includes('追加预算'), false);
    assert.equal(remHtml.includes('额度已用尽'), false);

    // Missing budget (null): neutral, NEVER claims exhausted
    env.setPanel(makeDisagreementPanel(null, 2));
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const nullHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(
      nullHtml.includes('已停在当前轮，不会自动开启下一轮；原主持按已批准范围与可用额度组织后续讨论，扩大范围或新增额度需另行批准。'),
      true
    );
    assert.equal(nullHtml.includes('已用尽'), false);
  });

  it('preserves multiline candidate paragraphs, blank lines, and escaped special characters via dedicated pre-wrap classes across conclusion, candidate card, and active strip', async () => {
    const multilineCandidate = [
      '候选 v1：多段编号与空行保留验证。',
      '',
      '1. 唯一入口与数据位置：保留 <script>alert("x")</script> & \'引号\' 原文转义，不引入 Markdown 渲染。',
      '2. 长无空格路径不溢出：/Users/demo/.local/state/orca-refra/meetings/very-long-unbroken-segment-0123456789abcdef0123456789abcdef/receipt.json'
    ].join('\n');

    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({
        revision: 3,
        inputVersion: 2,
        phase: 'consensus',
        dispatchedCount: 3,
        answeredCount: 3,
        budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 6 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-impl', status: 'answered' },
          { seatId: 'seat-critic', status: 'answered' }
        ],
        discussion: makeDiscussionRound({
          roundId: 'rnd-multiline',
          roundNumber: 1,
          allocatedCallLimit: 3,
          additionalCallLimit: 0,
          reservedCount: 3,
          candidate: {
            candidateId: 'cand-multiline',
            revision: 1,
            inputVersion: 2,
            text: multilineCandidate,
            sourceStatementIds: ['stmt-p1']
          }
        }),
        conclusion: {
          roundId: 'rnd-multiline',
          candidateId: 'cand-multiline',
          candidateRevision: 1,
          inputVersion: 2,
          outcome: 'consensus',
          statementIds: []
        }
      })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    const expectedEscaped =
      '候选 v1：多段编号与空行保留验证。\n\n1. 唯一入口与数据位置：保留 &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;引号&#39; 原文转义，不引入 Markdown 渲染。\n2. 长无空格路径不溢出：/Users/demo/.local/state/orca-refra/meetings/very-long-unbroken-segment-0123456789abcdef0123456789abcdef/receipt.json';

    // Discussion tab active candidate focus bar preserves verbatim multiline text & HTML escaping
    const discHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(discHtml.includes(`<p class="candidate-focus-text">${expectedEscaped}</p>`), true);
    assert.equal(discHtml.includes('<script>'), false);

    // Conclusion tab uses dedicated .conclusion-candidate-summary & .candidate-summary with verbatim multiline text
    controller.setMeetingTab('conclusion');
    const conclHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(
      conclHtml.includes(`<p class="conclusion-candidate-summary">${expectedEscaped}</p>`),
      true
    );
    assert.equal(conclHtml.includes(`<p class="candidate-summary">${expectedEscaped}</p>`), true);
    assert.equal(conclHtml.includes('<script>'), false);

    // CSS defines white-space: pre-wrap + overflow-wrap: anywhere on all three candidate body classes
    const css = readFileSync(new URL('../src/plugin-styles.css', import.meta.url), 'utf8');
    for (const selector of [
      '.conclusion-candidate-summary',
      '.candidate-summary',
      '.candidate-focus-text'
    ]) {
      const start = css.indexOf(`${selector} {`);
      assert.notEqual(start, -1, `Missing CSS rule for ${selector}`);
      const block = css.slice(start, css.indexOf('}', start));
      assert.equal(block.includes('white-space: pre-wrap;'), true, `${selector} must preserve newlines`);
      assert.equal(block.includes('overflow-wrap: anywhere;'), true, `${selector} must prevent narrow overflow`);
    }
  });

  it('distinguishes paginated vote evidence from missing votes and can read it from the conclusion tab', async () => {
    const round = makeDiscussionRound();
    const votes: StatementsWindow['items'] = TEST_CONFIG.seats.map((seat, index) => ({
      statementId: `vote-${index}`, seatId: seat.seatId, inputVersion: 2,
      kind: 'discussion', stance: index === 2 ? 'object' : 'endorse',
      roundId: round.roundId, candidateId: round.candidate.candidateId,
      candidateRevision: round.candidate.revision, preview: index === 2 ? '第三席的真实反对依据' : '明确支持'
    }));
    const conclusion: MeetingConclusion = { roundId: round.roundId, candidateId: round.candidate.candidateId,
      candidateRevision: round.candidate.revision, inputVersion: 2, outcome: 'disagreement',
      statementIds: votes.map(vote => vote.statementId) };
    const env = createDiscussionBridge({
      panel: makeMeetingSnapshot({ phase: 'disagreement', inputVersion: 2, discussion: round, conclusion }),
      statements: query => ({ contractVersion, ok: true, value: query.after === undefined
        ? { items: [...ROUND_1_PROPOSALS, ...votes.slice(0, 2)], nextCursor: 5 }
        : { items: [votes[2]!], nextCursor: null } })
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    controller.setMeetingTab('conclusion');
    let html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(html.includes('表态尚未加载'), true);
    assert.equal(html.includes('尚未形成有效表态记录'), false);
    assert.equal(html.includes('data-action="load-more-statements"'), true);
    assert.equal(html.includes('已达成全员共识'), false);
    await controller.loadMoreStatements();
    html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(html.includes('第三席的真实反对依据'), true);
    assert.equal(html.includes('表态尚未加载'), false);
    assert.equal(html.includes('加载更多表态依据'), false);
    assert.equal(html.includes('已达成全员共识'), false);
  });
});
