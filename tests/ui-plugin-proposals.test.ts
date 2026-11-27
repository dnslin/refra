import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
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
import {
  mapProposalSeatStatus,
  sliceUtf16Safe
} from '../src/plugin-meeting-view.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-refra-proposals',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'antigravity', name: 'Antigravity', default: false },
  { id: 'future-agent', name: 'Future Agent', default: false }
];

const TEST_CONFIG: PreparationConfiguration = {
  topic: '插件首轮独立提案真实入库方案',
  constraints: '严格遵循预算与并发上限',
  seats: [
    { seatId: 'seat-arch', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-agy', displayName: 'Antigravity 席位', agent: 'antigravity', role: '工程实现' },
    { seatId: 'seat-future', displayName: '动态未知席位', agent: 'future-agent', role: '反方评审：挑战假设' }
  ]
};

function makeMeetingSnapshot(overrides: Partial<MeetingSummary> & { binding?: 'bound' | 'expired' | 'unverified'; revision?: number } = {}): PanelSnapshot {
  const { binding = 'bound', revision = 1, ...meetingOverrides } = overrides;
  return {
    project: TEST_PROJECT,
    revision,
    state: 'meeting',
    binding,
    meetingId: 'mtg-r1-001',
    inputVersion: 1,
    topic: TEST_CONFIG.topic,
    phase: 'awaiting_dispatch',
    dispatchedCount: 0,
    answeredCount: 0,
    budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 0 },
    seatProgress: [
      { seatId: 'seat-arch', status: 'waiting' },
      { seatId: 'seat-agy', status: 'waiting' },
      { seatId: 'seat-future', status: 'waiting' }
    ],
    configurationRevision: 1,
    configuration: TEST_CONFIG,
    ...meetingOverrides
  };
}

