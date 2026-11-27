import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  contractVersion,
  defaultMaxDiscussionRounds,
  discussionRoundRange,
  pluginRequests,
  type AvailableAgent,
  type MeetingHistory,
  type MeetingSummary,
  type PanelProject,
  type PanelSnapshot,
  type PreparationConfiguration,
  type SaveConfigurationInput
} from '../src/shared/plugin-contract.ts';
import type { OrcaFrameHostBridge } from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';
import {
  formatDiscussionRoundGroupTitle,
  formatDiscussionRoundLabel,
  getDiscussionRoundBudgetLimit,
  parseDiscussionRoundLimitInput
} from '../src/plugin-round-limit.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-round-limit',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

const LEGACY_CONFIG_WITHOUT_ROUNDS: PreparationConfiguration = {
  topic: '旧准备配置（未持久化 maxDiscussionRounds）',
  constraints: '保持兼容',
  seats: [
    { seatId: 'seat-1', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-2', displayName: '实现席位', agent: 'codex', role: '工程实现' }
  ]
};

function createRoundLimitBridge(options: {
  panel: PanelSnapshot;
  initialConfig?: PreparationConfiguration | null;
  initialRevision?: number;
  historyItems?: {
    meetingId: string;
    closedAt: number;
    topic: string;
    seatCount: number;
    outcome: 'consensus' | 'disagreement' | null;
  }[];
  readMeeting?: (meetingId: string) => Promise<unknown> | unknown;
  onSave?: (input: SaveConfigurationInput) => Promise<unknown> | unknown;
}) {
  let panel = options.panel;
  let storedConfig: PreparationConfiguration | null =
    options.initialConfig !== undefined ? structuredClone(options.initialConfig) : null;
  let revision = options.initialRevision ?? 1;
  const savedPayloads: SaveConfigurationInput[] = [];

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
            value: {
              project: TEST_PROJECT,
              revision,
              configuration: storedConfig ? structuredClone(storedConfig) : null
            }
          };
        }
        if (name === pluginRequests.saveConfiguration) {
          const payload = input as SaveConfigurationInput;
          savedPayloads.push(structuredClone(payload));
          if (options.onSave) {
            return await options.onSave(payload);
          }
          if (payload.expectedRevision !== revision) {
            return {
              contractVersion,
              ok: false,
              error: { code: 'revision_conflict', message: '配置版本冲突，请重新读取。' }
            };
          }
          revision += 1;
          storedConfig = structuredClone(payload.configuration);
          return {
            contractVersion,
            ok: true,
            value: { project: payload.project, revision }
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
          if (options.readMeeting) {
            return await options.readMeeting(req.meetingId);
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'meeting_not_found', message: '未找到会议' }
          };
        }
        if (name === pluginRequests.listStatements) {
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }
        throw new Error(`Unexpected request: ${name}`);
      }
    }
  };

  return {
    bridge,
    savedPayloads,
    getStoredConfig: () => storedConfig,
    setStoredConfig(next: PreparationConfiguration | null, nextRevision: number) {
      storedConfig = next ? structuredClone(next) : null;
      revision = nextRevision;
    },
    setPanel(next: PanelSnapshot) {
      panel = next;
    }
  };
}

