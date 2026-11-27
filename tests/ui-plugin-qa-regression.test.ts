import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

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

    // 3. Out-of-page read error box MUST be focusable (tabindex="-1") for keyboard/scroll feedback
    await controller.locateStatement('stmt-missing-404');
    const errHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(errHtml.includes('located-statement-box is-error" tabindex="-1"'), true);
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

    // Locate in-page reference from followup_answer highlights proposal stmt-fu05-p1 cleanly
    await controller.locateStatement('stmt-fu05-p1');
    assert.equal(controller.getState().historyHighlightedStatementId, 'stmt-fu05-p1');
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes('proposal-card is-highlighted'),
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

  it('cancels stale in-flight history locateStatement when user clicks an in-page statement or switches history meeting, and clears located box highlight', async () => {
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

    // Out-of-page ready located box highlights initially, then loses is-highlighted after clearHighlight()
    await controller.locateStatement('stmt-h-fast-out');
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes('located-statement-box is-highlighted'),
      true
    );
    controller.clearHighlight();
    const afterClearHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(afterClearHtml.includes('located-statement-box is-highlighted'), false);
    assert.equal(afterClearHtml.includes('located-statement-box" id="stmt-stmt-h-fast-out"'), true);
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