function createProposalBridge(options: {
  panel: PanelSnapshot;
  statements?: (query: StatementsQuery) => Promise<unknown> | unknown;
  readStatement?: (query: StatementQuery) => Promise<unknown> | unknown;
  configRevision?: number;
  config?: PreparationConfiguration | null;
}) {
  let panel = options.panel;
  let configRevision = options.configRevision ?? 1;
  let config = options.config !== undefined ? options.config : TEST_CONFIG;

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
            value: { project: TEST_PROJECT, revision: configRevision, configuration: config }
          };
        }
        if (name === pluginRequests.listStatements) {
          if (options.statements) {
            return await options.statements(input as StatementsQuery);
          }
          const empty: StatementsWindow = { items: [], nextCursor: null };
          return { contractVersion, ok: true, value: empty };
        }
        if (name === pluginRequests.readStatement) {
          if (options.readStatement) {
            return await options.readStatement(input as StatementQuery);
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'statement_not_found', message: '未找到该发言。' }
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

describe('formal Orca plugin panel round-1 proposals & timeline', () => {
  it('maps seat statuses accurately and never shows answered/replied when backend progress is 0', async () => {
    assert.deepEqual(mapProposalSeatStatus('waiting'), { kind: 'undispatched', text: '未派发' });
    assert.deepEqual(mapProposalSeatStatus('reserved'), { kind: 'waiting', text: '等待回报' });
    assert.deepEqual(mapProposalSeatStatus('dispatched'), { kind: 'waiting', text: '等待回报' });
    assert.deepEqual(mapProposalSeatStatus('answered'), { kind: 'submitted', text: '已提交' });
    assert.deepEqual(mapProposalSeatStatus('failed'), { kind: 'attention', text: '需要处理' });
    assert.deepEqual(mapProposalSeatStatus('unknown'), { kind: 'attention', text: '需要处理' });

    const env = createProposalBridge({
      panel: makeMeetingSnapshot({
        phase: 'awaiting_dispatch',
        dispatchedCount: 0,
        answeredCount: 0,
        budget: null
      })
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    const view = renderPluginPanelView(controller.getState());
    assert.equal(view.phasePillText, '待派发');
    assert.equal(view.bodyHtml.includes('已提交 0/3'), true);
    assert.equal(view.bodyHtml.includes('会议已创建，成员尚未派发'), true);
    assert.equal(view.bodyHtml.includes('未派发'), true);
    assert.equal(view.bodyHtml.includes('已回复'), false);
    assert.equal(view.bodyHtml.includes('已提交</span>'), false);
    const statsMatch = /<div class="meeting-meta-line">([\s\S]*?)<\/div>/.exec(view.bodyHtml);
    assert.ok(statsMatch);
    assert.equal(statsMatch[1]!.includes('预算'), false); // budget=null must not fabricate budget stats
    assert.equal(view.bodyHtml.includes('严格遵循预算与并发上限'), true); // real constraints text preserved
    assert.equal(view.bodyHtml.includes('请成员回应'), false);
  });

  it('renders partial progress, real proposals, budget, and transitions to proposals_complete without claiming consensus or finished', async () => {
    const env = createProposalBridge({
      panel: makeMeetingSnapshot({
        phase: 'proposals_running',
        dispatchedCount: 2,
        answeredCount: 1,
        budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 2 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-agy', status: 'dispatched' },
          { seatId: 'seat-future', status: 'waiting' }
        ]
      }),
      statements: async () => ({
        contractVersion,
        ok: true,
        value: {
          items: [
            {
              statementId: 'stmt-1',
              seatId: 'seat-arch',
              inputVersion: 1,
              kind: 'proposal',
              preview: '建议将协议读取与 UI 视图模型彻底解耦，首轮提案只消费后端权威事实。'
            }
          ],
          nextCursor: null
        }
      })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    const runningView = renderPluginPanelView(controller.getState());
    assert.equal(runningView.phasePillText, '首轮提案中');
    assert.equal(runningView.bodyHtml.includes('已提交 1/3'), true);
    assert.equal(runningView.bodyHtml.includes('已派发 2'), true);
    assert.equal(runningView.bodyHtml.includes('预算 2/6'), true);
    assert.equal(runningView.bodyHtml.includes('已提交</span>'), true);
    assert.equal(runningView.bodyHtml.includes('等待回报</span>'), true);
    assert.equal(runningView.bodyHtml.includes('未派发</span>'), true);
    assert.equal(runningView.bodyHtml.includes('建议将协议读取与 UI 视图模型彻底解耦'), true);
    assert.equal(runningView.bodyHtml.includes('#i-agent-claude'), true);
    assert.equal(runningView.bodyHtml.includes('#i-agent-antigravity'), true);
    assert.equal(runningView.bodyHtml.includes('#i-agent-generic'), true);
    assert.equal(runningView.bodyHtml.includes('请成员回应'), false);

    // All proposals collected -> proposals_complete (must NOT claim consensus or finished meeting)
    env.setPanel(
      makeMeetingSnapshot({
        revision: 2,
        phase: 'proposals_complete',
        dispatchedCount: 3,
        answeredCount: 3,
        budget: { callLimit: 6, concurrencyLimit: 2, reservedCount: 3 },
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-agy', status: 'answered' },
          { seatId: 'seat-future', status: 'answered' }
        ]
      })
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    const completeView = renderPluginPanelView(controller.getState());
    assert.equal(completeView.phasePillText, '首轮已收齐');
    assert.equal(completeView.bodyHtml.includes('首轮提案已收齐，待交叉讨论'), true);
    assert.equal(completeView.bodyHtml.includes('已提交 3/3'), true);
    assert.equal(completeView.bodyHtml.includes('原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准'), true);
    assert.equal(completeView.bodyHtml.includes('确认追加预算'), false);
    for (const forbidden of ['已达成全员共识', '会议已结束', '全员认可', '请成员回应']) {
      assert.equal(completeView.bodyHtml.includes(forbidden), false, `Forbidden copy: ${forbidden}`);
    }
  });

  it('distinguishes remaining budget, exhausted budget, and null budget on proposals_complete without misleading copy or auto-advance claims', async () => {
    const seatsComplete = [
      { seatId: 'seat-arch', status: 'answered' as const },
      { seatId: 'seat-agy', status: 'answered' as const }
    ];
    const twoSeatConfig: PreparationConfiguration = {
      topic: '预算文案分支回归',
      constraints: '',
      maxDiscussionRounds: 1,
      seats: TEST_CONFIG.seats.slice(0, 2)
    };

    const makeCompletePanel = (budget: MeetingSummary['budget'], revision: number): PanelSnapshot =>
      makeMeetingSnapshot({
        revision,
        phase: 'proposals_complete',
        dispatchedCount: 2,
        answeredCount: 2,
        budget,
        seatProgress: seatsComplete,
        configuration: twoSeatConfig
      });

    // 1. Remaining approved budget (e.g. 2/5): must NOT prompt to add budget, must NOT claim auto-advance
    const env = createProposalBridge({
      panel: makeCompletePanel({ callLimit: 5, concurrencyLimit: 1, reservedCount: 2 }, 1)
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    const remDiscHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(remDiscHtml.includes('预算 2/5'), true);
    assert.equal(remDiscHtml.includes('原主持将按已批准范围与可用额度组织讨论，仅扩大范围或新增额度时需另行批准'), true);
    assert.equal(remDiscHtml.includes('追加预算'), false);
    assert.equal(remDiscHtml.includes('额度已用尽'), false);
    assert.equal(remDiscHtml.includes('自动进入下一轮'), false);

    controller.setMeetingTab('conclusion');
    const remConclHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(remConclHtml.includes('不会由面板自动进入下一轮'), true);
    assert.equal(remConclHtml.includes('仅扩大范围或新增额度时需另行批准'), true);
    assert.equal(remConclHtml.includes('明确授权预算'), false);

    // 2. Exhausted budget (e.g. 2/2): explicitly states approved budget is exhausted and continuing needs new budget approval
    controller.setMeetingTab('discussion');
    env.setPanel(makeCompletePanel({ callLimit: 2, concurrencyLimit: 1, reservedCount: 2 }, 2));
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    const exhDiscHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(exhDiscHtml.includes('预算 2/2'), true);
    assert.equal(exhDiscHtml.includes('当前已批准额度已用尽，如需继续进入交叉讨论请在原主持对话另行批准新增额度'), true);

    controller.setMeetingTab('conclusion');
    const exhConclHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(exhConclHtml.includes('当前已批准额度已用尽，如需进入交叉讨论请在原主持对话另行批准新增额度'), true);

    // 3. Missing budget stats (budget: null): neutral copy, MUST NEVER claim exhausted
    controller.setMeetingTab('discussion');
    env.setPanel(makeCompletePanel(null, 3));
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    const nullDiscHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(nullDiscHtml.includes('原主持按已批准范围与可用额度组织讨论，扩大范围或新增额度需另行批准'), true);
    assert.equal(nullDiscHtml.includes('已用尽'), false);
    assert.equal(nullDiscHtml.includes('追加预算'), false);

    controller.setMeetingTab('conclusion');
    const nullConclHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(nullConclHtml.includes('不会由面板自动进入下一轮'), true);
    assert.equal(nullConclHtml.includes('已用尽'), false);
  });

  it('handles needs_attention, stopped, and listStatements errors cleanly without fake buttons or empty disguise', async () => {
    let failStatements = true;
    const env = createProposalBridge({
      panel: makeMeetingSnapshot({
        phase: 'needs_attention',
        dispatchedCount: 2,
        answeredCount: 0,
        seatProgress: [
          { seatId: 'seat-arch', status: 'failed' },
          { seatId: 'seat-agy', status: 'unknown' },
          { seatId: 'seat-future', status: 'waiting' }
        ]
      }),
      statements: async () => {
        if (failStatements) {
          return {
            contractVersion,
            ok: false,
            error: { code: 'storage_unavailable', message: '发言存储暂时不可用' }
          };
        }
        return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    const attnView = renderPluginPanelView(controller.getState());
    assert.equal(attnView.phasePillText, '需要处理');
    assert.equal(attnView.bodyHtml.includes('部分席位需要处理'), true);
    assert.equal(attnView.bodyHtml.includes('需要处理</span>'), true);
    assert.equal(attnView.bodyHtml.includes('无法读取提案记录'), true);
    assert.equal(attnView.bodyHtml.includes('发言存储暂时不可用'), true);
    // Raw technical seat status & helper stop CLI stay inside diagnostics drawer, not main view
    assert.equal(attnView.bodyHtml.includes('seat-arch:failed'), false);
    assert.equal(attnView.bodyHtml.includes('pnpm refra stop'), false);

    controller.toggleDiagnostics();
    const diagHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(diagHtml.includes('seat-arch:failed'), true);
    assert.equal(diagHtml.includes('pnpm refra stop'), false);
    controller.toggleDiagnostics();

    // Retry statements recovers cleanly
    failStatements = false;
    await controller.reloadStatements();
    assert.equal(controller.getState().statementsStatus, 'ready');

    // Stopped phase shows clear read-only status without fake stop button
    env.setPanel(
      makeMeetingSnapshot({
        revision: 3,
        phase: 'stopped',
        dispatchedCount: 1,
        answeredCount: 0
      })
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const stoppedView = renderPluginPanelView(controller.getState());
    assert.equal(stoppedView.phasePillText, '已停止');
    assert.equal(stoppedView.bodyHtml.includes('会议已停止'), true);
  });

  it('supports UTF-16 safe preview slicing and lossless bounded pagination for statements and large full text', async () => {
    // Surrogate pair safety: emoji takes 2 UTF-16 code units; cutting mid-pair must step back 1 unit
    const emojiStr = 'A😀B';
    const safeCut = sliceUtf16Safe(emojiStr, 2);
    assert.equal(safeCut.truncated, true);
    assert.equal(safeCut.preview, 'A');

    const part1 = `${'甲'.repeat(1200)}🚀`;
    const part2 = `续篇内容：${'乙'.repeat(800)}✅`;
    const fullExpected = part1 + part2;

    const env = createProposalBridge({
      panel: makeMeetingSnapshot({
        phase: 'proposals_running',
        dispatchedCount: 2,
        answeredCount: 2,
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-agy', status: 'answered' },
          { seatId: 'seat-future', status: 'waiting' }
        ]
      }),
      statements: async (query) => {
        if (query.after === undefined) {
          return {
            contractVersion,
            ok: true,
            value: {
              items: [
                {
                  statementId: 'stmt-long',
                  seatId: 'seat-arch',
                  inputVersion: 1,
                  kind: 'proposal',
                  preview: `${'甲'.repeat(80)}…`
                }
              ],
              nextCursor: 1
            }
          };
        }
        return {
          contractVersion,
          ok: true,
          value: {
            items: [
              {
                statementId: 'stmt-second',
                seatId: 'seat-agy',
                inputVersion: 1,
                kind: 'proposal',
                preview: '第二位成员的提案预览'
              }
            ],
            nextCursor: null
          }
        };
      },
      readStatement: async (query) => {
        if (query.statementId !== 'stmt-long') {
          return {
            contractVersion,
            ok: false,
            error: { code: 'statement_not_found', message: '未找到发言' }
          };
        }
        const page: StatementPage =
          !query.offset || query.offset === 0
            ? {
                statementId: 'stmt-long',
                seatId: 'seat-arch',
                inputVersion: 1,
                kind: 'proposal',
                text: part1,
                nextOffset: part1.length
              }
            : {
                statementId: 'stmt-long',
                seatId: 'seat-arch',
                inputVersion: 1,
                kind: 'proposal',
                text: part2,
                nextOffset: null
              };
        return { contractVersion, ok: true, value: page };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Window pagination appends second statement cleanly
    assert.equal(controller.getState().statements.length, 1);
    assert.equal(controller.getState().statementsNextCursor, 1);
    await controller.loadMoreStatements();
    assert.equal(controller.getState().statements.length, 2);
    assert.equal(controller.getState().statementsNextCursor, null);

    // Expanding long statement fetches page 0, then loading next page concatenates losslessly
    await controller.toggleStatementExpanded('stmt-long');
    assert.equal(controller.getState().statementTexts['stmt-long']?.text, part1);
    assert.equal(controller.getState().statementTexts['stmt-long']?.nextOffset, part1.length);
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('加载后续正文'), true);

    await controller.loadStatementMoreText('stmt-long');
    assert.equal(controller.getState().statementTexts['stmt-long']?.text, fullExpected);
    assert.equal(controller.getState().statementTexts['stmt-long']?.nextOffset, null);
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes(fullExpected), true);
  });

  it('ignores stale out-of-order statement reads and keeps unsaved configuration draft isolated during meeting updates', async () => {
    let listCall = 0;
    let signalFirstListStarted!: () => void;
    const firstListStarted = new Promise<void>((resolve) => {
      signalFirstListStarted = resolve;
    });
    let resolveStaleList!: (val: unknown) => void;
    const staleListPromise = new Promise((resolve) => {
      resolveStaleList = resolve;
    });

    const env = createProposalBridge({
      panel: makeMeetingSnapshot({
        phase: 'proposals_running',
        dispatchedCount: 1,
        answeredCount: 0
      }),
      statements: (query) => {
        listCall += 1;
        if (listCall === 1) {
          signalFirstListStarted();
          return staleListPromise;
        }
        return Promise.resolve({
          contractVersion,
          ok: true,
          value: {
            items: [
              {
                statementId: 'stmt-fresh',
                seatId: 'seat-arch',
                inputVersion: 1,
                kind: 'proposal',
                preview: `最新正式提案 (${query.meetingId})`
              }
            ],
            nextCursor: null
          }
        });
      }
    });

    const controller = createPluginPanelController(env.bridge);
    const firstLoad = controller.load();

    // Deterministically wait until the first listStatements request has actually started
    await firstListStarted;

    // User edits preparation configuration draft locally while meeting runs
    controller.setTopic('本地未保存的下一场议题草稿');
    assert.equal(controller.getState().dirty, true);

    // Newer panelChanged arrives with updated proposal progress -> resolves second listStatements first
    env.setPanel(
      makeMeetingSnapshot({
        revision: 2,
        phase: 'proposals_running',
        dispatchedCount: 1,
        answeredCount: 1,
        seatProgress: [
          { seatId: 'seat-arch', status: 'answered' },
          { seatId: 'seat-agy', status: 'waiting' },
          { seatId: 'seat-future', status: 'waiting' }
        ]
      })
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(listCall, 2);

    // Stale first listStatements resolves late with empty list -> MUST be ignored!
    resolveStaleList({ contractVersion, ok: true, value: { items: [], nextCursor: null } });
    await firstLoad;

    assert.equal(controller.getState().statements.length, 1);
    assert.equal(controller.getState().statements[0]?.statementId, 'stmt-fresh');
    // Unsaved configuration draft MUST remain untouched
    assert.equal(controller.getState().dirty, true);
    assert.equal(controller.getState().draft.topic, '本地未保存的下一场议题草稿');
  });

  it('settles concurrent full-text reads independently', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    const first = new Promise<unknown>((resolve) => { resolveFirst = resolve; });
    const second = new Promise<unknown>((resolve) => { resolveSecond = resolve; });
    const pages: StatementPage[] = [
      { statementId: 'stmt-parallel-a', seatId: 'seat-arch', inputVersion: 1, kind: 'proposal', text: '第一条完整正文', nextOffset: null },
      { statementId: 'stmt-parallel-b', seatId: 'seat-agy', inputVersion: 1, kind: 'proposal', text: '第二条完整正文', nextOffset: null }
    ];
    const env = createProposalBridge({
      panel: makeMeetingSnapshot(),
      statements: () => ({ contractVersion, ok: true, value: { items: pages.map(page => ({ ...page, preview: '预览' })), nextCursor: null } }),
      readStatement: query => query.statementId === pages[0]!.statementId ? first : second
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    const readA = controller.toggleStatementExpanded(pages[0]!.statementId);
    const readB = controller.toggleStatementExpanded(pages[1]!.statementId);
    resolveSecond({ contractVersion, ok: true, value: pages[1] });
    await readB;
    resolveFirst({ contractVersion, ok: true, value: pages[0] });
    await readA;
    for (const page of pages) {
      assert.equal(controller.getState().statementTexts[page.statementId]?.loading, false);
      assert.equal(controller.getState().statementTexts[page.statementId]?.text, page.text);
      await controller.openStatementReader(page.statementId);
      assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes(page.text), true);
    }
  });

  it('does not overwrite a fresh full-text cache after meeting A to B to A', async () => {
    let resolveOld!: (value: unknown) => void;
    let resolveFresh!: (value: unknown) => void;
    const old = new Promise<unknown>((resolve) => { resolveOld = resolve; });
    const fresh = new Promise<unknown>((resolve) => { resolveFresh = resolve; });
    let reads = 0;
    const page: StatementPage = { statementId: 'stmt-revisited', seatId: 'seat-arch', inputVersion: 1, kind: 'proposal', text: '重新进入后的正文', nextOffset: null };
    const env = createProposalBridge({
      panel: makeMeetingSnapshot({ meetingId: 'meeting-a' }),
      statements: () => ({ contractVersion, ok: true, value: { items: [{ ...page, preview: '预览' }], nextCursor: null } }),
      readStatement: () => ++reads === 1 ? old : fresh
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    const oldRead = controller.toggleStatementExpanded(page.statementId);
    env.setPanel(makeMeetingSnapshot({ meetingId: 'meeting-b' }));
    await controller.reload();
    env.setPanel(makeMeetingSnapshot({ meetingId: 'meeting-a' }));
    await controller.reload();
    const freshRead = controller.toggleStatementExpanded(page.statementId);
    resolveFresh({ contractVersion, ok: true, value: page });
    await freshRead;
    resolveOld({ contractVersion, ok: true, value: { ...page, text: '过期会话正文' } });
    await oldRead;
    const html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(html.includes(page.text), true);
    assert.equal(html.includes('过期会话正文'), false);
    assert.equal(controller.getState().statementTexts[page.statementId]?.loading, false);
  });
});