describe('formal Orca plugin maxDiscussionRounds setting & frozen meeting round limits', () => {
  it('loads legacy configuration omitting maxDiscussionRounds with effective default 3 without turning dirty, and saves explicit value', async () => {
    assert.equal(defaultMaxDiscussionRounds, 3);
    assert.deepEqual(discussionRoundRange, { min: 1, max: 10 });

    const env = createRoundLimitBridge({
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      initialConfig: LEGACY_CONFIG_WITHOUT_ROUNDS,
      initialRevision: 4
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Legacy config omitting maxDiscussionRounds MUST NOT turn dirty on load
    assert.equal(controller.getState().dirty, false);
    assert.equal(controller.getState().maxRoundsInput, '3');
    assert.equal(controller.getState().maxRoundsError, null);

    const defaultView = renderPluginPanelView(controller.getState());
    assert.equal(defaultView.bodyHtml.includes('讨论设置'), true);
    assert.equal(defaultView.bodyHtml.includes('最多 3 轮'), true);
    assert.equal(defaultView.bodyHtml.includes('首轮独立提案不计入'), true);
    assert.equal(defaultView.bodyHtml.includes('data-action="set-max-rounds" data-rounds="3" aria-pressed="true"'), true);
    assert.equal(defaultView.bodyHtml.includes('data-action="step-max-rounds" data-delta="-1"'), true);
    assert.equal(defaultView.bodyHtml.includes('data-action="step-max-rounds" data-delta="1"'), true);

    // Adjust to valid value 6 -> becomes dirty, saves explicit maxDiscussionRounds=6, and survives reload
    controller.setMaxDiscussionRounds('6');
    assert.equal(controller.getState().dirty, true);
    assert.equal(controller.getState().draft.maxDiscussionRounds, 6);
    assert.equal(await controller.save(), true);

    assert.equal(env.savedPayloads.length, 1);
    assert.equal(env.savedPayloads[0]?.configuration.maxDiscussionRounds, 6);
    assert.equal(env.getStoredConfig()?.maxDiscussionRounds, 6);
    assert.equal(controller.getState().dirty, false);

    // Reload into a brand-new controller confirms persisted value is read back without silent drop
    const reloaded = createPluginPanelController(env.bridge);
    await reloaded.load();
    assert.equal(reloaded.getState().dirty, false);
    assert.equal(reloaded.getState().draft.maxDiscussionRounds, 6);
    assert.equal(reloaded.getState().maxRoundsInput, '6');
    assert.equal(renderPluginPanelView(reloaded.getState()).bodyHtml.includes('最多 6 轮'), true);
  });

  it('rejects non-integer, blank, and out-of-range round limits without silent clamping or saving, and recovers cleanly', async () => {
    assert.equal(parseDiscussionRoundLimitInput('').ok, false);
    assert.equal(parseDiscussionRoundLimitInput('0').ok, false);
    assert.equal(parseDiscussionRoundLimitInput('-2').ok, false);
    assert.equal(parseDiscussionRoundLimitInput('11').ok, false);
    assert.equal(parseDiscussionRoundLimitInput('2.5').ok, false);
    assert.equal(parseDiscussionRoundLimitInput('3a').ok, false);
    assert.deepEqual(parseDiscussionRoundLimitInput('1'), { ok: true, value: 1 });
    assert.deepEqual(parseDiscussionRoundLimitInput('10'), { ok: true, value: 10 });

    const env = createRoundLimitBridge({
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      initialConfig: { ...LEGACY_CONFIG_WITHOUT_ROUNDS, maxDiscussionRounds: 4 },
      initialRevision: 2
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    for (const invalid of ['0', '11', '3.5', '']) {
      controller.setMaxDiscussionRounds(invalid);
      assert.equal(controller.getState().maxRoundsInput, invalid);
      assert.ok(controller.getState().maxRoundsError);
      assert.equal(controller.getState().dirty, true);
      assert.equal(await controller.save(), false);
      assert.equal(env.savedPayloads.length, 0);
      const errHtml = renderPluginPanelView(controller.getState()).bodyHtml;
      assert.equal(errHtml.includes('discussion-settings-fold" open'), true);
      assert.equal(errHtml.includes('需修正'), true);
    }

    // Discard restores saved value 4 cleanly
    controller.discardLocalEdits();
    assert.equal(controller.getState().dirty, false);
    assert.equal(controller.getState().maxRoundsInput, '4');
    assert.equal(controller.getState().maxRoundsError, null);
  });

  it('preserves unsaved maxDiscussionRounds draft on revision conflict and external panelChanged updates', async () => {
    let signalSaveStarted!: () => void;
    const saveStarted = new Promise<void>((resolve) => {
      signalSaveStarted = resolve;
    });
    let resolveSave!: (val: unknown) => void;
    const saveDeferred = new Promise((resolve) => {
      resolveSave = resolve;
    });

    const env = createRoundLimitBridge({
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      initialConfig: { ...LEGACY_CONFIG_WITHOUT_ROUNDS, maxDiscussionRounds: 3 },
      initialRevision: 1,
      onSave: () => {
        signalSaveStarted();
        return saveDeferred;
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    controller.setMaxDiscussionRounds('8');
    assert.equal(controller.getState().dirty, true);

    // Concurrent external config update arrives via panelChanged while draft is dirty
    env.setStoredConfig({ ...LEGACY_CONFIG_WITHOUT_ROUNDS, maxDiscussionRounds: 2 }, 2);
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(controller.getState().dirty, true);
    assert.equal(controller.getState().maxRoundsInput, '8');
    assert.equal(controller.getState().draft.maxDiscussionRounds, 8);
    assert.ok(controller.getState().remoteConfigNotice);

    // Saving against stale revision fails with revision_conflict and still preserves draft=8
    const pendingSave = controller.save();
    await saveStarted;
    resolveSave({
      contractVersion,
      ok: false,
      error: { code: 'revision_conflict', message: '配置版本已变化，请重新读取。' }
    });
    assert.equal(await pendingSave, false);
    assert.equal(controller.getState().saveError?.code, 'revision_conflict');
    assert.equal(controller.getState().maxRoundsInput, '8');
    assert.equal(controller.getState().dirty, true);

    // Manual reload aligns cleanly to latest authoritative value 2
    await controller.reload();
    assert.equal(controller.getState().dirty, false);
    assert.equal(controller.getState().maxRoundsInput, '2');
    assert.equal(controller.getState().draft.maxDiscussionRounds, 2);
  });

  it('displays frozen N/M round progress on new meetings, ignores subsequent preparation edits, and NEVER fabricates /3 on legacy history', async () => {
    assert.equal(formatDiscussionRoundLabel(2, 5), '交叉第 2/5 轮');
    assert.equal(formatDiscussionRoundLabel(2, undefined), '交叉第 2 轮');
    assert.equal(formatDiscussionRoundGroupTitle(1, 1, 5), '交叉讨论 · 第 1/5 轮（第 1 版）');
    assert.equal(formatDiscussionRoundGroupTitle(1, 1, undefined), '交叉讨论 · 第 1 轮（第 1 版）');

    const activeMeeting: MeetingSummary = {
      meetingId: 'mtg-new-frozen-5',
      inputVersion: 2,
      topic: '带冻结轮数上限的新会议',
      phase: 'discussion_running',
      dispatchedCount: 2,
      answeredCount: 1,
      budget: { callLimit: 4, concurrencyLimit: 1, reservedCount: 3 },
      seatProgress: [
        { seatId: 'seat-1', status: 'answered' },
        { seatId: 'seat-2', status: 'dispatched' }
      ],
      configurationRevision: 5,
      configuration: { ...LEGACY_CONFIG_WITHOUT_ROUNDS, maxDiscussionRounds: 5 },
      discussion: {
        roundId: 'rnd-frozen-1',
        roundNumber: 2,
        additionalCallLimit: 2,
        concurrencyLimit: 1,
        reservedCount: 1,
        candidate: {
          candidateId: 'cand-frozen-1',
          revision: 2,
          inputVersion: 2,
          text: '候选 v2',
          sourceStatementIds: []
        }
      }
    };

    const legacyClosedHistory: MeetingHistory = {
      meetingId: 'mtg-legacy-no-max',
      inputVersion: 2,
      topic: '旧历史会议（未记录 maxDiscussionRounds）',
      phase: 'disagreement',
      dispatchedCount: 2,
      answeredCount: 2,
      budget: { callLimit: 4, concurrencyLimit: 1, reservedCount: 4 },
      seatProgress: [
        { seatId: 'seat-1', status: 'answered' },
        { seatId: 'seat-2', status: 'answered' }
      ],
      configurationRevision: 1,
      configuration: LEGACY_CONFIG_WITHOUT_ROUNDS,
      discussion: {
        roundId: 'rnd-legacy-1',
        roundNumber: 1,
        additionalCallLimit: 2,
        concurrencyLimit: 1,
        reservedCount: 2,
        candidate: {
          candidateId: 'cand-legacy-1',
          revision: 1,
          inputVersion: 2,
          text: '旧历史候选 v1',
          sourceStatementIds: []
        }
      },
      conclusion: {
        roundId: 'rnd-legacy-1',
        candidateId: 'cand-legacy-1',
        candidateRevision: 1,
        inputVersion: 2,
        outcome: 'disagreement',
        statementIds: []
      },
      closedAt: Date.UTC(2026, 10, 25, 6, 0, 0),
      hostSummary: '旧历史总结'
    };

    const env = createRoundLimitBridge({
      panel: {
        project: TEST_PROJECT,
        revision: 6,
        state: 'meeting',
        binding: 'bound',
        ...activeMeeting
      },
      initialConfig: { ...LEGACY_CONFIG_WITHOUT_ROUNDS, maxDiscussionRounds: 5 },
      initialRevision: 5,
      historyItems: [
        {
          meetingId: legacyClosedHistory.meetingId,
          closedAt: legacyClosedHistory.closedAt!,
          topic: legacyClosedHistory.topic,
          seatCount: 2,
          outcome: 'disagreement'
        }
      ],
      readMeeting: () => ({ contractVersion, ok: true, value: legacyClosedHistory })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // New meeting shows frozen 2/5 round limit in header pill & stats
    const liveView1 = renderPluginPanelView(controller.getState());
    assert.equal(liveView1.phasePillText, '交叉第 2/5 轮');
    assert.equal(liveView1.bodyHtml.includes('交叉第 2/5 轮'), true);

    // User changes preparation config to 9 and saves -> active meeting's frozen 2/5 MUST NOT change!
    controller.setMaxDiscussionRounds('9');
    assert.equal(await controller.save(), true);
    const liveView2 = renderPluginPanelView(controller.getState());
    assert.equal(liveView2.phasePillText, '交叉第 2/5 轮');
    assert.equal(liveView2.bodyHtml.includes('交叉第 2/5 轮'), true);
    assert.equal(liveView2.bodyHtml.includes('2/9'), false);

    // Reaching frozen limit with disagreement MUST close as real disagreement without hinting at extra budget/rounds
    env.setPanel({
      project: TEST_PROJECT,
      revision: 7,
      state: 'meeting',
      binding: 'bound',
      ...activeMeeting,
      phase: 'disagreement',
      discussion: { ...activeMeeting.discussion!, roundNumber: 5 },
      conclusion: {
        roundId: 'rnd-frozen-1',
        candidateId: 'cand-frozen-1',
        candidateRevision: 2,
        inputVersion: 2,
        outcome: 'disagreement',
        statementIds: []
      }
    });
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const reachedDiscussionHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(reachedDiscussionHtml.includes('已达本场冻结的交叉讨论轮数上限（5/5 轮），不可继续追加轮次'), true);
    assert.equal(reachedDiscussionHtml.includes('授权下一轮'), false);
    assert.equal(reachedDiscussionHtml.includes('额外授权'), false);

    controller.setMeetingTab('conclusion');
    const reachedHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(reachedHtml.includes('交叉第 5/5 轮'), true);
    assert.equal(reachedHtml.includes('已达本场冻结的交叉讨论轮数上限（5/5 轮），不可通过追加预算继续开轮'), true);
    assert.equal(reachedHtml.includes('授权下一轮'), false);
    assert.equal(reachedHtml.includes('额外授权'), false);

    // Inspecting legacy closed history (no maxDiscussionRounds) shows 交叉第 1 轮 and NEVER fabricates 1/3 or 1/9!
    await controller.openRecentHistory();
    const legacyHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(legacyHtml.includes('交叉第 1 轮'), true);
    assert.equal(legacyHtml.includes('1/3'), false);
    assert.equal(legacyHtml.includes('1/9'), false);
    assert.equal(legacyHtml.includes('交叉上限'), false);
  });

  it('computes round budget from allocatedCallLimit + additionalCallLimit without double counting cumulative budget and stays compatible with legacy rounds', async () => {
    assert.equal(getDiscussionRoundBudgetLimit({ allocatedCallLimit: 3, additionalCallLimit: 0 }), 3);
    assert.equal(getDiscussionRoundBudgetLimit({ allocatedCallLimit: 2, additionalCallLimit: 1 }), 3);
    assert.equal(getDiscussionRoundBudgetLimit({ additionalCallLimit: 3 }), 3);

    const makeRoundSnapshot = (
      revision: number,
      discussionBudget: { allocatedCallLimit?: number; additionalCallLimit: number; reservedCount: number },
      totalBudget: { callLimit: number; concurrencyLimit: number; reservedCount: number }
    ): PanelSnapshot => ({
      project: TEST_PROJECT,
      revision,
      state: 'meeting',
      binding: 'bound',
      meetingId: 'mtg-alloc-001',
      inputVersion: 2,
      topic: '预算划拨与新增额度展示回归',
      phase: 'discussion_running',
      dispatchedCount: 2,
      answeredCount: 1,
      budget: totalBudget,
      seatProgress: [
        { seatId: 'seat-1', status: 'answered' },
        { seatId: 'seat-2', status: 'dispatched' }
      ],
      configurationRevision: 1,
      configuration: { ...LEGACY_CONFIG_WITHOUT_ROUNDS, maxDiscussionRounds: 3 },
      discussion: {
        roundId: `rnd-alloc-${revision}`,
        roundNumber: 1,
        additionalCallLimit: discussionBudget.additionalCallLimit,
        ...(discussionBudget.allocatedCallLimit !== undefined
          ? { allocatedCallLimit: discussionBudget.allocatedCallLimit }
          : {}),
        concurrencyLimit: 1,
        reservedCount: discussionBudget.reservedCount,
        candidate: {
          candidateId: 'cand-alloc-1',
          revision: 1,
          inputVersion: 2,
          text: '候选方案',
          sourceStatementIds: []
        }
      }
    });

    // 1. Pure allocation (allocated=3, additional=0, reserved=2) -> MUST display 本轮预算 2/3, NOT 2/0!
    const env = createRoundLimitBridge({
      panel: makeRoundSnapshot(
        1,
        { allocatedCallLimit: 3, additionalCallLimit: 0, reservedCount: 2 },
        { callLimit: 6, concurrencyLimit: 1, reservedCount: 5 }
      ),
      initialConfig: LEGACY_CONFIG_WITHOUT_ROUNDS
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    const pureAllocHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(pureAllocHtml.includes('本轮预算 2/3'), true);
    assert.equal(pureAllocHtml.includes('本轮预算 2/0'), false);
    assert.equal(pureAllocHtml.includes('累计预算 5/6'), true);

    // 2. Mixed quota (allocated=2, additional=1, reserved=2; server total budget 5/7) -> 本轮预算 2/3, 累计预算 5/7 (no double count)
    env.setPanel(
      makeRoundSnapshot(
        2,
        { allocatedCallLimit: 2, additionalCallLimit: 1, reservedCount: 2 },
        { callLimit: 7, concurrencyLimit: 1, reservedCount: 5 }
      )
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const mixedHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(mixedHtml.includes('本轮预算 2/3'), true);
    assert.equal(mixedHtml.includes('累计预算 5/7'), true);

    // 3. Legacy round without allocatedCallLimit (additional=3, reserved=1; total 4/6) -> compatible, displays 本轮预算 1/3
    env.setPanel(
      makeRoundSnapshot(
        3,
        { additionalCallLimit: 3, reservedCount: 1 },
        { callLimit: 6, concurrencyLimit: 1, reservedCount: 4 }
      )
    );
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    const legacyRoundHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(legacyRoundHtml.includes('本轮预算 1/3'), true);
    assert.equal(legacyRoundHtml.includes('累计预算 4/6'), true);

    // 4. Bridge rejects malformed allocatedCallLimit (negative or non-integer)
    const badSnap = makeRoundSnapshot(
      4,
      { allocatedCallLimit: -1, additionalCallLimit: 2, reservedCount: 0 },
      { callLimit: 6, concurrencyLimit: 1, reservedCount: 2 }
    );
    const badEnv = createRoundLimitBridge({ panel: badSnap });
    const badCtrl = createPluginPanelController(badEnv.bridge);
    await badCtrl.load();
    assert.equal(badCtrl.getState().hostStatus, 'error');
    assert.equal(badCtrl.getState().readError?.code, 'invalid_response');
  });
});
