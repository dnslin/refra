import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
  type MeetingHistory,
  type MeetingHistoryList,
  type MeetingHistoryListItem,
  type MeetingHistoryListQuery,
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
  projectId: 'proj-refra-history',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

const CURRENT_CONFIG: PreparationConfiguration = {
  topic: '当前准备区议题（不可被历史覆盖）',
  constraints: '保持准备区独立',
  seats: [
    { seatId: 'seat-cur-1', displayName: '当前席位', agent: 'claude', role: '架构设计' }
  ]
};

const HISTORICAL_CONFIG: PreparationConfiguration = {
  topic: '图片上传如何兼顾可靠性与维护成本？',
  constraints: '严格 6/6 调用预算',
  seats: [
    { seatId: 'seat-arch', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-impl', displayName: '实现席位', agent: 'codex', role: '工程实现' },
    { seatId: 'seat-critic', displayName: '反方评审席位', agent: 'antigravity', role: '反方评审' }
  ]
};

const DISAGREEMENT_HISTORY_DETAIL: MeetingHistory = {
  meetingId: 'mtg-closed-disagree-001',
  inputVersion: 2,
  topic: HISTORICAL_CONFIG.topic,
  phase: 'disagreement',
  dispatchedCount: 3,
  answeredCount: 3,
  budget: { callLimit: 6, concurrencyLimit: 1, reservedCount: 6 },
  seatProgress: [
    { seatId: 'seat-arch', status: 'answered' },
    { seatId: 'seat-impl', status: 'answered' },
    { seatId: 'seat-critic', status: 'answered' }
  ],
  configurationRevision: 2,
  configuration: HISTORICAL_CONFIG,
  discussion: {
    roundId: 'rnd-closed-001',
    roundNumber: 1,
    additionalCallLimit: 3,
    concurrencyLimit: 1,
    reservedCount: 3,
    candidate: {
      candidateId: 'cand-closed-001',
      revision: 1,
      inputVersion: 2,
      text: '候选方案 v1：直传对象存储 + 事务元数据表 + 延迟垃圾回收。',
      sourceStatementIds: ['stmt-h-p1', 'stmt-h-p2']
    }
  },
  conclusion: {
    roundId: 'rnd-closed-001',
    candidateId: 'cand-closed-001',
    candidateRevision: 1,
    inputVersion: 2,
    outcome: 'disagreement',
    statementIds: ['stmt-h-d1', 'stmt-h-d2', 'stmt-h-d3']
  },
  closedAt: Date.UTC(2026, 10, 25, 6, 10, 0),
  hostSummary: '两席支持候选 v1，反方评审席位因孤立文件补偿时序维持反对，6/6 调用已用尽并按分歧归档。'
};

const ZERO_DISPATCH_HISTORY_DETAIL: MeetingHistory = {
  meetingId: 'mtg-closed-zero-002',
  inputVersion: 1,
  topic: '旧空会议（零派发直接关闭）',
  phase: 'awaiting_dispatch',
  dispatchedCount: 0,
  answeredCount: 0,
  budget: null,
  seatProgress: [
    { seatId: 'seat-arch', status: 'waiting' },
    { seatId: 'seat-impl', status: 'waiting' }
  ],
  configurationRevision: 1,
  configuration: {
    topic: '旧空会议（零派发直接关闭）',
    constraints: '',
    seats: HISTORICAL_CONFIG.seats.slice(0, 2)
  },
  closedAt: Date.UTC(2026, 10, 24, 9, 0, 0)
};

const SIX_STATEMENTS_PAGE_1: StatementsWindow['items'] = [
  {
    statementId: 'stmt-h-p1',
    seatId: 'seat-arch',
    inputVersion: 1,
    kind: 'proposal',
    preview: '首轮架构提案：采用对象存储预签名上传并记录待确认状态。'
  },
  {
    statementId: 'stmt-h-p2',
    seatId: 'seat-impl',
    inputVersion: 1,
    kind: 'proposal',
    preview: '首轮工程提案：统一幂等键并限制单次重试次数。'
  },
  {
    statementId: 'stmt-h-p3',
    seatId: 'seat-critic',
    inputVersion: 1,
    kind: 'proposal',
    preview: '首轮反方提案：关注数据库回滚后的孤立对象清理延迟。'
  }
];

const SIX_STATEMENTS_PAGE_2: StatementsWindow['items'] = [
  {
    statementId: 'stmt-h-d1',
    seatId: 'seat-arch',
    inputVersion: 2,
    kind: 'discussion',
    stance: 'endorse',
    roundId: 'rnd-closed-001',
    candidateId: 'cand-closed-001',
    candidateRevision: 1,
    preview: '支持 v1 方案，维护成本与可靠性平衡合理。'
  },
  {
    statementId: 'stmt-h-d2',
    seatId: 'seat-impl',
    inputVersion: 2,
    kind: 'discussion',
    stance: 'endorse',
    roundId: 'rnd-closed-001',
    candidateId: 'cand-closed-001',
    candidateRevision: 1,
    preview: '实现路径清晰，支持 v1。'
  },
  {
    statementId: 'stmt-h-d3',
    seatId: 'seat-critic',
    inputVersion: 2,
    kind: 'discussion',
    stance: 'object',
    roundId: 'rnd-closed-001',
    candidateId: 'cand-closed-001',
    candidateRevision: 1,
    preview: '反对直接定稿：缺少孤立文件扫描窗口与告警阈值约定。'
  }
];

function createHistoryBridge(options: {
  panel: PanelSnapshot;
  config?: PreparationConfiguration | null;
  listHistory?: (query: MeetingHistoryListQuery) => Promise<unknown> | unknown;
  readMeeting?: (meetingId: string) => Promise<unknown> | unknown;
  listStatements?: (query: StatementsQuery) => Promise<unknown> | unknown;
  readStatement?: (query: StatementQuery) => Promise<unknown> | unknown;
}) {
  let panel = options.panel;
  const calls: { name: string; input: unknown }[] = [];

  const bridge: OrcaFrameHostBridge = {
    plugin: {
      async request(name: string, input?: unknown): Promise<unknown> {
        calls.push({ name, input });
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
            value: {
              project: TEST_PROJECT,
              revision: 2,
              configuration: options.config !== undefined ? options.config : CURRENT_CONFIG
            }
          };
        }
        if (name === pluginRequests.listHistory) {
          if (options.listHistory) {
            return await options.listHistory((input ?? {}) as MeetingHistoryListQuery);
          }
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } satisfies MeetingHistoryList };
        }
        if (name === pluginRequests.readMeeting) {
          const req = input as { meetingId: string };
          if (options.readMeeting) {
            return await options.readMeeting(req.meetingId);
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'meeting_not_found', message: '未找到历史会议。' }
          };
        }
        if (name === pluginRequests.listStatements) {
          if (options.listStatements) {
            return await options.listStatements(input as StatementsQuery);
          }
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }
        if (name === pluginRequests.readStatement) {
          if (options.readStatement) {
            return await options.readStatement(input as StatementQuery);
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'statement_not_found', message: '未找到发言。' }
          };
        }
        throw new Error(`Unexpected request: ${name}`);
      }
    }
  };

  return {
    bridge,
    calls,
    setPanel(next: PanelSnapshot) {
      panel = next;
    }
  };
}

