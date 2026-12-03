import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
  type FollowupDetail,
  type FollowupItem,
  type FollowupListQuery,
  type FollowupReadQuery,
  type MeetingHistory,
  type MeetingHistoryListItem,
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
  renderPluginPanelView,
  type PluginPanelState
} from '../src/plugin-panel.ts';
import {
  createStatementLocator,
  syncPanelInlineControls,
  updatePanelEditingRegion,
  type InlinePatchDocument,
  type InlinePatchElement
} from '../src/plugin-inline-controls.ts';
import { ROLE_PRESETS } from '../src/plugin-roles.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-qa-01',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'omp', name: 'OMP', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

const THREE_SEAT_PREP_CONFIG: PreparationConfiguration = {
  topic: '图片上传如何兼顾可靠性与维护成本？',
  constraints: '保留三席准备配置',
  maxDiscussionRounds: 3,
  seats: [
    { seatId: 'seat-arch', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-impl', displayName: '实现席位', agent: 'codex', role: '工程实现' },
    { seatId: 'seat-critic', displayName: '反方评审席位', agent: 'antigravity', role: '风险/反方评审' }
  ]
};

const TWO_SEAT_FU05_CONFIG: PreparationConfiguration = {
  topic: '定向追问验收：两席首轮 + 单目标追问',
  constraints: '仅允许单目标追问，不计票',
  maxDiscussionRounds: 3,
  seats: [
    { seatId: 'seat-1', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'seat-2', displayName: '实现席位', agent: 'codex', role: '工程实现' }
  ]
};

const FU05_CLOSED_HISTORY: MeetingHistory = {
  meetingId: 'mtg-fu05-closed',
  inputVersion: 1,
  topic: TWO_SEAT_FU05_CONFIG.topic,
  phase: 'proposals_complete',
  dispatchedCount: 2,
  answeredCount: 2,
  budget: { callLimit: 3, concurrencyLimit: 1, reservedCount: 3 },
  seatProgress: [
    { seatId: 'seat-1', status: 'answered' },
    { seatId: 'seat-2', status: 'answered' }
  ],
  configurationRevision: 6,
  configuration: TWO_SEAT_FU05_CONFIG,
  closedAt: Date.UTC(2026, 10, 25, 11, 30, 0),
  hostSummary: '两席首轮提案与一次针对实现席位的定向追问已完成归档，仅功能验收，不宣称共识。'
};

function makeActiveMeeting(overrides: Partial<MeetingSummary> = {}): PanelSnapshot {
  return {
    project: TEST_PROJECT,
    revision: 1,
    state: 'meeting',
    binding: 'bound',
    meetingId: 'mtg-qa-active',
    inputVersion: 1,
    topic: TWO_SEAT_FU05_CONFIG.topic,
    phase: 'proposals_complete',
    dispatchedCount: 2,
    answeredCount: 2,
    budget: { callLimit: 3, concurrencyLimit: 1, reservedCount: 3 },
    seatProgress: [
      { seatId: 'seat-1', status: 'answered' },
      { seatId: 'seat-2', status: 'answered' }
    ],
    configurationRevision: 6,
    configuration: TWO_SEAT_FU05_CONFIG,
    ...overrides
  };
}

function createQaBridge(options: {
  panel: PanelSnapshot;
  config?: PreparationConfiguration | null;
  configRevision?: number;
  historyItems?: MeetingHistoryListItem[];
  readMeeting?: (meetingId: string) => Promise<unknown> | unknown;
  listStatements?: (query: StatementsQuery) => Promise<unknown> | unknown;
  readStatement?: (query: StatementQuery) => Promise<unknown> | unknown;
  listFollowups?: (query: FollowupListQuery) => Promise<unknown> | unknown;
  readFollowup?: (query: FollowupReadQuery) => Promise<unknown> | unknown;
}) {
  const calls: { name: string; input: unknown }[] = [];
  const bridge: OrcaFrameHostBridge = {
    plugin: {
      async request(name: string, input?: unknown): Promise<unknown> {
        calls.push({ name, input });
        if (name === pluginRequests.listAvailableAgents) {
          return { contractVersion, ok: true, value: { agents: TEST_CATALOG } };
        }
        if (name === pluginRequests.readPanel) {
          return { contractVersion, ok: true, value: options.panel };
        }
        if (name === pluginRequests.readConfiguration) {
          return {
            contractVersion,
            ok: true,
            value: {
              project: TEST_PROJECT,
              revision: options.configRevision ?? 7,
              configuration: options.config !== undefined ? options.config : THREE_SEAT_PREP_CONFIG
            }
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
          if (options.listStatements) return await options.listStatements(input as StatementsQuery);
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
        if (name === pluginRequests.followupCapability) {
          return { contractVersion, ok: true, value: { enabled: true } };
        }
        throw new Error(`Unexpected request: ${name}`);
      }
    }
  };
  return { bridge, calls };
}

describe('QA-01 UI regression: citation locate, read-only history & seat editing', () => {
  it('cancels stale in-flight out-of-page locateStatement when user clicks an in-page statement next, and keeps clearHighlight non-structural', async () => {
    let signalSlowStarted!: () => void;
    const slowStarted = new Promise<void>((resolve) => {
      signalSlowStarted = resolve;
    });
    let resolveSlow!: (val: unknown) => void;
    const slowDeferred = new Promise((resolve) => {
      resolveSlow = resolve;
    });

    const structuralFlags: boolean[] = [];
    const env = createQaBridge({
      panel: makeActiveMeeting(),
      listStatements: () => ({
        contractVersion,
        ok: true,
        value: {
          items: [
            {
              statementId: 'stmt-p1',
              seatId: 'seat-1',
              inputVersion: 1,
              kind: 'proposal',
              preview: '架构席位首轮提案正文预览'
            },
            {
              statementId: 'stmt-fu-ans',
              seatId: 'seat-2',
              inputVersion: 1,
              kind: 'followup_answer',
              requestId: 'req-fu-1',
              referenceStatementId: 'stmt-p1',
              preview: '实现席位定向回答'
            }
          ],
          nextCursor: null
        } satisfies StatementsWindow
      }),
      readStatement: (q) => {
        if (q.statementId === 'stmt-out-slow') {
          signalSlowStarted();
          return slowDeferred;
        }
        return {
          contractVersion,
          ok: false,
          error: { code: 'statement_not_found', message: '找不到分页外原文' }
        };
      }
    });

    const controller = createPluginPanelController(env.bridge, (_st: Readonly<PluginPanelState>, structural: boolean) => {
      structuralFlags.push(structural);
    });
    await controller.load();

    // 1. Start slow out-of-page locate, then immediately locate an in-page statement
    const slowPromise = controller.locateStatement('stmt-out-slow');
    await slowStarted;
    await controller.locateStatement('stmt-p1');
    assert.equal(controller.getState().highlightedStatementId, 'stmt-p1');
    assert.equal(controller.getState().locatedStatement, null);

    // Slow out-of-page locate resolves late -> MUST NOT overwrite locatedStatement!
    resolveSlow({
      contractVersion,
      ok: true,
      value: {
        statementId: 'stmt-out-slow',
        seatId: 'seat-1',
        inputVersion: 1,
        kind: 'proposal',
        text: '迟到的分页外原文不应出现',
        nextOffset: null
      } satisfies StatementPage
    });
    await slowPromise;
    assert.equal(controller.getState().locatedStatement, null);
    assert.equal(controller.getState().highlightedStatementId, 'stmt-p1');

    // 2. clearHighlight MUST notify non-structurally (structural=false) so DOM focus & open <details> are not wiped
    structuralFlags.length = 0;
    controller.clearHighlight();
    assert.equal(controller.getState().highlightedStatementId, null);
    assert.deepEqual(structuralFlags, [false]);

    // 3. Out-of-page read error in reader MUST be focusable (tabindex="-1") for keyboard/scroll feedback
    await controller.locateStatement('stmt-missing-404');
    const errHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(errHtml.includes('statement-reader" aria-label="读取发言失败" tabindex="-1"'), true);
    assert.equal(errHtml.includes('找不到分页外原文'), true);
  });

  it('loads followup_answer questions in closed FU-05 history on initial open, pagination, and manual reload, and keeps closed history free of live-activity states', async () => {
    const fu05ListItem: MeetingHistoryListItem = {
      meetingId: FU05_CLOSED_HISTORY.meetingId,
      closedAt: FU05_CLOSED_HISTORY.closedAt!,
      topic: FU05_CLOSED_HISTORY.topic,
      seatCount: 2,
      outcome: null
    };

    const stalePendingFollowup: FollowupItem = {
      meetingId: FU05_CLOSED_HISTORY.meetingId,
      inputVersion: 1,
      referenceStatementId: 'stmt-fu05-p1',
      targetSeatId: 'seat-2',
      requestId: 'req-stale-queued',
      phase: 'queued',
      createdAt: Date.UTC(2026, 10, 25, 11, 20, 0),
      reminder: 'sent'
    };

    const answeredDetail: FollowupDetail = {
      meetingId: FU05_CLOSED_HISTORY.meetingId,
      inputVersion: 1,
      referenceStatementId: 'stmt-fu05-p1',
      targetSeatId: 'seat-2',
      requestId: 'req-fu05-ans',
      phase: 'answered',
      createdAt: Date.UTC(2026, 10, 25, 11, 25, 0),
      reminder: 'sent',
      answerStatementId: 'stmt-fu05-ans',
      question: '如果对象存储回调超时，幂等补偿如何避免重复入库？'
    };

    let listFollowupsCount = 0;
    const readFollowupIds: string[] = [];

    const env = createQaBridge({
      panel: { project: TEST_PROJECT, revision: 7, state: 'empty', binding: 'bound' },
      historyItems: [fu05ListItem],
      readMeeting: () => ({ contractVersion, ok: true, value: FU05_CLOSED_HISTORY }),
      listStatements: (q) => {
        if (q.after === undefined) {
          return {
            contractVersion,
            ok: true,
            value: {
              items: [
                {
                  statementId: 'stmt-fu05-p1',
                  seatId: 'seat-1',
                  inputVersion: 1,
                  kind: 'proposal',
                  preview: '架构席位提案：客户端直传 + 状态机表。'
                },
                {
                  statementId: 'stmt-fu05-p2',
                  seatId: 'seat-2',
                  inputVersion: 1,
                  kind: 'proposal',
                  preview: '实现席位提案：服务端签名 + 唯一幂等键。'
                }
              ],
              nextCursor: 2
            } satisfies StatementsWindow
          };
        }
        return {
          contractVersion,
          ok: true,
          value: {
            items: [
              {
                statementId: 'stmt-fu05-ans',
                seatId: 'seat-2',
                inputVersion: 1,
                kind: 'followup_answer',
                requestId: answeredDetail.requestId,
                referenceStatementId: 'stmt-fu05-p1',
                preview: '通过数据库唯一约束 (upload_id, event_seq) 实现回调幂等。'
              }
            ],
            nextCursor: null
          } satisfies StatementsWindow
        };
      },
      // Simulate listFollowups page 1 NOT containing req-fu05-ans (only an older unfinished record)
      listFollowups: () => {
        listFollowupsCount += 1;
        return {
          contractVersion,
          ok: true,
          value: { items: [stalePendingFollowup], nextCursor: 1 }
        };
      },
      readFollowup: (q) => {
        readFollowupIds.push(q.requestId);
        if (q.requestId === answeredDetail.requestId) {
          return { contractVersion, ok: true, value: answeredDetail };
        }
        return {
          contractVersion,
          ok: true,
          value: { ...stalePendingFollowup, question: '闭会前未派发的遗留追问' } satisfies FollowupDetail
        };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Auto-opened closed FU-05 history -> switch to discussion tab & paginate page 2 (containing followup_answer)
    assert.equal(controller.getState().viewMode, 'history');
    controller.setMeetingTab('discussion');
    await controller.loadMoreStatements();

    // followup_answer loaded on page 2 MUST have triggered readFollowup for req-fu05-ans!
    assert.equal(readFollowupIds.includes(answeredDetail.requestId), true);
    const histHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(histHtml.includes('如果对象存储回调超时，幂等补偿如何避免重复入库？'), true);
    assert.equal(histHtml.includes('定位原文'), true);
    assert.equal(histHtml.includes('data-action="ask-followup"'), false);

    // Closed history MUST NOT display live-activity labels for historical unfinished followups
    assert.equal(histHtml.includes('追问排队中'), false);
    assert.equal(histHtml.includes('追问处理中'), false);
    assert.equal(histHtml.includes('条追问待答'), false);
    assert.equal(histHtml.includes('定向追问进行中'), false);

    // Locate in-page reference from followup_answer opens highlighted proposal stmt-fu05-p1 in reader cleanly
    await controller.locateStatement('stmt-fu05-p1');
    assert.equal(controller.getState().historyHighlightedStatementId, 'stmt-fu05-p1');
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes('statement-reader is-highlighted'),
      true
    );

    // Manual reload in history mode MUST refresh history followups as well
    const listBeforeReload = listFollowupsCount;
    await controller.reload();
    assert.equal(listFollowupsCount > listBeforeReload, true);

    // Strictly read-only: openFollowupComposer / submitFollowup do nothing and emit zero write calls
    await controller.openFollowupComposer('stmt-fu05-p1');
    assert.equal(controller.getState().followupDraft, null);
    assert.equal(await controller.submitFollowup(), false);
    assert.equal(env.calls.some((c) => c.name === pluginRequests.submitFollowup), false);
    assert.equal(env.calls.some((c) => c.name === pluginRequests.saveConfiguration), false);
  });

  it('enforces seat editing invariants: 12-seat cap, stable seatId across agent switch, preset/custom transitions & draft restore', async () => {
    const env = createQaBridge({
      panel: { project: TEST_PROJECT, revision: 7, state: 'empty', binding: 'bound' }
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Start with 3 seats -> add 9 more to reach 12 -> 13th MUST be rejected and button disabled
    for (let i = 0; i < 9; i += 1) {
      assert.ok(controller.addSeatFromAgent('codex'));
    }
    assert.equal(controller.getState().draft.seats.length, 12);
    assert.equal(controller.addSeatFromAgent('claude'), null);
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes(
        'data-action="toggle-agent-picker" aria-expanded="false" disabled'
      ),
      true
    );

    // Switch agent on seat 0 keeps exact seatId and custom displayName
    controller.setSeatField(0, 'displayName', '核心架构官');
    controller.setSeatField(0, 'agent', 'omp');
    assert.equal(controller.getState().draft.seats[0]?.seatId, 'seat-arch');
    assert.equal(controller.getState().draft.seats[0]?.displayName, '核心架构官');
    assert.equal(controller.getState().draft.seats[0]?.agent, 'omp');

    // Preset -> Custom -> Preset clears customRoleSeatIds cleanly
    controller.selectSeatRolePreset(0, 'custom');
    assert.equal(controller.getState().customRoleSeatIds['seat-arch'], true);
    controller.selectSeatRolePreset(0, 'ops');
    assert.equal(controller.getState().customRoleSeatIds['seat-arch'], undefined);
    assert.equal(controller.getState().draft.seats[0]?.role, ROLE_PRESETS[4]!.roleText);

    // Discard edits restores exact 3-seat saved configuration
    controller.discardLocalEdits();
    assert.equal(controller.getState().dirty, false);
    assert.equal(controller.getState().draft.seats.length, 3);
    assert.equal(controller.getState().draft.seats[0]?.agent, 'claude');
  });

  it('syncs inline DOM controls accurately for seat displayName fallback, custom role badge/snippet, error border cleanup, and highlight clearing without re-render', async () => {
    const env = createQaBridge({
      panel: { project: TEST_PROJECT, revision: 7, state: 'empty', binding: 'bound' },
      config: {
        topic: '内联 DOM 同步测试',
        constraints: '',
        seats: [
          { seatId: 'seat-arch', displayName: '架构席位', agent: 'claude', role: ROLE_PRESETS[0]!.roleText }
        ]
      }
    });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    class FakeClassList {
      private set = new Set<string>();
      constructor(initial: string[] = []) {
        for (const c of initial) this.set.add(c);
      }
      add(c: string) {
        this.set.add(c);
      }
      remove(c: string) {
        this.set.delete(c);
      }
      toggle(c: string, force?: boolean) {
        const next = force ?? !this.set.has(c);
        if (next) this.set.add(c);
        else this.set.delete(c);
        return next;
      }
      contains(c: string) {
        return this.set.has(c);
      }
    }

    const makeEl = (id: string, classes: string[] = []) => ({
      id,
      textContent: '',
      innerHTML: '',
      disabled: false,
      removed: false,
      attrs: new Map<string, string>(),
      classList: new FakeClassList(classes),
      setAttribute(name: string, value: string) {
        this.attrs.set(name, value);
      },
      remove() {
        this.removed = true;
      }
    });

    const dirtyBadge = makeEl('dirty-indicator');
    const discardBtn = makeEl('discard-btn');
    const seatItem = makeEl('seat-item-0', ['seat-item', 'has-error']);
    const seatRowName = makeEl('seat-row-name-0');
    const seatRoleBadge = makeEl('seat-role-badge-0');
    const seatRoleSnippet = makeEl('seat-role-snippet-0');
    const nameInput = makeEl('name-input-0', ['is-invalid']);
    const nameErrSlot = makeEl('name-err-0');
    nameErrSlot.innerHTML = '<span class="field-error-msg">必填</span>';
    const highlightedCard = makeEl('stmt-stmt-p1', ['proposal-card', 'is-highlighted']);
    const saveBanner = makeEl('save-error-banner');

    const byId: Record<string, ReturnType<typeof makeEl>> = {
      'dirty-indicator': dirtyBadge,
      'save-error-banner': saveBanner
    };
    const bySelector: Record<string, ReturnType<typeof makeEl>> = {
      '[data-action="discard-edits"]': discardBtn,
      '[data-seat-index="0"] .seat-row-name': seatRowName,
      '[data-seat-index="0"] .seat-role-badge': seatRoleBadge,
      '[data-seat-index="0"] .seat-role-snippet': seatRoleSnippet,
      '.seat-item[data-seat-index="0"]': seatItem,
      '[data-error-for="seats[0].displayName"]': nameErrSlot,
      '[name="seats[0].displayName"]': nameInput
    };

    const fakeDoc: InlinePatchDocument = {
      getElementById(id: string): InlinePatchElement | null {
        return byId[id] ?? null;
      },
      querySelector(sel: string): InlinePatchElement | null {
        return bySelector[sel] ?? null;
      },
      querySelectorAll(sel: string): Iterable<InlinePatchElement> {
        if (sel === '#panel-body .is-highlighted') {
          return highlightedCard.classList.contains('is-highlighted') ? [highlightedCard] : [];
        }
        return [];
      }
    };

    // 1. Clearing displayName MUST fall back to catalog name 'Claude Code' (NOT raw 'claude') and clear .has-error
    controller.setSeatField(0, 'displayName', '');
    syncPanelInlineControls(fakeDoc, controller.getState(), 'seats[0].displayName');
    assert.equal(seatRowName.textContent, 'Claude Code');
    assert.equal(seatItem.classList.contains('has-error'), false);
    assert.equal(nameInput.classList.contains('is-invalid'), false);
    assert.equal(nameErrSlot.innerHTML, '');
    assert.equal(dirtyBadge.textContent, '未保存更改');
    assert.equal(discardBtn.disabled, false);

    // 2. Typing custom role updates .seat-role-badge + .is-custom + .seat-role-snippet live
    controller.setSeatField(0, 'role', '专门审查并发竞态与存储一致性');
    syncPanelInlineControls(fakeDoc, controller.getState(), 'seats[0].role');
    assert.equal(seatRoleBadge.textContent, '自定义');
    assert.equal(seatRoleBadge.classList.contains('is-custom'), true);
    assert.equal(seatRoleSnippet.textContent, '专门审查并发竞态与存储一致性');

    // 3. Clearing custom role updates badge to 未设角色
    controller.setSeatField(0, 'role', '   ');
    syncPanelInlineControls(fakeDoc, controller.getState(), 'seats[0].role');
    assert.equal(seatRoleBadge.textContent, '未设角色');
    assert.equal(seatRoleSnippet.textContent, '');

    // 4. Non-structural clearHighlight sync removes .is-highlighted in place without wiping DOM
    syncPanelInlineControls(fakeDoc, controller.getState());
    assert.equal(highlightedCard.classList.contains('is-highlighted'), false);
  });

  it('ignores stale history origins and keeps the loaded origin readable after clearing its highlight', async () => {
    let signalSlowStarted!: () => void;
    const slowStarted = new Promise<void>((resolve) => {
      signalSlowStarted = resolve;
    });
    let resolveSlow!: (val: unknown) => void;
    const slowDeferred = new Promise((resolve) => {
      resolveSlow = resolve;
    });

    const histItem: MeetingHistoryListItem = {
      meetingId: FU05_CLOSED_HISTORY.meetingId,
      closedAt: FU05_CLOSED_HISTORY.closedAt!,
      topic: FU05_CLOSED_HISTORY.topic,
      seatCount: 2,
      outcome: null
    };

    const env = createQaBridge({
      panel: { project: TEST_PROJECT, revision: 7, state: 'empty', binding: 'bound' },
      historyItems: [histItem],
      readMeeting: () => ({ contractVersion, ok: true, value: FU05_CLOSED_HISTORY }),
      listStatements: () => ({
        contractVersion,
        ok: true,
        value: {
          items: [
            {
              statementId: 'stmt-h-in',
              seatId: 'seat-1',
              inputVersion: 1,
              kind: 'proposal',
              preview: '历史页内提案'
            }
          ],
          nextCursor: null
        } satisfies StatementsWindow
      }),
      readStatement: (q) => {
        if (q.statementId === 'stmt-h-slow-out') {
          signalSlowStarted();
          return slowDeferred;
        }
        return {
          contractVersion,
          ok: true,
          value: {
            statementId: q.statementId,
            seatId: 'seat-2',
            inputVersion: 1,
            kind: 'proposal',
            text: '分页外历史原文',
            nextOffset: null
          } satisfies StatementPage
        };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Start slow out-of-page history locate, then click in-page statement
    const slowP = controller.locateStatement('stmt-h-slow-out');
    await slowStarted;
    await controller.locateStatement('stmt-h-in');
    resolveSlow({
      contractVersion,
      ok: true,
      value: {
        statementId: 'stmt-h-slow-out',
        seatId: 'seat-2',
        inputVersion: 1,
        kind: 'proposal',
        text: '迟到的历史分页外原文',
        nextOffset: null
      } satisfies StatementPage
    });
    await slowP;
    assert.equal(controller.getState().historyLocatedStatement, null);
    assert.equal(controller.getState().historyHighlightedStatementId, 'stmt-h-in');

    await controller.locateStatement('stmt-h-fast-out');
    assert.equal(controller.getState().historyHighlightedStatementId, 'stmt-h-fast-out');
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('分页外历史原文'), true);
    controller.clearHighlight();
    assert.equal(controller.getState().historyHighlightedStatementId, null);
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('分页外历史原文'), true);
  });

  it('guards repeated same-ID locate completions in both resolution orders, preserves full highlight duration, and prevents post-dispose side effects', async () => {
    interface ScheduledTask {
      readonly id: number;
      readonly dueAt: number;
      readonly cb: () => void;
      cancelled: boolean;
    }

    function createFakeScheduler() {
      let now = 0;
      let nextId = 1;
      const tasks: ScheduledTask[] = [];
      let scheduledCount = 0;
      let clearedCount = 0;
      return {
        get now() {
          return now;
        },
        get scheduledCount() {
          return scheduledCount;
        },
        get clearedCount() {
          return clearedCount;
        },
        activeCount() {
          return tasks.filter((t) => !t.cancelled).length;
        },
        setTimeout(cb: () => void, delayMs: number): number {
          const id = nextId++;
          scheduledCount += 1;
          tasks.push({ id, dueAt: now + delayMs, cb, cancelled: false });
          return id;
        },
        clearTimeout(handle: number): void {
          const found = tasks.find((t) => t.id === handle);
          if (found && !found.cancelled) {
            found.cancelled = true;
            clearedCount += 1;
          }
        },
        advanceBy(ms: number): void {
          const target = now + ms;
          while (true) {
            const next = tasks
              .filter((t) => !t.cancelled && t.dueAt <= target)
              .sort((a, b) => a.dueAt - b.dueAt || a.id - b.id)[0];
            if (!next) break;
            now = next.dueAt;
            next.cancelled = true;
            next.cb();
          }
          now = target;
        }
      };
    }

    function createDeferred<T>() {
      let resolve!: (val: T) => void;
      const promise = new Promise<T>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    }

    // Scenario 1: Same out-of-page ID clicked twice; click #1 resolves AFTER click #2
    {
      const sched = createFakeScheduler();
      const d1 = createDeferred<void>();
      const d2 = createDeferred<void>();
      let calls = 0;
      let activeHighlight: string | null = null;
      let focusCount = 0;
      let scrollCount = 0;
      let clearCount = 0;

      const locator = createStatementLocator({
        locateStatement: async (id) => {
          calls += 1;
          activeHighlight = id;
          return calls === 1 ? d1.promise : d2.promise;
        },
        getActiveHighlightId: () => activeHighlight,
        clearHighlight: () => {
          clearCount += 1;
          activeHighlight = null;
        },
        findTargetElement: () => ({
          scrollIntoView: () => {
            scrollCount += 1;
          },
          focus: () => {
            focusCount += 1;
          }
        }),
        scheduler: sched,
        highlightDurationMs: 1800
      });

      const p1 = locator.locate('stmt-same');
      const p2 = locator.locate('stmt-same');

      // Click #2 resolves first -> focuses once and arms 1800ms timer
      d2.resolve();
      await p2;
      assert.equal(focusCount, 1);
      assert.equal(scrollCount, 1);
      assert.equal(sched.activeCount(), 1);

      // Advance 500ms, then stale click #1 resolves late -> MUST be ignored!
      sched.advanceBy(500);
      d1.resolve();
      await p1;
      assert.equal(focusCount, 1);
      assert.equal(scrollCount, 1);
      assert.equal(sched.scheduledCount, 1);
      assert.equal(sched.activeCount(), 1);

      // Highlight MUST remain active until full 1800ms after click #2 (remaining 1300ms)
      sched.advanceBy(1299);
      assert.equal(activeHighlight, 'stmt-same');
      assert.equal(clearCount, 0);
      sched.advanceBy(1);
      assert.equal(activeHighlight, null);
      assert.equal(clearCount, 1);
    }

    // Scenario 2: Same out-of-page ID clicked twice; click #1 resolves BEFORE click #2 while click #2 is already in flight
    {
      const sched = createFakeScheduler();
      const d1 = createDeferred<void>();
      const d2 = createDeferred<void>();
      let calls = 0;
      let activeHighlight: string | null = null;
      let focusCount = 0;
      let clearCount = 0;

      const locator = createStatementLocator({
        locateStatement: async (id) => {
          calls += 1;
          activeHighlight = id;
          return calls === 1 ? d1.promise : d2.promise;
        },
        getActiveHighlightId: () => activeHighlight,
        clearHighlight: () => {
          clearCount += 1;
          activeHighlight = null;
        },
        findTargetElement: () => ({
          scrollIntoView: () => {},
          focus: () => {
            focusCount += 1;
          }
        }),
        scheduler: sched,
        highlightDurationMs: 1800
      });

      const p1 = locator.locate('stmt-same');
      const p2 = locator.locate('stmt-same');

      // Click #1 resolves at t=200ms while click #2 is still in flight -> MUST NOT focus or arm a timer!
      sched.advanceBy(200);
      d1.resolve();
      await p1;
      assert.equal(focusCount, 0);
      assert.equal(sched.scheduledCount, 0);

      // Click #2 resolves at t=700ms -> focuses once and starts a fresh 1800ms window (expires at t=2500ms)
      sched.advanceBy(500);
      d2.resolve();
      await p2;
      assert.equal(focusCount, 1);
      assert.equal(sched.scheduledCount, 1);

      // Past t=2000ms (where an unguarded click #1 timer would have fired) highlight MUST still hold!
      sched.advanceBy(1799);
      assert.equal(activeHighlight, 'stmt-same');
      assert.equal(clearCount, 0);
      sched.advanceBy(1);
      assert.equal(activeHighlight, null);
      assert.equal(clearCount, 1);
    }

    // Scenario 3: dispose() (pagehide) invalidates both an in-flight locate completion and a pending highlight timer
    {
      const sched = createFakeScheduler();
      const dInFlight = createDeferred<void>();
      let activeHighlight: string | null = 'stmt-live';
      let focusCount = 0;
      let scrollCount = 0;
      let clearCount = 0;

      const locator = createStatementLocator({
        locateStatement: async (id) => {
          activeHighlight = id;
          return dInFlight.promise;
        },
        getActiveHighlightId: () => activeHighlight,
        clearHighlight: () => {
          clearCount += 1;
          activeHighlight = null;
        },
        findTargetElement: () => ({
          scrollIntoView: () => {
            scrollCount += 1;
          },
          focus: () => {
            focusCount += 1;
          }
        }),
        scheduler: sched,
        highlightDurationMs: 1800
      });

      const pending = locator.locate('stmt-dispose-test');
      locator.dispose();
      dInFlight.resolve();
      await pending;

      // Also verify subsequent locate() after dispose() is a no-op
      await locator.locate('stmt-after-dispose');
      sched.advanceBy(5000);

      assert.equal(focusCount, 0);
      assert.equal(scrollCount, 0);
      assert.equal(sched.scheduledCount, 0);
      assert.equal(clearCount, 0);

      // Separate instance: armed timer is cancelled on dispose() so advancing time never clears highlight
      const sched2 = createFakeScheduler();
      let cleared2 = 0;
      const locator2 = createStatementLocator({
        locateStatement: async () => {},
        getActiveHighlightId: () => 'stmt-armed',
        clearHighlight: () => {
          cleared2 += 1;
        },
        findTargetElement: () => ({ scrollIntoView: () => {}, focus: () => {} }),
        scheduler: sched2,
        highlightDurationMs: 1800
      });
      await locator2.locate('stmt-armed');
      assert.equal(sched2.activeCount(), 1);
      locator2.dispose();
      assert.equal(sched2.activeCount(), 0);
      assert.equal(sched2.clearedCount, 1);
      sched2.advanceBy(5000);
      assert.equal(cleared2, 0);
    }
  });
});

// This DOM fake treats every removal/reinsert as a real disconnect: focus and IME are lost.
// It intentionally cannot make a detach-and-refocus implementation pass continuity assertions.
class EditingElement {
  readonly tagName: string;
  readonly owner: { activeElement: EditingElement | null };
  readonly attrs = new Map<string, string>();
  readonly childNodes: EditingElement[] = [];
  parentElement: EditingElement | null = null;
  connectedRoot = false;
  selectionStart = 2;
  selectionEnd = 5;
  composing = false;
  valueAssignments = 0;
  private rawValue: string;

  constructor(
    owner: { activeElement: EditingElement | null },
    tag: string,
    attrs: Record<string, string> = {},
    children: EditingElement[] = [],
    value = ''
  ) {
    this.owner = owner;
    this.tagName = tag.toUpperCase();
    for (const [name, content] of Object.entries(attrs)) this.attrs.set(name, content);
    this.rawValue = value;
    for (const child of children) this.insertBefore(child, null);
  }

  get id() { return this.attrs.get('id') ?? ''; }
  get attributes() { return Array.from(this.attrs, ([name, value]) => ({ name, value })); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get nextSibling(): EditingElement | null {
    const siblings = this.parentElement?.childNodes;
    return siblings?.[(siblings.indexOf(this)) + 1] ?? null;
  }
  get isConnected(): boolean { return this.parentElement?.isConnected ?? this.connectedRoot; }
  get value() { return this.rawValue; }
  set value(value: string) {
    this.rawValue = value;
    this.valueAssignments += 1;
    this.selectionStart = this.selectionEnd = value.length;
    this.composing = false;
  }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  hasAttribute(name: string) { return this.attrs.has(name); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const key = part.trim();
      if (key.startsWith('#')) return this.id === key.slice(1);
      if (key.startsWith('[')) return this.hasAttribute(key.slice(1, -1));
      return this.tagName === key.toUpperCase();
    });
  }
  closest(selector: string): EditingElement | null {
    let node: EditingElement | null = this;
    while (node && !node.matches(selector)) node = node.parentElement;
    return node;
  }
  querySelectorAll(selector: string): EditingElement[] {
    return this.childNodes.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector)
    ]);
  }
  querySelector(selector: string): EditingElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  removeChild(child: EditingElement): EditingElement {
    assert.equal(child.parentElement, this);
    const active = this.owner.activeElement;
    for (let node = active; node; node = node.parentElement) {
      if (node !== child) continue;
      active!.composing = false;
      this.owner.activeElement = null;
      break;
    }
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentElement = null;
    return child;
  }
  insertBefore(child: EditingElement, before: EditingElement | null): EditingElement {
    child.parentElement?.removeChild(child);
    const index = before === null ? this.childNodes.length : this.childNodes.indexOf(before);
    assert.notEqual(index, -1);
    this.childNodes.splice(index, 0, child);
    child.parentElement = this;
    return child;
  }
}

const EDITING_STATE: Readonly<PluginPanelState> = {
  ...createPluginPanelController(null).getState(),
  configProject: TEST_PROJECT,
  panel: makeActiveMeeting(),
  followupDraft: {
    scope: { projectId: TEST_PROJECT.projectId, meetingId: 'mtg-qa-active', inputVersion: 1, referenceStatementId: 'stmt-p1' },
    requestId: 'draft-original', targetSeatId: 'seat-1', question: '追问草稿正在输入', open: true,
    pendingSwitchStatementId: null, submitting: false, submitError: null
  }
};

function editingFixture(options: { composer?: boolean; seats?: string[]; disabled?: boolean; error?: boolean; status?: string } = {}) {
  const owner: { activeElement: EditingElement | null } = { activeElement: null };
  const controlAttrs: Record<string, string> = options.disabled ? { disabled: '' } : {};
  const inputs = options.composer
    ? [new EditingElement(owner, 'textarea', { id: 'followup-question-input', ...controlAttrs }, [], '追问草稿正在输入')]
    : [
        new EditingElement(owner, 'textarea', { id: 'config-topic', ...controlAttrs }, [], '议题草稿正在输入'),
        new EditingElement(owner, 'textarea', { id: 'config-constraints', ...controlAttrs }, [], '约束草稿正在输入')
      ];
  const seatInputs = (options.seats ?? []).map((seatId, index) => new EditingElement(owner, 'input', {
    name: `seats[${index}].displayName`, 'data-seat-field': 'displayName', ...controlAttrs
  }, [], seatId));
  const form = new EditingElement(owner, 'form', { id: options.composer ? 'followup-form' : 'config-form' }, [
    ...(options.error ? [new EditingElement(owner, 'aside', { id: 'save-error-banner' })] : []),
    ...inputs.map((input) => new EditingElement(owner, 'label', {}, [input])),
    new EditingElement(owner, 'div', { class: 'seat-list' }, seatInputs.map((input, index) =>
      new EditingElement(owner, 'div', { 'data-seat-id': options.seats![index]! }, [input])
    )),
    new EditingElement(owner, 'button', { id: 'submit', ...controlAttrs })
  ]);
  const root = new EditingElement(owner, 'div', { id: options.composer ? 'composer-slot' : 'panel-body' }, [
    new EditingElement(owner, 'section', { id: 'meeting-display', 'data-status': options.status ?? 'old' }),
    new EditingElement(owner, 'details', { id: 'editing-fold' }, [form])
  ]);
  const container = new EditingElement(owner, 'div', { id: root.id });
  const scope = updatePanelEditingRegion(container as unknown as Element, root as unknown as Element, EDITING_STATE);
  return { root: container, form, inputs, seatInputs, owner, scope };
}

describe('stable panel editing regions', () => {
  it('keeps config/topic/constraint/seat nodes connected with focus, selection and composition while meeting display refreshes', () => {
    for (const field of ['topic', 'constraints', 'seat'] as const) {
      const current = editingFixture({ seats: ['seat-a', 'seat-b'] });
      current.root.connectedRoot = true;
      const editing = field === 'seat' ? current.seatInputs[1]! : current.inputs[field === 'topic' ? 0 : 1]!;
      current.owner.activeElement = editing;
      editing.composing = true;
      const next = editingFixture({ seats: ['seat-a', 'seat-b'], status: 'new answer' });
      updatePanelEditingRegion(current.root as unknown as Element, next.root as unknown as Element, EDITING_STATE, current.scope);
      assert.equal(current.root.querySelector('#config-form'), current.form);
      assert.equal(editing.isConnected, true);
      assert.equal(current.owner.activeElement, editing);
      assert.deepEqual([editing.selectionStart, editing.selectionEnd], [2, 5]);
      assert.equal(editing.composing, true);
      assert.equal(editing.valueAssignments, 0);
      assert.equal(current.root.querySelector('#meeting-display')?.getAttribute('data-status'), 'new answer');
      assert.equal(current.root.id, 'panel-body');
    }
  });

  it('keeps the followup question during asynchronous display updates and reflects disable/error/restore states in place', () => {
    const current = editingFixture({ composer: true });
    current.root.connectedRoot = true;
    const question = current.inputs[0]!;
    current.owner.activeElement = question;
    question.composing = true;
    updatePanelEditingRegion(current.root as unknown as Element, editingFixture({ composer: true }).root as unknown as Element, EDITING_STATE, current.scope);
    assert.equal(current.owner.activeElement, question);
    assert.equal(question.isConnected, true);
    assert.equal(question.composing, true);
    assert.equal(question.valueAssignments, 0);

    const submitting = editingFixture({ composer: true, disabled: true, error: true });
    updatePanelEditingRegion(current.root as unknown as Element, submitting.root as unknown as Element, EDITING_STATE, current.scope);
    assert.equal(question.hasAttribute('disabled'), true);
    assert.ok(current.root.querySelector('#save-error-banner'));
    assert.equal(current.root.querySelector('#submit')?.hasAttribute('disabled'), true);
    const restored = editingFixture({ composer: true });
    restored.inputs[0]!.value = '明确还原的新内容';
    updatePanelEditingRegion(current.root as unknown as Element, restored.root as unknown as Element, EDITING_STATE, current.scope);
    assert.equal(question.hasAttribute('disabled'), false);
    assert.equal(current.root.querySelector('#save-error-banner'), null);
    assert.equal(question.value, '明确还原的新内容');
  });

  it('removes the deleted seat but retains the surviving seat identity when its field index changes', () => {
    const current = editingFixture({ seats: ['seat-a', 'seat-b'] });
    current.root.connectedRoot = true;
    const survivor = current.seatInputs[1]!;
    current.owner.activeElement = survivor;
    updatePanelEditingRegion(current.root as unknown as Element, editingFixture({ seats: ['seat-b'] }).root as unknown as Element, EDITING_STATE, current.scope);
    assert.equal(current.seatInputs[0]!.isConnected, false);
    assert.equal(survivor.isConnected, true);
    assert.equal(current.owner.activeElement, survivor);
    assert.equal(survivor.getAttribute('name'), 'seats[0].displayName');
    assert.equal(survivor.value, 'seat-b');
  });

  it('replaces forms at project/meeting/draft boundaries instead of reusing previous-scope controls', () => {
    const switches: Readonly<PluginPanelState>[] = [
      { ...EDITING_STATE, configProject: { ...TEST_PROJECT, projectId: 'other-project' } },
      { ...EDITING_STATE, panel: makeActiveMeeting({ meetingId: 'other-meeting' }) },
      { ...EDITING_STATE, followupDraft: { ...EDITING_STATE.followupDraft!, requestId: 'other-draft' } }
    ];
    for (const [index, state] of switches.entries()) {
      const composer = index === 2;
      const current = editingFixture({ composer });
      current.root.connectedRoot = true;
      current.owner.activeElement = current.inputs[0]!;
      const next = editingFixture({ composer });
      updatePanelEditingRegion(current.root as unknown as Element, next.root as unknown as Element, state, current.scope);
      assert.equal(current.inputs[0]!.isConnected, false);
      assert.equal(current.owner.activeElement, null);
      assert.notEqual(current.root.querySelector(composer ? '#followup-form' : '#config-form'), current.form);
    }
  });

  it('does not unlock an unknown-result followup payload during an inline patch', async () => {
    const env = createQaBridge({ panel: makeActiveMeeting() });
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    const draft = {
      scope: { projectId: TEST_PROJECT.projectId, meetingId: 'mtg-qa-active', inputVersion: 1, referenceStatementId: 'stmt-p1' },
      requestId: 'retry-original', targetSeatId: 'seat-1', question: '保留原问题', open: true,
      pendingSwitchStatementId: null, submitting: false,
      submitError: { code: 'transport_error', message: '结果未知', retrySameRequest: true }
    };
    const state = { ...controller.getState(), followupDraft: draft };
    const question = { disabled: false } as InlinePatchElement;
    const target = { disabled: false } as InlinePatchElement;
    const doc: InlinePatchDocument = {
      getElementById: (id) => id === 'followup-question-input' ? question : null,
      querySelector: () => null,
      querySelectorAll: (selector) => selector === '[data-action="select-followup-target"]' ? [target] : []
    };
    syncPanelInlineControls(doc, state);
    assert.equal(question.disabled, true);
    assert.equal(target.disabled, true);
    draft.submitError.retrySameRequest = false;
    syncPanelInlineControls(doc, state);
    assert.equal(question.disabled, false);
    assert.equal(target.disabled, false);
    draft.submitting = true;
    syncPanelInlineControls(doc, state);
    assert.equal(question.disabled, true);
    assert.equal(target.disabled, true);
  });

  it('R5: preserves decision-package raw textarea node, focus, and full/partial selection across panelChanged, active-meeting churn, and diagnostics toggle, and resets on scope/content change', async () => {
    const closedPkgMeeting = {
      ...FU05_CLOSED_HISTORY,
      meetingId: 'mtg-r5-hist-a',
      closedAt: Date.UTC(2026, 11, 1, 10, 0, 0)
    };
    const closedPkgResult = {
      package: {
        readAt: 1000,
        meeting: closedPkgMeeting,
        rounds: [],
        statements: [],
        followups: []
      },
      markdown: '# Refra 决策包原文\n第一段测试正文内容。\n第二段补充说明。'
    };
    const basePkgState: Readonly<PluginPanelState> = {
      ...createPluginPanelController(null).getState(),
      hostStatus: 'ready',
      configProject: TEST_PROJECT,
      configRevision: 1,
      panel: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' },
      viewMode: 'history',
      selectedHistoryMeetingId: closedPkgMeeting.meetingId,
      selectedHistoryStatus: 'ready',
      selectedHistoryDetail: closedPkgMeeting,
      decisionPackageOpen: true,
      decisionPackageMeetingId: closedPkgMeeting.meetingId,
      decisionPackageStatus: 'ready',
      decisionPackageResult: closedPkgResult,
      decisionPackageJsonText: JSON.stringify(closedPkgResult.package, null, 2),
      decisionPackageViewMode: 'raw-md',
      decisionPackageRawSelected: true
    };

    const buildRawPanelDom = (
      owner: { activeElement: EditingElement | null },
      options: { text: string; diagnostics?: boolean; selectedHint?: boolean }
    ) => {
      const children: EditingElement[] = [];
      if (options.diagnostics) {
        children.push(new EditingElement(owner, 'section', { id: 'diagnostics-drawer', class: 'diagnostics-drawer' }));
      }
      const textarea = new EditingElement(
        owner,
        'textarea',
        { id: 'pkg-raw-textarea', class: 'pkg-raw-textarea', readonly: '' },
        [],
        options.text
      );
      const footerInfo = new EditingElement(owner, 'span', {
        class: options.selectedHint ? 'pkg-footer-info is-selected' : 'pkg-footer-info'
      });
      const section = new EditingElement(owner, 'section', { class: 'pkg-reader' }, [
        new EditingElement(owner, 'div', { class: 'reader-topbar' }),
        new EditingElement(owner, 'div', { class: 'pkg-raw-body' }, [
          new EditingElement(owner, 'div', { class: 'pkg-raw-hint' }),
          textarea
        ]),
        new EditingElement(owner, 'div', { class: 'pkg-footer-wrap' }, [
          new EditingElement(owner, 'div', { class: 'pkg-footer' }, [footerInfo])
        ])
      ]);
      children.push(section);
      return new EditingElement(owner, 'div', { id: 'panel-body' }, children);
    };

    // 1. Same project/history/format/content: full selection AND partial selection survive panelChanged, active meeting change, and diagnostics toggle
    for (const selection of [
      { name: 'full', start: 0, end: closedPkgResult.markdown.length, rawSelected: true },
      { name: 'partial', start: 4, end: 14, rawSelected: false }
    ]) {
      const owner: { activeElement: EditingElement | null } = { activeElement: null };
      const container = new EditingElement(owner, 'div', { id: 'panel-body' });
      container.connectedRoot = true;
      const st0: Readonly<PluginPanelState> = { ...basePkgState, decisionPackageRawSelected: selection.rawSelected };
      let scope = updatePanelEditingRegion(
        container as unknown as Element,
        buildRawPanelDom(owner, { text: closedPkgResult.markdown, selectedHint: selection.rawSelected }) as unknown as Element,
        st0
      );
      const ta = container.querySelector('#pkg-raw-textarea')!;
      ta.selectionStart = selection.start;
      ta.selectionEnd = selection.end;
      owner.activeElement = ta;

      // (a) Same-project panelChanged refresh with unrelated active meeting starting/changing
      const stWithActiveMeeting: Readonly<PluginPanelState> = {
        ...st0,
        panel: makeActiveMeeting({ meetingId: 'mtg-unrelated-active-1' })
      };
      scope = updatePanelEditingRegion(
        container as unknown as Element,
        buildRawPanelDom(owner, { text: closedPkgResult.markdown, selectedHint: selection.rawSelected }) as unknown as Element,
        stWithActiveMeeting,
        scope
      );
      assert.equal(ta.isConnected, true, `${selection.name}: textarea must remain connected after unrelated active meeting change`);
      assert.equal(container.querySelector('#pkg-raw-textarea'), ta);
      assert.equal(owner.activeElement, ta);
      assert.deepEqual([ta.selectionStart, ta.selectionEnd], [selection.start, selection.end]);
      assert.equal(ta.valueAssignments, 0);

      // (b) Diagnostics drawer opens and closes -> sibling added/removed without detaching textarea
      const stDiagOpen: Readonly<PluginPanelState> = { ...stWithActiveMeeting, diagnosticsOpen: true };
      scope = updatePanelEditingRegion(
        container as unknown as Element,
        buildRawPanelDom(owner, { text: closedPkgResult.markdown, diagnostics: true, selectedHint: selection.rawSelected }) as unknown as Element,
        stDiagOpen,
        scope
      );
      assert.ok(container.querySelector('#diagnostics-drawer'));
      assert.equal(ta.isConnected, true, `${selection.name}: textarea must stay connected when diagnostics opens`);
      assert.equal(owner.activeElement, ta);
      assert.deepEqual([ta.selectionStart, ta.selectionEnd], [selection.start, selection.end]);
      assert.equal(ta.valueAssignments, 0);

      scope = updatePanelEditingRegion(
        container as unknown as Element,
        buildRawPanelDom(owner, { text: closedPkgResult.markdown, diagnostics: false, selectedHint: selection.rawSelected }) as unknown as Element,
        stWithActiveMeeting,
        scope
      );
      assert.equal(container.querySelector('#diagnostics-drawer'), null);
      assert.equal(ta.isConnected, true, `${selection.name}: textarea must stay connected when diagnostics closes`);
      assert.equal(owner.activeElement, ta);
      assert.deepEqual([ta.selectionStart, ta.selectionEnd], [selection.start, selection.end]);
      assert.equal(ta.valueAssignments, 0);
    }

    // 2. Boundary changes MUST replace the textarea node and clear focus/selection instead of preserving stale controls
    const boundaryCases: Array<{
      label: string;
      nextState: Readonly<PluginPanelState>;
      nextText: string;
    }> = [
      {
        label: 'format switch raw-md -> raw-json',
        nextState: { ...basePkgState, decisionPackageViewMode: 'raw-json', decisionPackageRawSelected: false },
        nextText: basePkgState.decisionPackageJsonText
      },
      {
        label: 'history meeting switch',
        nextState: {
          ...basePkgState,
          selectedHistoryMeetingId: 'mtg-r5-hist-b',
          decisionPackageMeetingId: 'mtg-r5-hist-b',
          decisionPackageResult: {
            ...closedPkgResult,
            package: {
              ...closedPkgResult.package,
              meeting: { ...closedPkgMeeting, meetingId: 'mtg-r5-hist-b' }
            }
          },
          decisionPackageRawSelected: false
        },
        nextText: closedPkgResult.markdown
      },
      {
        label: 'project switch',
        nextState: {
          ...basePkgState,
          configProject: { ...TEST_PROJECT, projectId: 'other-project-r5' },
          decisionPackageRawSelected: false
        },
        nextText: closedPkgResult.markdown
      },
      {
        label: 'new read result (readAt changed)',
        nextState: {
          ...basePkgState,
          decisionPackageResult: {
            ...closedPkgResult,
            package: { ...closedPkgResult.package, readAt: 2000 }
          },
          decisionPackageRawSelected: false
        },
        nextText: closedPkgResult.markdown
      },
      {
        label: 'content text changed even with same readAt',
        nextState: { ...basePkgState, decisionPackageRawSelected: false },
        nextText: '# Refra 决策包原文\n内容已变化。'
      }
    ];

    for (const bc of boundaryCases) {
      const owner: { activeElement: EditingElement | null } = { activeElement: null };
      const container = new EditingElement(owner, 'div', { id: 'panel-body' });
      container.connectedRoot = true;
      const scope = updatePanelEditingRegion(
        container as unknown as Element,
        buildRawPanelDom(owner, { text: closedPkgResult.markdown, selectedHint: true }) as unknown as Element,
        basePkgState
      );
      const oldTa = container.querySelector('#pkg-raw-textarea')!;
      oldTa.selectionStart = 0;
      oldTa.selectionEnd = oldTa.value.length;
      owner.activeElement = oldTa;

      updatePanelEditingRegion(
        container as unknown as Element,
        buildRawPanelDom(owner, { text: bc.nextText, selectedHint: false }) as unknown as Element,
        bc.nextState,
        scope
      );
      assert.equal(oldTa.isConnected, false, `Expected old textarea detached on ${bc.label}`);
      assert.equal(owner.activeElement, null, `Expected activeElement cleared on ${bc.label}`);
      const nextTa = container.querySelector('#pkg-raw-textarea')!;
      assert.notEqual(nextTa, oldTa, `Expected fresh textarea on ${bc.label}`);
      assert.equal(nextTa.value, bc.nextText);
    }

    // 3. Controller integration: unrelated active meeting starting/closing via panelChanged keeps historical raw view open & hint accurate,
    // while explicit reload resets decisionPackageRawSelected
    let currentPanel: PanelSnapshot = { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' };
    let pkgReadAt = 1000;
    const env = createQaBridge({
      panel: currentPanel,
      historyItems: [
        {
          meetingId: closedPkgMeeting.meetingId,
          closedAt: closedPkgMeeting.closedAt,
          topic: closedPkgMeeting.topic,
          seatCount: 2,
          outcome: null
        }
      ],
      readMeeting: () => ({ contractVersion, ok: true, value: closedPkgMeeting })
    });
    const origRequest = env.bridge.plugin.request.bind(env.bridge.plugin);
    env.bridge.plugin.request = async (name, input) => {
      if (name === pluginRequests.readPanel) {
        return { contractVersion, ok: true, value: currentPanel };
      }
      if (name === pluginRequests.readDecisionPackage) {
        return {
          contractVersion,
          ok: true,
          value: {
            package: { ...closedPkgResult.package, readAt: pkgReadAt },
            markdown: `# Snapshot ${pkgReadAt}\n原文`
          }
        };
      }
      return origRequest(name, input);
    };
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.openDecisionPackage();
    controller.setDecisionPackageViewMode('raw-md');
    controller.setDecisionPackageRawSelected(true);

    // Unrelated active meeting starts in background -> panelChanged MUST NOT close historical raw package
    currentPanel = makeActiveMeeting({ meetingId: 'mtg-bg-started' });
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(controller.getState().viewMode, 'history');
    assert.equal(controller.getState().decisionPackageOpen, true);
    assert.equal(controller.getState().decisionPackageViewMode, 'raw-md');
    assert.equal(controller.getState().decisionPackageRawSelected, true);

    // Unrelated active meeting closes in background -> panelChanged MUST NOT close historical raw package
    currentPanel = { project: TEST_PROJECT, revision: 2, state: 'empty', binding: 'bound' };
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(controller.getState().viewMode, 'history');
    assert.equal(controller.getState().decisionPackageOpen, true);
    assert.equal(controller.getState().decisionPackageViewMode, 'raw-md');
    assert.equal(controller.getState().decisionPackageRawSelected, true);

    // Explicit reload updates package content -> MUST reset decisionPackageRawSelected to false
    pkgReadAt = 2000;
    await controller.reload();
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 2000);
    assert.equal(controller.getState().decisionPackageRawSelected, false);
  });
});

describe('shared in-flight origin reads', () => {
  for (const history of [false, true]) {
    it(`waits for the shared ${history ? 'history' : 'current'} origin before focusing and timing its highlight`, async t => {
      const statementId = 'pending-shared-origin';
      const text = '真实首段返回后才完成定位';
      let resolveRead!: (value: unknown) => void;
      const read = new Promise<unknown>((resolve) => { resolveRead = resolve; });
      const response = { contractVersion, ok: true, value: {
        statementId, seatId: 'seat-1', inputVersion: 1, kind: 'proposal', text, nextOffset: null
      } satisfies StatementPage };
      const env = createQaBridge({
        panel: history ? { project: TEST_PROJECT, revision: 7, state: 'empty', binding: 'bound' } : makeActiveMeeting(),
        historyItems: history ? [{ meetingId: FU05_CLOSED_HISTORY.meetingId, closedAt: FU05_CLOSED_HISTORY.closedAt!,
          topic: FU05_CLOSED_HISTORY.topic, seatCount: 2, outcome: null }] : [],
        readMeeting: () => ({ contractVersion, ok: true, value: FU05_CLOSED_HISTORY }),
        readStatement: () => read
      });
      const controller = createPluginPanelController(env.bridge);
      await controller.load();
      if (history) await controller.selectHistoryMeeting(FU05_CLOSED_HISTORY.meetingId);
      const activeHighlight = () => history
        ? controller.getState().historyHighlightedStatementId : controller.getState().highlightedStatementId;
      let now = 0, nextTimer = 0;
      const timers = new Map<number, { at: number; run(): void }>();
      const advance = (milliseconds: number) => {
        now += milliseconds;
        for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.run(); }
      };
      let focused = 'none';
      const locator = createStatementLocator({
        locateStatement: id => controller.locateStatement(id),
        getActiveHighlightId: activeHighlight,
        clearHighlight: () => controller.clearHighlight(),
        findTargetElement: id => {
          const texts = history ? controller.getState().historyStatementTexts : controller.getState().statementTexts;
          const kind = texts[id]?.statement ? 'body' : 'loading';
          return { scrollIntoView() {}, focus() { focused = kind; } };
        },
        scheduler: {
          setTimeout(run, delay) { const id = ++nextTimer; timers.set(id, { at: now + delay, run }); return id; },
          clearTimeout(id) { timers.delete(id); }
        }
      });
      const first = locator.locate(statementId);
      const second = locator.locate(statementId);
      try {
        await setImmediate();
        advance(2200);
        t.diagnostic(JSON.stringify({ phase: 'before-origin', history, focused, highlight: activeHighlight() }));
        assert.equal(activeHighlight(), statementId);
        assert.equal(focused, 'none');
        assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes(text), false);
        resolveRead(response);
        await Promise.all([first, second]);
        t.diagnostic(JSON.stringify({ phase: 'after-origin', history, focused, highlight: activeHighlight() }));
        assert.equal(focused, 'body');
        assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes(text), true);
        advance(1799);
        assert.equal(activeHighlight(), statementId);
        advance(1);
        assert.equal(activeHighlight(), null);
      } finally {
        resolveRead(response);
        await Promise.all([first, second]);
        locator.dispose();
      }
    });
  }
});