describe('formal Orca plugin closed-meeting history entry & read-only replay', () => {
  it('exposes an accessible history entry in index.html and handles empty history without conflating empty meeting with no history', async () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.equal(html.includes('id="i-history"'), true);
    assert.equal(html.includes('data-action="toggle-history"'), true);
    assert.equal(html.includes('aria-label="历史会议"'), true);

    const env = createHistoryBridge({
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      listHistory: () => ({ contractVersion, ok: true, value: { items: [], nextCursor: null } })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Empty history stays on setup configuration view
    assert.equal(controller.getState().viewMode, 'current');
    const setupView = renderPluginPanelView(controller.getState());
    assert.equal(setupView.historyActive, false);
    assert.equal(setupView.historyDisabled, false);
    assert.equal(setupView.bodyHtml.includes('保存配置'), true);

    // Clicking top-bar history button opens empty history state with explicit return-to-setup action
    await controller.toggleHistory();
    assert.equal(controller.getState().viewMode, 'history');
    const emptyHistView = renderPluginPanelView(controller.getState());
    assert.equal(emptyHistView.historyActive, true);
    assert.equal(emptyHistView.bodyHtml.includes('暂无历史会议记录'), true);
    assert.equal(emptyHistView.bodyHtml.includes('返回准备配置'), true);

    controller.returnToCurrent();
    assert.equal(controller.getState().viewMode, 'current');
  });

  it('automatically shows the newly closed disagreement meeting after close and after full panel reopen without in-memory IDs', async () => {
    const historyItem: MeetingHistoryListItem = {
      meetingId: DISAGREEMENT_HISTORY_DETAIL.meetingId,
      closedAt: DISAGREEMENT_HISTORY_DETAIL.closedAt!,
      topic: DISAGREEMENT_HISTORY_DETAIL.topic,
      seatCount: 3,
      outcome: 'disagreement'
    };
    let closedYet = false;

    const env = createHistoryBridge({
      panel: {
        project: TEST_PROJECT,
        revision: 3,
        state: 'meeting',
        binding: 'bound',
        meetingId: DISAGREEMENT_HISTORY_DETAIL.meetingId,
        inputVersion: 2,
        topic: DISAGREEMENT_HISTORY_DETAIL.topic,
        phase: 'disagreement',
        dispatchedCount: 3,
        answeredCount: 3,
        budget: DISAGREEMENT_HISTORY_DETAIL.budget,
        seatProgress: DISAGREEMENT_HISTORY_DETAIL.seatProgress,
        configurationRevision: 2,
        configuration: HISTORICAL_CONFIG,
        discussion: DISAGREEMENT_HISTORY_DETAIL.discussion,
        conclusion: DISAGREEMENT_HISTORY_DETAIL.conclusion
      },
      listHistory: () => ({
        contractVersion,
        ok: true,
        value: { items: closedYet ? [historyItem] : [], nextCursor: null }
      }),
      readMeeting: (meetingId) => {
        assert.equal(meetingId, DISAGREEMENT_HISTORY_DETAIL.meetingId);
        return { contractVersion, ok: true, value: DISAGREEMENT_HISTORY_DETAIL };
      },
      listStatements: (query) => {
        if (query.after === undefined) {
          return {
            contractVersion,
            ok: true,
            value: { items: [...SIX_STATEMENTS_PAGE_1, ...SIX_STATEMENTS_PAGE_2.slice(0, 2)], nextCursor: 5 }
          };
        }
        return {
          contractVersion,
          ok: true,
          value: { items: [SIX_STATEMENTS_PAGE_2[2]!], nextCursor: null }
        };
      },
      readStatement: (query) => {
        if (query.statementId === 'stmt-h-d3') {
          const page: StatementPage = {
            statementId: 'stmt-h-d3',
            seatId: 'seat-critic',
            inputVersion: 2,
            kind: 'discussion',
            stance: 'object',
            roundId: 'rnd-closed-001',
            candidateId: 'cand-closed-001',
            candidateRevision: 1,
            text: '反对直接定稿：缺少孤立文件扫描窗口与告警阈值约定。',
            suggestion: '补充孤立文件补偿任务的扫描周期与告警阈值。',
            nextOffset: null
          };
          return { contractVersion, ok: true, value: page };
        }
        return { contractVersion, ok: false, error: { code: 'statement_not_found', message: '未找到' } };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    assert.equal(controller.getState().viewMode, 'current');

    // Meeting is closed by host -> panel transitions from meeting -> empty
    closedYet = true;
    env.setPanel({ project: TEST_PROJECT, revision: 4, state: 'empty', binding: 'bound' });
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    // Panel MUST surface the recently closed meeting's conclusion automatically (no blank setup trap!)
    assert.equal(controller.getState().viewMode, 'history');
    assert.equal(controller.getState().selectedHistoryMeetingId, DISAGREEMENT_HISTORY_DETAIL.meetingId);
    const initialConclusion = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(initialConclusion.includes('表态尚未加载'), true);
    assert.equal(initialConclusion.includes('尚未形成有效表态记录'), false);
    assert.equal(initialConclusion.includes('data-action="load-more-statements"'), true);

    // Load remaining paginated statement (total 6 statements) & expand objection statement
    await controller.loadMoreStatements();
    assert.equal(controller.getState().historyStatements.length, 6);
    await controller.toggleStatementExpanded('stmt-h-d3');

    const closedView = renderPluginPanelView(controller.getState());
    assert.equal(closedView.phasePillText, '已结束 · 存在分歧');
    assert.equal(closedView.bodyHtml.includes('历史只读'), true);
    assert.equal(closedView.bodyHtml.includes('返回准备配置'), true);
    assert.equal(closedView.bodyHtml.includes('已结束 · 存在分歧'), true);
    assert.equal(closedView.bodyHtml.includes('两席支持候选 v1，反方评审席位因孤立文件补偿时序维持反对'), true);
    assert.equal(closedView.bodyHtml.includes('架构席位'), true);
    assert.equal(closedView.bodyHtml.includes('实现席位'), true);
    assert.equal(closedView.bodyHtml.includes('反方评审席位（反对）'), true);
    assert.equal(closedView.bodyHtml.includes('补充孤立文件补偿任务的扫描周期与告警阈值。'), true);
    assert.equal(closedView.bodyHtml.includes('已达成全员共识'), false);
    // No raw meetingId in default view; visible only inside diagnostics drawer
    assert.equal(closedView.bodyHtml.includes(DISAGREEMENT_HISTORY_DETAIL.meetingId), false);
    controller.toggleDiagnostics();
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes(DISAGREEMENT_HISTORY_DETAIL.meetingId),
      true
    );
    controller.toggleDiagnostics();

    // Source jump in history mode switches historical tab to discussion and opens target in reader
    await controller.locateStatement('stmt-h-d3');
    assert.equal(controller.getState().historyMeetingTab, 'discussion');
    assert.equal(controller.getState().historyHighlightedStatementId, 'stmt-h-d3');
    assert.equal(controller.getState().historyReaderStatementId, 'stmt-h-d3');
    controller.closeStatementReader();
    const histTimelineHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(histTimelineHtml.includes('交叉讨论 · 第 1 轮（第 1 版）（3）'), true);
    controller.selectRoundStep('proposals');
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('首轮独立提案（3）'), true);

    // Strictly read-only: NEVER writes historical config into current preparation config or calls save
    assert.equal(controller.getState().draft.topic, CURRENT_CONFIG.topic);
    assert.equal(controller.getState().dirty, false);
    assert.equal(env.calls.some((c) => c.name === pluginRequests.saveConfiguration), false);

    // Simulate closing and reopening panel (brand new controller instance, zero in-memory state!)
    const reopened = createPluginPanelController(env.bridge);
    await reopened.load();
    assert.equal(reopened.getState().viewMode, 'history');
    assert.equal(reopened.getState().selectedHistoryMeetingId, DISAGREEMENT_HISTORY_DETAIL.meetingId);
    const reopenedView = renderPluginPanelView(reopened.getState());
    assert.equal(reopenedView.phasePillText, '已结束 · 存在分歧');
    assert.equal(reopenedView.bodyHtml.includes('两席支持候选 v1'), true);

    // Return to preparation configuration retains a clean shortcut back to recent history
    reopened.returnToCurrent();
    assert.equal(reopened.getState().viewMode, 'current');
    const backToSetupView = renderPluginPanelView(reopened.getState());
    assert.equal(backToSetupView.bodyHtml.includes('保存配置'), true);
    assert.equal(backToSetupView.bodyHtml.includes('最近已结束会议'), true);
    assert.equal(backToSetupView.bodyHtml.includes('回看记录'), true);
  });

  it('paginates bounded history with before cursor and renders old zero-dispatch closed records honestly without consensus', async () => {
    const item1: MeetingHistoryListItem = {
      meetingId: DISAGREEMENT_HISTORY_DETAIL.meetingId,
      closedAt: DISAGREEMENT_HISTORY_DETAIL.closedAt!,
      topic: DISAGREEMENT_HISTORY_DETAIL.topic,
      seatCount: 3,
      outcome: 'disagreement'
    };
    const item2: MeetingHistoryListItem = {
      meetingId: ZERO_DISPATCH_HISTORY_DETAIL.meetingId,
      closedAt: ZERO_DISPATCH_HISTORY_DETAIL.closedAt!,
      topic: ZERO_DISPATCH_HISTORY_DETAIL.topic,
      seatCount: 2,
      outcome: null
    };
    const cursor1 = { closedAt: item1.closedAt, meetingId: item1.meetingId };
    let receivedBefore: unknown = null;

    const env = createHistoryBridge({
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      listHistory: (query) => {
        if (!query.before) {
          return { contractVersion, ok: true, value: { items: [item1], nextCursor: cursor1 } };
        }
        receivedBefore = query.before;
        return { contractVersion, ok: true, value: { items: [item2], nextCursor: null } };
      },
      readMeeting: (meetingId) => {
        if (meetingId === item1.meetingId) {
          return { contractVersion, ok: true, value: DISAGREEMENT_HISTORY_DETAIL };
        }
        return { contractVersion, ok: true, value: ZERO_DISPATCH_HISTORY_DETAIL };
      },
      listStatements: (query) => {
        if (query.meetingId === item2.meetingId) {
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }
        return { contractVersion, ok: true, value: { items: SIX_STATEMENTS_PAGE_1, nextCursor: null } };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    assert.equal(controller.getState().historyItems.length, 1);
    assert.deepEqual(controller.getState().historyNextCursor, cursor1);

    // Open history drawer and paginate to older records
    controller.toggleHistoryDrawer(true);
    await controller.loadMoreHistory();
    assert.deepEqual(receivedBefore, cursor1);
    assert.equal(controller.getState().historyItems.length, 2);
    assert.equal(controller.getState().historyNextCursor, null);

    // Select old zero-dispatch closed record -> MUST honestly show 未讨论, NEVER consensus
    await controller.selectHistoryMeeting(item2.meetingId);
    const zeroConclView = renderPluginPanelView(controller.getState());
    assert.equal(zeroConclView.phasePillText, '已结束 · 未讨论');
    assert.equal(zeroConclView.bodyHtml.includes('已结束 · 未进行讨论'), true);
    assert.equal(zeroConclView.bodyHtml.includes('该会议在零派发状态下关闭，未进行首轮提案或交叉讨论，未形成共识。'), true);
    assert.equal(zeroConclView.bodyHtml.includes('已达成全员共识'), false);
    assert.equal(zeroConclView.bodyHtml.includes('已达成共识'), false);

    // Switch to timeline tab on zero-dispatch closed record
    controller.setMeetingTab('discussion');
    const zeroTimelineView = renderPluginPanelView(controller.getState());
    assert.equal(zeroTimelineView.bodyHtml.includes('未进行讨论（零派发关闭）'), true);
    assert.equal(zeroTimelineView.bodyHtml.includes('会议已创建，成员尚未派发'), false);
  });

  it('keeps active meeting default and isolated while browsing history, and preserves unsaved local configuration draft', async () => {
    const activeMeetingId = 'mtg-active-live-001';
    const histItem: MeetingHistoryListItem = {
      meetingId: DISAGREEMENT_HISTORY_DETAIL.meetingId,
      closedAt: DISAGREEMENT_HISTORY_DETAIL.closedAt!,
      topic: DISAGREEMENT_HISTORY_DETAIL.topic,
      seatCount: 3,
      outcome: 'disagreement'
    };

    const env = createHistoryBridge({
      panel: {
        project: TEST_PROJECT,
        revision: 5,
        state: 'meeting',
        binding: 'bound',
        meetingId: activeMeetingId,
        inputVersion: 1,
        topic: '正在进行的实时会议',
        phase: 'proposals_running',
        dispatchedCount: 2,
        answeredCount: 1,
        budget: { callLimit: 3, concurrencyLimit: 1, reservedCount: 2 },
        seatProgress: [{ seatId: 'seat-cur-1', status: 'answered' }],
        configurationRevision: 2,
        configuration: CURRENT_CONFIG
      },
      listHistory: () => ({ contractVersion, ok: true, value: { items: [histItem], nextCursor: null } }),
      readMeeting: () => ({ contractVersion, ok: true, value: DISAGREEMENT_HISTORY_DETAIL }),
      listStatements: (query) => {
        if (query.meetingId === activeMeetingId) {
          return {
            contractVersion,
            ok: true,
            value: {
              items: [
                {
                  statementId: 'stmt-live-1',
                  seatId: 'seat-cur-1',
                  inputVersion: 1,
                  kind: 'proposal',
                  preview: '实时活动会议中的首轮提案'
                }
              ],
              nextCursor: null
            }
          };
        }
        return { contractVersion, ok: true, value: { items: SIX_STATEMENTS_PAGE_1, nextCursor: null } };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Active meeting takes priority over history by default
    assert.equal(controller.getState().viewMode, 'current');
    assert.equal(controller.getState().statements[0]?.statementId, 'stmt-live-1');

    // User makes an unsaved draft edit in preparation config
    controller.setTopic('本地尚未保存的新议题草稿');
    assert.equal(controller.getState().dirty, true);

    // User opens History via top bar while active meeting runs
    await controller.toggleHistory();
    assert.equal(controller.getState().viewMode, 'history');
    const histWhileActiveView = renderPluginPanelView(controller.getState());
    assert.equal(histWhileActiveView.bodyHtml.includes('当前有活动会议进行中，回看历史不会影响当前运行。'), true);
    assert.equal(histWhileActiveView.bodyHtml.includes('返回当前会议'), true);
    assert.equal(controller.getState().historyStatements.length, 3);

    // Active meeting statements and unsaved local draft MUST remain completely untouched
    assert.equal(controller.getState().statements[0]?.statementId, 'stmt-live-1');
    assert.equal(controller.getState().dirty, true);
    assert.equal(controller.getState().draft.topic, '本地尚未保存的新议题草稿');

    // Return to active meeting cleanly
    controller.returnToCurrent();
    assert.equal(controller.getState().viewMode, 'current');
    const restoredActiveView = renderPluginPanelView(controller.getState());
    assert.equal(restoredActiveView.bodyHtml.includes('正在进行的实时会议'), true);
    assert.equal(restoredActiveView.bodyHtml.includes('实时活动会议中的首轮提案'), true);
    assert.equal(controller.getState().draft.topic, '本地尚未保存的新议题草稿');
  });

  it('handles listHistory/readMeeting failures and ignores stale out-of-order history detail responses', async () => {
    let failList = true;
    let readCall = 0;
    let signalFirstReadStarted!: () => void;
    const firstReadStarted = new Promise<void>((resolve) => {
      signalFirstReadStarted = resolve;
    });
    let resolveStaleRead!: (val: unknown) => void;
    const staleReadPromise = new Promise((resolve) => {
      resolveStaleRead = resolve;
    });

    const itemA: MeetingHistoryListItem = {
      meetingId: DISAGREEMENT_HISTORY_DETAIL.meetingId,
      closedAt: DISAGREEMENT_HISTORY_DETAIL.closedAt!,
      topic: DISAGREEMENT_HISTORY_DETAIL.topic,
      seatCount: 3,
      outcome: 'disagreement'
    };
    const itemB: MeetingHistoryListItem = {
      meetingId: ZERO_DISPATCH_HISTORY_DETAIL.meetingId,
      closedAt: ZERO_DISPATCH_HISTORY_DETAIL.closedAt!,
      topic: ZERO_DISPATCH_HISTORY_DETAIL.topic,
      seatCount: 2,
      outcome: null
    };

    const env = createHistoryBridge({
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      listHistory: () => {
        if (failList) {
          return {
            contractVersion,
            ok: false,
            error: { code: 'storage_unavailable', message: '历史索引暂时不可用' }
          };
        }
        return { contractVersion, ok: true, value: { items: [itemA, itemB], nextCursor: null } };
      },
      readMeeting: (meetingId) => {
        readCall += 1;
        if (readCall === 1 && meetingId === itemA.meetingId) {
          signalFirstReadStarted();
          return staleReadPromise;
        }
        if (meetingId === itemB.meetingId) {
          return { contractVersion, ok: true, value: ZERO_DISPATCH_HISTORY_DETAIL };
        }
        return {
          contractVersion,
          ok: false,
          error: { code: 'meeting_not_found', message: '读取失败' }
        };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    // List error does not crash setup view; opening history shows clear error & retry
    assert.equal(controller.getState().viewMode, 'current');
    await controller.toggleHistory();
    const errView = renderPluginPanelView(controller.getState());
    assert.equal(errView.bodyHtml.includes('无法读取历史会议'), true);
    assert.equal(errView.bodyHtml.includes('历史索引暂时不可用'), true);

    // Active meeting history notice stays informational without duplicating the topbar return CTA
    const activeEnv = createHistoryBridge({
      panel: {
        project: TEST_PROJECT,
        revision: 4,
        state: 'meeting',
        binding: 'bound',
        meetingId: 'mtg-active-now',
        inputVersion: 1,
        topic: '正在进行的会议',
        phase: 'proposals_running',
        dispatchedCount: 2,
        answeredCount: 0,
        budget: null,
        seatProgress: [
          { seatId: 'seat-arch', status: 'dispatched' },
          { seatId: 'seat-impl', status: 'dispatched' }
        ],
        configurationRevision: 2,
        configuration: CURRENT_CONFIG
      },
      listHistory: () => ({ contractVersion, ok: true, value: { items: [itemA], nextCursor: null } }),
      readMeeting: () => ({ contractVersion, ok: true, value: DISAGREEMENT_HISTORY_DETAIL })
    });
    const activeCtrl = createPluginPanelController(activeEnv.bridge);
    await activeCtrl.load();
    await activeCtrl.toggleHistory();
    const activeHistHtml = renderPluginPanelView(activeCtrl.getState()).bodyHtml;
    const returnCtaMatches = activeHistHtml.match(/data-action="return-to-current"/g) ?? [];
    assert.equal(returnCtaMatches.length, 1);

    // Retry recovers list
    failList = false;
    await controller.reloadHistoryList();
    assert.equal(controller.getState().historyItems.length, 2);

    // Start selecting itemA (slow), then immediately switch to itemB (fast)
    const selectA = controller.selectHistoryMeeting(itemA.meetingId);
    await firstReadStarted;
    await controller.selectHistoryMeeting(itemB.meetingId);
    assert.equal(controller.getState().selectedHistoryMeetingId, itemB.meetingId);
    assert.equal(controller.getState().selectedHistoryDetail?.meetingId, itemB.meetingId);

    // Stale readMeeting for itemA resolves late -> MUST be discarded!
    resolveStaleRead({ contractVersion, ok: true, value: DISAGREEMENT_HISTORY_DETAIL });
    await selectA;

    assert.equal(controller.getState().selectedHistoryMeetingId, itemB.meetingId);
    assert.equal(controller.getState().selectedHistoryDetail?.meetingId, itemB.meetingId);
  });

  it('settles concurrent historical full-text reads independently', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    const first = new Promise<unknown>((resolve) => { resolveFirst = resolve; });
    const second = new Promise<unknown>((resolve) => { resolveSecond = resolve; });
    const pages: StatementPage[] = SIX_STATEMENTS_PAGE_1.slice(0, 2).map((item, index) => ({ ...item, text: index === 0 ? '历史第一条完整正文' : '历史第二条完整正文', nextOffset: null }));
    const env = createHistoryBridge({
      panel: { project: TEST_PROJECT, revision: 2, state: 'empty', binding: 'bound' },
      readMeeting: meetingId => ({ contractVersion, ok: true, value: { ...DISAGREEMENT_HISTORY_DETAIL, meetingId } }),
      listStatements: () => ({ contractVersion, ok: true, value: { items: SIX_STATEMENTS_PAGE_1.slice(0, 2), nextCursor: null } }),
      readStatement: query => query.statementId === pages[0]!.statementId ? first : second
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.selectHistoryMeeting('history-a');
    controller.setMeetingTab('discussion');
    const readA = controller.toggleStatementExpanded(pages[0]!.statementId);
    const readB = controller.toggleStatementExpanded(pages[1]!.statementId);
    resolveSecond({ contractVersion, ok: true, value: pages[1] });
    await readB;
    resolveFirst({ contractVersion, ok: true, value: pages[0] });
    await readA;
    for (const page of pages) {
      assert.equal(controller.getState().historyStatementTexts[page.statementId]?.loading, false);
      assert.equal(controller.getState().historyStatementTexts[page.statementId]?.text, page.text);
      await controller.openStatementReader(page.statementId);
      assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes(page.text), true);
    }
  });

  it('does not overwrite a fresh historical full-text cache after meeting A to B to A', async () => {
    let resolveOld!: (value: unknown) => void;
    let resolveFresh!: (value: unknown) => void;
    const old = new Promise<unknown>((resolve) => { resolveOld = resolve; });
    const fresh = new Promise<unknown>((resolve) => { resolveFresh = resolve; });
    let reads = 0;
    const page: StatementPage = { ...SIX_STATEMENTS_PAGE_1[0]!, text: '重新进入后的历史正文', nextOffset: null };
    const env = createHistoryBridge({
      panel: { project: TEST_PROJECT, revision: 2, state: 'empty', binding: 'bound' },
      readMeeting: meetingId => ({ contractVersion, ok: true, value: { ...DISAGREEMENT_HISTORY_DETAIL, meetingId } }),
      listStatements: () => ({ contractVersion, ok: true, value: { items: SIX_STATEMENTS_PAGE_1, nextCursor: null } }),
      readStatement: () => ++reads === 1 ? old : fresh
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.selectHistoryMeeting('history-a');
    const oldRead = controller.toggleStatementExpanded(page.statementId);
    await controller.selectHistoryMeeting('history-b');
    await controller.selectHistoryMeeting('history-a');
    const freshRead = controller.toggleStatementExpanded(page.statementId);
    resolveFresh({ contractVersion, ok: true, value: page });
    await freshRead;
    resolveOld({ contractVersion, ok: true, value: { ...page, text: '过期历史会话正文' } });
    await oldRead;
    await controller.openStatementReader(page.statementId);
    const html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(html.includes(page.text), true);
    assert.equal(html.includes('过期历史会话正文'), false);
    assert.equal(controller.getState().historyStatementTexts[page.statementId]?.loading, false);
  });
});
