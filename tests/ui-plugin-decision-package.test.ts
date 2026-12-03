import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
  type DecisionPackage,
  type DecisionPackageResult,
  type MeetingHistory,
  type MeetingHistoryListItem,
  type PanelProject,
  type PanelSnapshot,
  type PreparationConfiguration,
  type StatementsWindow
} from '../src/shared/plugin-contract.ts';
import type { OrcaFrameHostBridge } from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';
import {
  renderDecisionPackageView,
  selectDecisionPackageRawElement
} from '../src/plugin-decision-package-view.ts';
import {
  renderSafeMarkdown,
  renderStatementReaderView
} from '../src/plugin-statement-reader.ts';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const PROJECT_A: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-pkg-a',
  workspaceId: 'ws-pkg-a',
  workspaceName: 'orca-roundtable'
};

const PROJECT_B: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-pkg-b',
  workspaceId: 'ws-pkg-b',
  workspaceName: 'other-project'
};

const CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'omp', name: 'OMP', default: false }
];

const CONFIG_FULL: PreparationConfiguration = {
  topic: '订单超时关闭策略：延迟队列还是定时扫描？',
  constraints: '1. 不引入新消息中间件。\n2. 保障幂等关闭与低维护成本。',
  maxDiscussionRounds: 3,
  seats: [
    { seatId: 'seat-dup-1', displayName: '架构评审', agent: 'claude', role: '后端架构与数据一致性' },
    { seatId: 'seat-dup-2', displayName: '架构评审', agent: 'codex', role: '工程实现与可运维性' },
    { seatId: 'seat-risk', displayName: '反方席位', agent: 'omp', role: '边界故障与压测风险' }
  ]
};

const CLOSED_MEETING_A: MeetingHistory = {
  meetingId: 'mtg-closed-pkg-a',
  inputVersion: 3,
  topic: CONFIG_FULL.topic,
  phase: 'consensus',
  dispatchedCount: 9,
  answeredCount: 9,
  budget: { callLimit: 12, concurrencyLimit: 2, reservedCount: 9 },
  seatProgress: [
    { seatId: 'seat-dup-1', status: 'answered' },
    { seatId: 'seat-dup-2', status: 'answered' },
    { seatId: 'seat-risk', status: 'answered' }
  ],
  configurationRevision: 7,
  configuration: CONFIG_FULL,
  discussion: {
    roundId: 'rnd-pkg-2',
    roundNumber: 2,
    additionalCallLimit: 3,
    concurrencyLimit: 2,
    reservedCount: 3,
    candidate: {
      candidateId: 'cand-pkg-2',
      revision: 2,
      inputVersion: 3,
      text: '### 候选第 2 版\n\n采用分批定时扫描 + 复合索引：\n\n```sql\nCREATE INDEX idx_orders_status_expire_at ON orders (status, expire_at) WHERE status = \'PENDING\';\n```\n\n<script>alert("xss")</script>',
      sourceStatementIds: ['stmt-p-1', 'stmt-d1-risk', 'stmt-fup-ans-1']
    }
  },
  conclusion: {
    roundId: 'rnd-pkg-2',
    candidateId: 'cand-pkg-2',
    candidateRevision: 2,
    inputVersion: 3,
    outcome: 'consensus',
    statementIds: ['stmt-d2-1', 'stmt-d2-2', 'stmt-d2-risk']
  },
  closedAt: Date.UTC(2026, 11, 1, 10, 30, 0),
  hostSummary: '三席一致收敛到分批扫描加复合索引方案；索引需在线构建并在灰度期监控扫描耗时。'
};

const PACKAGE_A: DecisionPackage = {
  readAt: Date.UTC(2026, 11, 2, 7, 0, 0),
  meeting: { ...CLOSED_MEETING_A, closedAt: CLOSED_MEETING_A.closedAt! },
  rounds: [
    {
      round: {
        roundId: 'rnd-pkg-1',
        roundNumber: 1,
        additionalCallLimit: 3,
        concurrencyLimit: 2,
        reservedCount: 3,
        candidate: {
          candidateId: 'cand-pkg-1',
          revision: 1,
          inputVersion: 2,
          text: '候选第 1 版：单机每分钟定时扫描待支付订单。',
          sourceStatementIds: ['stmt-p-1', 'stmt-p-2']
        }
      },
      scopeConfirmation: '评估单机扫描在高峰期锁争用与索引开销。',
      materialStatementIds: ['stmt-p-1', 'stmt-p-2', 'stmt-p-3'],
      phase: 'disagreement',
      conclusion: {
        roundId: 'rnd-pkg-1',
        candidateId: 'cand-pkg-1',
        candidateRevision: 1,
        inputVersion: 2,
        outcome: 'disagreement',
        statementIds: ['stmt-d1-1', 'stmt-d1-2', 'stmt-d1-risk']
      },
      seatProgress: CLOSED_MEETING_A.seatProgress,
      budget: { callLimit: 12, concurrencyLimit: 2, reservedCount: 6 }
    },
    {
      round: CLOSED_MEETING_A.discussion!,
      scopeConfirmation: '补充部分复合索引与批次上限 500 条后再次评审。',
      materialStatementIds: ['stmt-p-1', 'stmt-d1-risk', 'stmt-fup-ans-1'],
      phase: 'consensus',
      conclusion: CLOSED_MEETING_A.conclusion,
      seatProgress: CLOSED_MEETING_A.seatProgress,
      budget: CLOSED_MEETING_A.budget
    }
  ],
  statements: [
    {
      statementId: 'stmt-p-1',
      seatId: 'seat-dup-1',
      inputVersion: 1,
      kind: 'proposal',
      text: '建议直接使用数据库定时批处理扫描，减少外部队列故障面。'
    },
    {
      statementId: 'stmt-p-2',
      seatId: 'seat-dup-2',
      inputVersion: 1,
      kind: 'proposal',
      text: '需要通过 `UPDATE ... LIMIT 500` 控制事务时长并配合幂等状态机。'
    },
    {
      statementId: 'stmt-p-3',
      seatId: 'seat-risk',
      inputVersion: 1,
      kind: 'proposal',
      text: '若缺失 `(status, expire_at)` 索引，扫描会退化为全表锁争用。'
    },
    {
      statementId: 'stmt-d1-1',
      seatId: 'seat-dup-1',
      inputVersion: 2,
      kind: 'discussion',
      stance: 'endorse',
      roundId: 'rnd-pkg-1',
      candidateId: 'cand-pkg-1',
      candidateRevision: 1,
      text: '认同定时扫描方向。'
    },
    {
      statementId: 'stmt-d1-2',
      seatId: 'seat-dup-2',
      inputVersion: 2,
      kind: 'discussion',
      stance: 'endorse',
      roundId: 'rnd-pkg-1',
      candidateId: 'cand-pkg-1',
      candidateRevision: 1,
      text: '整体可行，建议补齐批大小限制。'
    },
    {
      statementId: 'stmt-d1-risk',
      seatId: 'seat-risk',
      inputVersion: 2,
      kind: 'discussion',
      stance: 'object',
      roundId: 'rnd-pkg-1',
      candidateId: 'cand-pkg-1',
      candidateRevision: 1,
      text: '反对直接落地第 1 版：缺少部分复合索引定义与锁等待保护。',
      suggestion: '补充 `WHERE status = \'PENDING\'` 部分复合索引并限制单批 500 条。'
    },
    {
      statementId: 'stmt-fup-ans-1',
      seatId: 'seat-risk',
      inputVersion: 2,
      kind: 'followup_answer',
      requestId: 'req-fup-1',
      referenceStatementId: 'stmt-d1-risk',
      candidate: {
        roundId: 'rnd-pkg-1',
        candidateId: 'cand-pkg-1',
        candidateRevision: 1
      },
      text: '使用 `CREATE INDEX CONCURRENTLY` 可避免在线建索引阻塞写入。'
    },
    {
      statementId: 'stmt-d2-1',
      seatId: 'seat-dup-1',
      inputVersion: 3,
      kind: 'discussion',
      stance: 'endorse',
      roundId: 'rnd-pkg-2',
      candidateId: 'cand-pkg-2',
      candidateRevision: 2,
      text: '第 2 版已覆盖索引与批处理上限，认可。'
    },
    {
      statementId: 'stmt-d2-2',
      seatId: 'seat-dup-2',
      inputVersion: 3,
      kind: 'discussion',
      stance: 'endorse',
      roundId: 'rnd-pkg-2',
      candidateId: 'cand-pkg-2',
      candidateRevision: 2,
      text: '工程落地路径清晰，认可。'
    },
    {
      statementId: 'stmt-d2-risk',
      seatId: 'seat-risk',
      inputVersion: 3,
      kind: 'discussion',
      stance: 'endorse',
      roundId: 'rnd-pkg-2',
      candidateId: 'cand-pkg-2',
      candidateRevision: 2,
      text: '关键风险已关闭，认可第 2 版。'
    }
  ],
  followups: [
    {
      meetingId: CLOSED_MEETING_A.meetingId,
      inputVersion: 2,
      referenceStatementId: 'stmt-d1-risk',
      targetSeatId: 'seat-risk',
      requestId: 'req-fup-1',
      phase: 'answered',
      createdAt: Date.UTC(2026, 11, 1, 10, 15, 0),
      reminder: 'sent',
      answerStatementId: 'stmt-fup-ans-1',
      question: '建部分复合索引期间是否会锁表影响正常下单？',
      candidate: {
        roundId: 'rnd-pkg-1',
        candidateId: 'cand-pkg-1',
        candidateRevision: 1
      }
    },
    {
      meetingId: CLOSED_MEETING_A.meetingId,
      inputVersion: 3,
      referenceStatementId: 'stmt-p-2',
      targetSeatId: 'seat-dup-2',
      requestId: 'req-fup-2',
      phase: 'cancelled',
      createdAt: Date.UTC(2026, 11, 1, 10, 25, 0),
      reminder: 'pending',
      reason: 'meeting_stopped',
      question: '批量更新失败后的退避间隔是否需要单独配置？'
    }
  ]
};

const RESULT_A: DecisionPackageResult = {
  package: PACKAGE_A,
  markdown: '# Refra 已闭会议完整决策包\n\n## 会议信息\n\n```json\n{"meetingId":"mtg-closed-pkg-a"}\n```\n'
};

const CLOSED_MEETING_ZERO: MeetingHistory = {
  meetingId: 'mtg-closed-zero-b',
  inputVersion: 1,
  topic: '零派发直接归档会议',
  phase: 'awaiting_dispatch',
  dispatchedCount: 0,
  answeredCount: 0,
  budget: null,
  seatProgress: [{ seatId: 'seat-z-1', status: 'waiting' }],
  configurationRevision: 1,
  configuration: {
    topic: '零派发直接归档会议',
    constraints: '',
    seats: [{ seatId: 'seat-z-1', displayName: '唯一席位', agent: 'claude', role: '架构' }]
  },
  closedAt: Date.UTC(2026, 11, 1, 8, 0, 0)
};

const RESULT_ZERO: DecisionPackageResult = {
  package: {
    readAt: Date.UTC(2026, 11, 2, 7, 10, 0),
    meeting: { ...CLOSED_MEETING_ZERO, closedAt: CLOSED_MEETING_ZERO.closedAt! },
    rounds: [],
    statements: [],
    followups: []
  },
  markdown: '# Refra 已闭会议完整决策包\n\n无正式发言与候选轮次。\n'
};

const HISTORY_LIST: MeetingHistoryListItem[] = [
  {
    meetingId: CLOSED_MEETING_A.meetingId,
    closedAt: CLOSED_MEETING_A.closedAt!,
    topic: CLOSED_MEETING_A.topic,
    seatCount: 3,
    outcome: 'consensus'
  },
  {
    meetingId: CLOSED_MEETING_ZERO.meetingId,
    closedAt: CLOSED_MEETING_ZERO.closedAt!,
    topic: CLOSED_MEETING_ZERO.topic,
    seatCount: 1,
    outcome: null
  }
];

function createTestBridge(options?: {
  project?: PanelProject;
  panel?: PanelSnapshot;
  historyItems?: MeetingHistoryListItem[];
  readMeeting?: (meetingId: string) => Promise<unknown> | unknown;
  listStatements?: (meetingId: string) => Promise<unknown> | unknown;
  readDecisionPackage?: (meetingId: string) => Promise<unknown> | unknown;
}) {
  let currentProject = options?.project ?? PROJECT_A;
  let currentPanel: PanelSnapshot = options?.panel ?? {
    project: currentProject,
    revision: 1,
    state: 'empty',
    binding: 'bound'
  };
  let currentHistoryItems = options?.historyItems ?? HISTORY_LIST;
  const calls: { name: string; input: unknown }[] = [];

  const bridge: OrcaFrameHostBridge = {
    plugin: {
      async request(name: string, input?: unknown): Promise<unknown> {
        calls.push({ name, input });
        switch (name) {
          case pluginRequests.readPanel:
            return { contractVersion, ok: true, value: currentPanel };
          case pluginRequests.readConfiguration:
            return {
              contractVersion,
              ok: true,
              value: { project: currentProject, revision: 1, configuration: CONFIG_FULL }
            };
          case pluginRequests.listAvailableAgents:
            return { contractVersion, ok: true, value: { agents: CATALOG } };
          case pluginRequests.listHistory:
            return {
              contractVersion,
              ok: true,
              value: { items: currentHistoryItems, nextCursor: null }
            };
          case pluginRequests.readMeeting: {
            const { meetingId } = input as { meetingId: string };
            if (options?.readMeeting) return await options.readMeeting(meetingId);
            if (meetingId === CLOSED_MEETING_A.meetingId) {
              return { contractVersion, ok: true, value: CLOSED_MEETING_A };
            }
            if (meetingId === CLOSED_MEETING_ZERO.meetingId) {
              return { contractVersion, ok: true, value: CLOSED_MEETING_ZERO };
            }
            return {
              contractVersion,
              ok: false,
              error: { code: 'meeting_not_found', message: '未找到历史会议。' }
            };
          }
          case pluginRequests.listStatements: {
            const { meetingId } = input as { meetingId: string };
            if (options?.listStatements) return await options.listStatements(meetingId);
            // Simulate partial paginated statements (only 1 item loaded in history list)
            if (meetingId === CLOSED_MEETING_A.meetingId) {
              return {
                contractVersion,
                ok: true,
                value: {
                  items: [
                    {
                      statementId: 'stmt-p-1',
                      seatId: 'seat-dup-1',
                      inputVersion: 1,
                      kind: 'proposal',
                      preview: '分页只加载了首条摘要…'
                    }
                  ],
                  nextCursor: 1
                } satisfies StatementsWindow
              };
            }
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          }
          case pluginRequests.listFollowups:
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          case pluginRequests.readDecisionPackage: {
            const { meetingId } = input as { meetingId: string };
            if (options?.readDecisionPackage) {
              return await options.readDecisionPackage(meetingId);
            }
            if (meetingId === CLOSED_MEETING_A.meetingId) {
              return { contractVersion, ok: true, value: RESULT_A };
            }
            if (meetingId === CLOSED_MEETING_ZERO.meetingId) {
              return { contractVersion, ok: true, value: RESULT_ZERO };
            }
            return {
              contractVersion,
              ok: false,
              error: { code: 'meeting_not_found', message: '找不到目标会议。' }
            };
          }
          default:
            return {
              contractVersion,
              ok: false,
              error: { code: 'not_implemented', message: name }
            };
        }
      }
    }
  };

  return {
    bridge,
    calls,
    setProject(project: PanelProject, panel: PanelSnapshot, historyItems: MeetingHistoryListItem[]) {
      currentProject = project;
      currentPanel = panel;
      currentHistoryItems = historyItems;
    }
  };
}

describe('Refra closed-meeting complete decision package UI', () => {
  it('opens complete package independently of paginated/filtered history, hides raw IDs/enums, renders safe SQL markdown, and restores prior history context on close', async () => {
    const env = createTestBridge();
    const controller = createPluginPanelController(env.bridge);

    await controller.load();
    assert.equal(controller.getState().viewMode, 'history');
    assert.equal(controller.getState().selectedHistoryMeetingId, CLOSED_MEETING_A.meetingId);
    // History list only loaded 1 paginated statement
    assert.equal(controller.getState().historyStatements.length, 1);
    assert.equal(controller.getState().historyStatementsNextCursor, 1);

    // Set specific history tab / round / filter before opening decision package
    controller.selectRoundStep('proposals');
    controller.toggleSeatFilter('seat-dup-1');
    controller.setStanceFilter('diverged');

    // History top bar exposes "完整决策包" button for closed meeting
    const historyHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(historyHtml.includes('data-action="open-decision-package"'), true);
    assert.equal(historyHtml.includes('完整决策包'), true);

    // Open decision package via real contract refra.decision-package.read
    await controller.openDecisionPackage();
    const readPkgCalls = env.calls.filter((c) => c.name === pluginRequests.readDecisionPackage);
    assert.equal(readPkgCalls.length, 1);
    assert.deepEqual(readPkgCalls[0]?.input, { meetingId: CLOSED_MEETING_A.meetingId });

    const st = controller.getState();
    assert.equal(st.decisionPackageOpen, true);
    assert.equal(st.decisionPackageStatus, 'ready');
    assert.equal(st.decisionPackageViewMode, 'read');
    assert.equal(st.decisionPackageTocOpen, false);

    const readHtml = renderPluginPanelView(st).bodyHtml;
    // Complete package renders ALL rounds, ALL proposals, ALL reviews, followups, and host summary
    assert.equal(readHtml.includes('第 1 轮 · 候选第 1 版'), true);
    assert.equal(readHtml.includes('第 2 轮 · 候选第 2 版'), true);
    assert.equal(readHtml.includes('评估单机扫描在高峰期锁争用与索引开销。'), true);
    assert.equal(readHtml.includes('补充部分复合索引与批次上限 500 条后再次评审。'), true);
    assert.equal(readHtml.includes('修订建议（成员意见，非实施承诺）'), true);
    assert.equal(readHtml.includes('建部分复合索引期间是否会锁表影响正常下单？'), true);
    assert.equal(readHtml.includes('CREATE INDEX CONCURRENTLY'), true);
    assert.equal(readHtml.includes('未产生回答：已取消（会议已停止）'), true);
    assert.equal(readHtml.includes('原主持总结'), true);
    assert.equal(readHtml.includes('主持整理，非成员表态'), true);
    assert.equal(readHtml.includes('三席一致收敛到分批扫描加复合索引方案'), true);

    // Duplicate seat names disambiguated with #1/#2
    assert.equal(readHtml.includes('架构评审 #1'), true);
    assert.equal(readHtml.includes('架构评审 #2'), true);

    // Safe Markdown renders SQL code block with language bar and neutralizes <script>
    assert.equal(readHtml.includes('<div class="md-code-block"><div class="md-code-lang">sql</div><pre><code>'), true);
    assert.equal(readHtml.includes('idx_orders_status_expire_at'), true);
    assert.equal(readHtml.includes('<script>'), false);
    assert.equal(readHtml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'), true);

    // Default reading view hides raw IDs and raw English status enums
    for (const forbiddenRaw of [
      'mtg-closed-pkg-a',
      'seat-dup-1',
      'seat-dup-2',
      'seat-risk',
      'stmt-p-1',
      'stmt-d1-risk',
      'stmt-d2-1',
      'stmt-fup-ans-1',
      'rnd-pkg-1',
      'rnd-pkg-2',
      'cand-pkg-1',
      'cand-pkg-2',
      'req-fup-1',
      'req-fup-2',
      'meeting_stopped',
      'configurationRevision'
    ]) {
      assert.equal(
        readHtml.includes(forbiddenRaw),
        false,
        `Default reading view must not expose raw technical token: ${forbiddenRaw}`
      );
    }

    // Source jump chips use readable Chinese labels and internal sequential anchors
    assert.equal(readHtml.includes('data-action="locate-decision-package-entry"'), true);
    assert.equal(readHtml.includes('反方席位 · 第 1 轮表态'), true);
    assert.equal(readHtml.includes('反方席位 · 追问 #1 回答'), true);

    // TOC starts closed, opens on toggle with all 7 chapters
    assert.equal(readHtml.includes('class="pkg-toc-drawer"'), false);
    controller.toggleDecisionPackageToc();
    const tocHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(tocHtml.includes('class="pkg-toc-drawer"'), true);
    assert.equal(tocHtml.includes('data-target="sec-host"'), true);

    // Switching raw-md / raw-json / read does NOT re-call readDecisionPackage
    controller.setDecisionPackageViewMode('raw-md');
    const rawMdHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(rawMdHtml.includes('id="pkg-raw-textarea"'), true);
    assert.equal(rawMdHtml.includes('# Refra 已闭会议完整决策包'), true);
    assert.equal(rawMdHtml.includes('mtg-closed-pkg-a'), true);

    controller.setDecisionPackageViewMode('raw-json');
    const rawJsonHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(rawJsonHtml.includes('id="pkg-raw-textarea"'), true);
    assert.equal(rawJsonHtml.includes('&quot;meetingId&quot;: &quot;mtg-closed-pkg-a&quot;'), true);

    controller.setDecisionPackageViewMode('read');
    assert.equal(
      env.calls.filter((c) => c.name === pluginRequests.readDecisionPackage).length,
      1
    );

    // Closing decision package restores exact prior history tab, round, filter, and paginated statements
    controller.closeDecisionPackage();
    const afterClose = controller.getState();
    assert.equal(afterClose.decisionPackageOpen, false);
    assert.equal(afterClose.viewMode, 'history');
    assert.equal(afterClose.historySelectedRoundKey, 'proposals');
    assert.equal(afterClose.historySeatFilterId, 'seat-dup-1');
    assert.equal(afterClose.historyStanceFilter, 'diverged');
    assert.equal(afterClose.historyStatements.length, 1);
    assert.equal(afterClose.historyStatementsNextCursor, 1);
  });

  it('removes auto-clipboard completely, exposes honest raw view entry, and provides single select-all manual copy guidance', async () => {
    const env = createTestBridge();
    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.openDecisionPackage();

    // 1. Reading view has clear raw entry (top bar 原文 / JSON + footer 查看原文), zero auto-copy buttons/menus/error bars
    const readHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(readHtml.includes('原文 / JSON'), true);
    assert.equal(readHtml.includes('查看原文'), true);
    assert.equal(readHtml.includes('复制 Markdown'), false);
    assert.equal(readHtml.includes('复制 JSON'), false);
    assert.equal(readHtml.includes('重试复制'), false);
    assert.equal(readHtml.includes('pkg-copy-'), false);
    assert.equal(readHtml.includes('已复制'), false);

    // 2. Switching to raw-md reuses the single package result (no re-fetch), shows full unaltered Markdown,
    // and renders strictly ONE primary action button: 全选原文
    controller.setDecisionPackageViewMode('raw-md');
    const rawMdHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(rawMdHtml.includes('id="pkg-raw-textarea"'), true);
    assert.equal(rawMdHtml.includes('全选原文'), true);
    assert.equal((rawMdHtml.match(/data-action="select-decision-package-raw"/g) ?? []).length, 1);
    assert.equal(rawMdHtml.includes('已全选，请按 ⌘C / Ctrl+C 复制'), false);
    assert.equal(rawMdHtml.includes('已复制'), false);
    assert.equal(rawMdHtml.includes('mtg-closed-pkg-a'), true);

    // 3. Marking raw selected shows keyboard copy hint without ever saying 已复制,
    // and selectDecisionPackageRawElement focuses & selects exact full range [0, value.length] without mutating text
    let mdFocused = false;
    let mdStart = -1;
    let mdEnd = -1;
    let mdSelectCalled = false;
    const mdControl = {
      value: RESULT_A.markdown,
      focus() { mdFocused = true; },
      setSelectionRange(start: number, end: number) { mdStart = start; mdEnd = end; },
      select() { mdSelectCalled = true; }
    };
    const mdSel = selectDecisionPackageRawElement(mdControl);
    assert.deepEqual(mdSel, { selected: true, selectionStart: 0, selectionEnd: RESULT_A.markdown.length });
    assert.equal(mdFocused, true);
    assert.equal(mdStart, 0);
    assert.equal(mdEnd, RESULT_A.markdown.length);
    assert.equal(mdSelectCalled, true);
    assert.equal(mdControl.value, RESULT_A.markdown);

    controller.setDecisionPackageRawSelected(true);
    assert.equal(controller.getState().decisionPackageRawSelected, true);
    const selectedMdHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(selectedMdHtml.includes('已全选，请按 ⌘C / Ctrl+C 复制'), true);
    assert.equal(selectedMdHtml.includes('已复制'), false);

    // 4. Switching to raw-json clears selected hint, keeps exact JSON payload, and still does NOT re-fetch
    controller.setDecisionPackageViewMode('raw-json');
    assert.equal(controller.getState().decisionPackageRawSelected, false);
    const rawJsonHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(rawJsonHtml.includes('&quot;meetingId&quot;: &quot;mtg-closed-pkg-a&quot;'), true);
    assert.equal((rawJsonHtml.match(/data-action="select-decision-package-raw"/g) ?? []).length, 1);
    assert.equal(rawJsonHtml.includes('已全选，请按 ⌘C / Ctrl+C 复制'), false);

    // Selecting all in JSON view selects full JSON range and sets hint cleanly; closing resets state
    const expectedJson = JSON.stringify(PACKAGE_A, null, 2);
    let jsonStart = -1;
    let jsonEnd = -1;
    const jsonSel = selectDecisionPackageRawElement({
      value: expectedJson,
      focus() {},
      setSelectionRange(start: number, end: number) { jsonStart = start; jsonEnd = end; },
      select() {}
    });
    assert.deepEqual(jsonSel, { selected: true, selectionStart: 0, selectionEnd: expectedJson.length });
    assert.equal(jsonStart, 0);
    assert.equal(jsonEnd, expectedJson.length);

    controller.setDecisionPackageRawSelected(true);
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes('已全选，请按 ⌘C / Ctrl+C 复制'),
      true
    );
    controller.closeDecisionPackage();
    assert.equal(controller.getState().decisionPackageRawSelected, false);
    assert.equal(
      env.calls.filter((c) => c.name === pluginRequests.readDecisionPackage).length,
      1,
      'Format toggles and select-all must reuse the fetched package without re-reading'
    );
  });

  it('hides decision package entry and blocks opening for unclosed meetings (including stopped with closedAt === null)', async () => {
    const stoppedUnclosed: MeetingHistory = {
      ...CLOSED_MEETING_A,
      meetingId: 'mtg-stopped-unclosed',
      phase: 'stopped',
      closedAt: null
    };
    const env = createTestBridge({
      panel: {
        project: PROJECT_A,
        revision: 2,
        state: 'meeting',
        binding: 'bound',
        meetingId: stoppedUnclosed.meetingId,
        inputVersion: 2,
        topic: stoppedUnclosed.topic,
        phase: 'stopped',
        dispatchedCount: 2,
        answeredCount: 1,
        budget: null,
        seatProgress: stoppedUnclosed.seatProgress,
        configurationRevision: 1,
        configuration: CONFIG_FULL
      },
      historyItems: [
        {
          meetingId: stoppedUnclosed.meetingId,
          closedAt: Date.UTC(2026, 11, 1, 9, 0, 0),
          topic: stoppedUnclosed.topic,
          seatCount: 3,
          outcome: null
        }
      ],
      readMeeting: () => ({ contractVersion, ok: true, value: stoppedUnclosed })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    // Active stopped meeting view has no decision package button
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes('data-action="open-decision-package"'),
      false
    );

    // Even if readMeeting returns closedAt === null inside history mode, entry is hidden and openDecisionPackage is blocked
    await controller.toggleHistory();
    await controller.selectHistoryMeeting(stoppedUnclosed.meetingId);
    const histHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(histHtml.includes('data-action="open-decision-package"'), false);

    await controller.openDecisionPackage();
    assert.equal(controller.getState().decisionPackageOpen, false);
    assert.equal(
      env.calls.filter((c) => c.name === pluginRequests.readDecisionPackage).length,
      0
    );
  });

  it('fails closed on read errors without partial content, supports retry, and distinguishes empty closed meetings', async () => {
    let shouldFail = true;
    const env = createTestBridge({
      readDecisionPackage: (meetingId) => {
        if (meetingId === CLOSED_MEETING_A.meetingId) {
          if (shouldFail) {
            return {
              contractVersion,
              ok: false,
              error: {
                code: 'statement_not_found',
                message: '会议归档引用发言缺失，已中止生成完整决策包。'
              }
            };
          }
          return { contractVersion, ok: true, value: RESULT_A };
        }
        return { contractVersion, ok: true, value: RESULT_ZERO };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.openDecisionPackage();

    assert.equal(controller.getState().decisionPackageStatus, 'error');
    assert.equal(controller.getState().decisionPackageResult, null);

    const errHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(errHtml.includes('读取失败，无法生成完整决策包'), true);
    assert.equal(errHtml.includes('会议归档引用发言缺失，已中止生成完整决策包。'), true);
    assert.equal(errHtml.includes('读取失败不代表本场没有该记录'), true);
    assert.equal(errHtml.includes('data-action="reload-decision-package"'), true);
    assert.equal(errHtml.includes('class="pkg-doc"'), false);
    assert.equal(errHtml.includes('全选原文'), false);
    assert.equal(errHtml.includes('复制 Markdown'), false);

    // Retry succeeds cleanly
    shouldFail = false;
    await controller.reloadDecisionPackage();
    assert.equal(controller.getState().decisionPackageStatus, 'ready');
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('class="pkg-doc"'), true);

    // Zero-dispatch closed meeting renders normal valid package with clear empty facts (not error)
    await controller.selectHistoryMeeting(CLOSED_MEETING_ZERO.meetingId);
    assert.equal(controller.getState().decisionPackageOpen, false);
    assert.equal(controller.getState().decisionPackageResult, null);

    await controller.openDecisionPackage();
    const zeroHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(controller.getState().decisionPackageStatus, 'ready');
    assert.equal(zeroHtml.includes('本场会议在零派发状态下关闭'), true);
    assert.equal(zeroHtml.includes('本场会议未进入交叉讨论，无候选方案记录。'), true);
    assert.equal(zeroHtml.includes('本场会议无首轮提案记录。'), true);
    assert.equal(zeroHtml.includes('本场正式闭会时未提交原主持总结。'), true);
    assert.equal(zeroHtml.includes('读取失败'), false);
  });

  it('discards stale late readDecisionPackage responses after switching meetings or switching project', async () => {
    const pendingA = createDeferred<unknown>();
    const pendingB = createDeferred<unknown>();

    const env = createTestBridge({
      readDecisionPackage: (meetingId) => {
        if (meetingId === CLOSED_MEETING_A.meetingId) return pendingA.promise;
        return pendingB.promise;
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();

    // Start reading A (in-flight)
    const openA = controller.openDecisionPackage();
    assert.equal(controller.getState().decisionPackageStatus, 'loading');
    assert.equal(controller.getState().decisionPackageMeetingId, CLOSED_MEETING_A.meetingId);

    // Switch to meeting B before A resolves
    await controller.selectHistoryMeeting(CLOSED_MEETING_ZERO.meetingId);
    assert.equal(controller.getState().decisionPackageOpen, false);
    assert.equal(controller.getState().decisionPackageStatus, 'idle');

    // A resolves late -> MUST be discarded
    pendingA.resolve({ contractVersion, ok: true, value: RESULT_A });
    await openA;
    assert.equal(controller.getState().decisionPackageOpen, false);
    assert.equal(controller.getState().decisionPackageResult, null);
    assert.equal(controller.getState().selectedHistoryMeetingId, CLOSED_MEETING_ZERO.meetingId);

    // Start reading B, then switch project before B resolves -> MUST be cleared & discarded
    const openB = controller.openDecisionPackage();
    assert.equal(controller.getState().decisionPackageStatus, 'loading');
    env.setProject(
      PROJECT_B,
      { project: PROJECT_B, revision: 1, state: 'empty', binding: 'bound' },
      []
    );
    await controller.reload();
    pendingB.resolve({ contractVersion, ok: true, value: RESULT_ZERO });
    await openB;

    assert.equal(controller.getState().configProject?.projectId, PROJECT_B.projectId);
    assert.equal(controller.getState().decisionPackageOpen, false);
    assert.equal(controller.getState().decisionPackageResult, null);
    assert.equal(controller.getState().decisionPackageStatus, 'idle');
  });

  it('supports variable-length backtick fences in renderSafeMarkdown and preserves required icons and flat styling without border-left colored bars', () => {
    const nestedFence = renderSafeMarkdown(
      '````markdown\n外层示例：\n```sql\nSELECT 1;\n```\n````'
    );
    assert.equal(nestedFence.includes('<div class="md-code-lang">markdown</div>'), true);
    assert.equal(nestedFence.includes('```sql'), true);
    assert.equal(nestedFence.includes('SELECT 1;'), true);

    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    for (const iconId of ['i-package', 'i-copy', 'i-list', 'i-code']) {
      assert.equal(html.includes(`id="${iconId}"`), true, `Missing SVG symbol ${iconId}`);
    }

    const css = readFileSync(new URL('../src/plugin-styles.css', import.meta.url), 'utf8');
    assert.equal(/\.pkg-suggestion-note\s*\{[^}]*border-left\s*:/i.test(css), false);
    assert.equal(/\.pkg-unanswered-fact\s*\{[^}]*border-left\s*:/i.test(css), false);
    assert.equal(/#sec-host\s*\{[^}]*border-left\s*:/i.test(css), false);
    assert.equal(/transition\s*:\s*all\b/i.test(css), false);
    assert.equal(/https?:\/\//i.test(css), false);
  });

  it('preserves formal consensus and multi-round prior conclusions when meeting is stopped and closed (OMP 3-round shape)', async () => {
    const seats = CONFIG_FULL.seats;
    const makeRound = (roundNumber: number, outcome: 'disagreement' | 'consensus') => {
      const roundId = `rnd-stop-${roundNumber}`;
      const candidateId = `cand-stop-${roundNumber}`;
      const voteIds = seats.map((s) => `stmt-stop-r${roundNumber}-${s.seatId}`);
      const round = {
        roundId,
        roundNumber,
        additionalCallLimit: 3,
        concurrencyLimit: 1,
        reservedCount: 3,
        candidate: {
          candidateId,
          revision: roundNumber,
          inputVersion: 1,
          text: `候选方案第 ${roundNumber} 版原文`,
          sourceStatementIds: ['stmt-stop-p1']
        }
      };
      const conclusion = {
        roundId,
        candidateId,
        candidateRevision: roundNumber,
        inputVersion: 1,
        outcome,
        statementIds: voteIds
      };
      return {
        round,
        scopeConfirmation: `第 ${roundNumber} 轮评审范围`,
        materialStatementIds: ['stmt-stop-p1'],
        // Real server projects meeting.phase='stopped' onto every round after stop+close
        phase: 'stopped' as const,
        conclusion,
        seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'answered' as const })),
        budget: { callLimit: 15, concurrencyLimit: 1, reservedCount: 3 + roundNumber * 3 }
      };
    };

    const r1 = makeRound(1, 'disagreement');
    const r2 = makeRound(2, 'disagreement');
    const r3 = makeRound(3, 'consensus');

    const stoppedConsensusMeeting: MeetingHistory = {
      meetingId: 'mtg-stopped-consensus-3r',
      inputVersion: 1,
      topic: '停止后保留三轮结论验证',
      phase: 'stopped',
      dispatchedCount: 12,
      answeredCount: 12,
      budget: r3.budget,
      seatProgress: r3.seatProgress,
      configurationRevision: 1,
      configuration: { ...CONFIG_FULL, topic: '停止后保留三轮结论验证' },
      discussion: r3.round,
      conclusion: r3.conclusion,
      closedAt: Date.UTC(2026, 11, 2, 8, 0, 0),
      hostSummary: '第 3 轮形成全员共识后，为取消排队追问执行了停止并正式闭会。'
    };

    const statements: DecisionPackage['statements'] = [
      {
        statementId: 'stmt-stop-p1',
        seatId: seats[0]!.seatId,
        inputVersion: 1,
        kind: 'proposal',
        text: '首轮提案正文'
      },
      ...[r1, r2, r3].flatMap((dr, rIdx) =>
        seats.map((seat, sIdx) => ({
          statementId: `stmt-stop-r${rIdx + 1}-${seat.seatId}`,
          seatId: seat.seatId,
          inputVersion: 1,
          kind: 'discussion' as const,
          roundId: dr.round.roundId,
          candidateId: dr.round.candidate.candidateId,
          candidateRevision: dr.round.candidate.revision,
          stance: (rIdx < 2 && sIdx === 2 ? (rIdx === 0 ? 'object' : 'abstain') : 'endorse') as
            | 'endorse'
            | 'object'
            | 'abstain',
          text: `第 ${rIdx + 1} 轮表态`
        }))
      )
    ];

    const stoppedConsensusPkg: DecisionPackage = {
      readAt: Date.UTC(2026, 11, 2, 8, 5, 0),
      meeting: { ...stoppedConsensusMeeting, closedAt: stoppedConsensusMeeting.closedAt! },
      rounds: [r1, r2, r3],
      statements,
      followups: []
    };

    const env = createTestBridge({
      historyItems: [
        {
          meetingId: stoppedConsensusMeeting.meetingId,
          closedAt: stoppedConsensusMeeting.closedAt!,
          topic: stoppedConsensusMeeting.topic,
          seatCount: 3,
          outcome: 'consensus'
        }
      ],
      readMeeting: () => ({ contractVersion, ok: true, value: stoppedConsensusMeeting }),
      readDecisionPackage: () => ({
        contractVersion,
        ok: true,
        value: { package: stoppedConsensusPkg, markdown: '# markdown\n' }
      })
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.openDecisionPackage();
    controller.toggleDecisionPackageToc(true);

    const panelView = renderPluginPanelView(controller.getState());
    // Top panel header & footer reflect BOTH stopped lifecycle and formal consensus
    assert.equal(panelView.phasePillText, '已停止 · 共识');
    assert.equal(panelView.phasePillClass, 'status-pill is-ok');
    assert.equal(panelView.footerMetaText, '完整决策包（已停止 · 已达成共识）');

    const html = panelView.bodyHtml;
    // Doc header pill, TOC, and conclusion summary are mutually consistent
    assert.equal(html.includes('已停止 · 共识'), true);
    assert.equal(html.includes('<span class="pkg-toc-count">共识</span>'), true);
    assert.equal(
      html.includes('已针对第 3 轮候选方案第 3 版形成全体一致共识（3/3）。后续会议已停止并正式归档，原有正式结论保持不变。'),
      true
    );
    assert.equal(html.includes('未形成正式结论'), false);

    // Earlier rounds preserve their formal disagreement conclusions even though dr.phase === 'stopped'
    const priorDisagreementMatches = html.match(/当轮结论：存在分歧/g) ?? [];
    assert.equal(priorDisagreementMatches.length, 2);
    assert.equal(html.includes('当轮结果：已停止'), false);

    // Final candidate (R3) displays BOTH "终版候选" and its server outcome "达成共识"
    assert.equal(
      html.includes('<span class="pkg-entry-badges"><span class="candidate-rev-tag">终版候选</span><span class="stance-pill is-ok">达成共识</span></span>'),
      true
    );
    // Cross-review round dividers align with per-round conclusions
    assert.equal(html.includes('3 席表态 · 存在分歧'), true);
    assert.equal(html.includes('3 席表态 · 达成共识'), true);

    // No raw English status enums or technical IDs leak into default reading view
    for (const token of [
      'mtg-stopped-consensus-3r',
      'rnd-stop-1',
      'cand-stop-3',
      'stmt-stop-p1',
      'disagreement',
      'consensus',
      'stopped'
    ]) {
      assert.equal(html.includes(token), false, `Raw token leaked in reading view: ${token}`);
    }
  });

  it('distinguishes stopped+disagreement, stopped+no-conclusion, and stopped after earlier disagreement accurately', () => {
    const seats = CONFIG_FULL.seats.slice(0, 2);

    // Case A: stopped + disagreement
    const refDis = { roundId: 'r-dis-1', candidateId: 'c-dis-1', candidateRevision: 1 };
    const roundDis = {
      roundId: refDis.roundId,
      roundNumber: 1,
      additionalCallLimit: 2,
      concurrencyLimit: 1,
      reservedCount: 2,
      candidate: { candidateId: refDis.candidateId, revision: 1, inputVersion: 1, text: '存在分歧的候选', sourceStatementIds: [] }
    };
    const conclusionDis = { ...refDis, inputVersion: 1, outcome: 'disagreement' as const, statementIds: ['s-dis-1', 's-dis-2'] };
    const pkgDis: DecisionPackage = {
      readAt: 100,
      meeting: {
        meetingId: 'mtg-stop-dis',
        closedAt: 90,
        inputVersion: 1,
        topic: '停止并保留分歧结论',
        phase: 'stopped',
        dispatchedCount: 2,
        answeredCount: 2,
        budget: null,
        seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'answered' as const })),
        configurationRevision: 1,
        configuration: { topic: '停止并保留分歧结论', constraints: '', seats },
        discussion: roundDis,
        conclusion: conclusionDis
      },
      rounds: [
        {
          round: roundDis,
          scopeConfirmation: '',
          materialStatementIds: [],
          phase: 'stopped',
          conclusion: conclusionDis,
          seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'answered' as const })),
          budget: null
        }
      ],
      statements: [
        { statementId: 's-dis-1', seatId: seats[0]!.seatId, inputVersion: 1, kind: 'discussion', ...refDis, stance: 'endorse', text: '认可' },
        { statementId: 's-dis-2', seatId: seats[1]!.seatId, inputVersion: 1, kind: 'discussion', ...refDis, stance: 'object', text: '反对' }
      ],
      followups: []
    };

    const htmlDis = renderDecisionPackageView({
      status: 'ready',
      result: { package: pkgDis, markdown: '' },
      jsonText: '',
      error: null,
      viewMode: 'read',
      tocOpen: true,
      availableAgents: CATALOG
    });
    assert.equal(htmlDis.includes('已停止 · 存在分歧'), true);
    assert.equal(htmlDis.includes('<span class="pkg-toc-count">分歧</span>'), true);
    assert.equal(
      htmlDis.includes('围绕第 1 轮候选方案第 1 版已形成存在分歧的正式结论。后续会议已停止并正式归档，原有正式结论保持不变。'),
      true
    );
    assert.equal(htmlDis.includes('未形成正式结论'), false);
    assert.equal(
      htmlDis.includes('<span class="pkg-entry-badges"><span class="candidate-rev-tag">终版候选</span><span class="stance-pill is-warn">存在分歧</span></span>'),
      true
    );

    // Case B: stopped + no conclusion (zero-vote candidate, matching OMP fixture)
    const roundNoVote = {
      roundId: 'r-novote-1',
      roundNumber: 1,
      additionalCallLimit: 1,
      concurrencyLimit: 1,
      reservedCount: 0,
      candidate: { candidateId: 'c-novote-1', revision: 1, inputVersion: 1, text: '无人表态但必须保留的候选', sourceStatementIds: [] }
    };
    const pkgNoConclusion: DecisionPackage = {
      readAt: 200,
      meeting: {
        meetingId: 'mtg-stop-none',
        closedAt: 190,
        inputVersion: 1,
        topic: '零表态停止归档',
        phase: 'stopped',
        dispatchedCount: 2,
        answeredCount: 2,
        budget: null,
        seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'waiting' as const })),
        configurationRevision: 1,
        configuration: { topic: '零表态停止归档', constraints: '', seats },
        discussion: roundNoVote
      },
      rounds: [
        {
          round: roundNoVote,
          scopeConfirmation: '只批准候选评审',
          materialStatementIds: [],
          phase: 'stopped',
          seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'waiting' as const })),
          budget: null
        }
      ],
      statements: [],
      followups: []
    };

    const htmlNoConc = renderDecisionPackageView({
      status: 'ready',
      result: { package: pkgNoConclusion, markdown: '' },
      jsonText: '',
      error: null,
      viewMode: 'read',
      tocOpen: true,
      availableAgents: CATALOG
    });
    assert.equal(htmlNoConc.includes('已结束 · 已停止'), true);
    assert.equal(htmlNoConc.includes('<span class="pkg-toc-count">无结论</span>'), true);
    assert.equal(htmlNoConc.includes('本场会议已停止并正式归档，未形成正式结论。'), true);
    assert.equal(
      htmlNoConc.includes('<span class="pkg-entry-badges"><span class="candidate-rev-tag">终版候选</span><span class="stance-pill is-muted">已停止 · 无结论</span></span>'),
      true
    );

    // Case C: R1 had formal disagreement, R2 opened with 0 votes then stopped+closed (meeting.conclusion === undefined)
    const roundR2NoVote = {
      roundId: 'r-novote-2',
      roundNumber: 2,
      additionalCallLimit: 2,
      concurrencyLimit: 1,
      reservedCount: 0,
      candidate: { candidateId: 'c-novote-2', revision: 2, inputVersion: 1, text: '第 2 版未表态候选', sourceStatementIds: [] }
    };
    const pkgMixed: DecisionPackage = {
      readAt: 300,
      meeting: {
        ...pkgNoConclusion.meeting,
        meetingId: 'mtg-stop-mixed',
        discussion: roundR2NoVote
      },
      rounds: [
        pkgDis.rounds[0]!,
        {
          round: roundR2NoVote,
          scopeConfirmation: '第二轮尚未投票即停止',
          materialStatementIds: [],
          phase: 'stopped',
          seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'waiting' as const })),
          budget: null
        }
      ],
      statements: pkgDis.statements,
      followups: []
    };

    const htmlMixed = renderDecisionPackageView({
      status: 'ready',
      result: { package: pkgMixed, markdown: '' },
      jsonText: '',
      error: null,
      viewMode: 'read',
      tocOpen: true,
      availableAgents: CATALOG
    });
    assert.equal(htmlMixed.includes('已结束 · 已停止'), true);
    assert.equal(htmlMixed.includes('<span class="pkg-toc-count">无结论</span>'), true);
    assert.equal(htmlMixed.includes('本场会议已停止并正式归档，未形成正式结论。'), true);
    assert.equal(htmlMixed.includes('当轮结论：存在分歧'), true);
    assert.equal(
      htmlMixed.includes('<span class="pkg-entry-badges"><span class="candidate-rev-tag">终版候选</span><span class="stance-pill is-muted">已停止 · 无结论</span></span>'),
      true
    );
  });

  it('R2: parses legal Markdown fences (c#, info string with title, omitted lang, nested shorter fence) safely in both statement reader and decision package', () => {
    const sampleMd = [
      '前导说明',
      '',
      '```c#',
      'var count = 1; // <script>alert("code")</script>',
      '```',
      '',
      '### 后续小节',
      '紧跟在 c# 代码块后的解释段落。',
      '',
      '```typescript title=sample.ts',
      'export const answer: number = 42;',
      '```',
      '',
      '附加标题围栏后的正文说明。',
      '',
      '```',
      'plain omitted language block',
      '```',
      '',
      '````markdown title=nested.md',
      '内层示例：',
      '```c#',
      'Console.WriteLine("inner");',
      '```',
      '````',
      '',
      '嵌套围栏结束后的段落。',
      '',
      '```<img src=x onerror=alert(1)>',
      '<script>window.pwned = true;</script>',
      '```',
      '',
      '恶意标签段落 <script>alert("body")</script>'
    ].join('\n');

    const html = renderSafeMarkdown(sampleMd);

    // c# fence opens and closes cleanly, never swallowing following heading or paragraph
    assert.equal(
      html.includes(
        '<div class="md-code-block"><div class="md-code-lang">c#</div><pre><code>var count = 1; // &lt;script&gt;alert(&quot;code&quot;)&lt;/script&gt;</code></pre></div>'
      ),
      true
    );
    assert.equal(html.includes('<h3>后续小节</h3>'), true);
    assert.equal(html.includes('<p>紧跟在 c# 代码块后的解释段落。</p>'), true);

    // typescript title=sample.ts extracts language token and closes cleanly
    assert.equal(
      html.includes(
        '<div class="md-code-block"><div class="md-code-lang">typescript</div><pre><code>export const answer: number = 42;</code></pre></div>'
      ),
      true
    );
    assert.equal(html.includes('<p>附加标题围栏后的正文说明。</p>'), true);

    // omitted language renders without md-code-lang bar
    assert.equal(
      html.includes('<div class="md-code-block"><pre><code>plain omitted language block</code></pre></div>'),
      true
    );

    // 4-backtick outer fence preserves inner 3-backtick fence literally and closes cleanly
    assert.equal(html.includes('<div class="md-code-lang">markdown</div>'), true);
    assert.equal(html.includes('```c#\nConsole.WriteLine(&quot;inner&quot;);\n```'), true);
    assert.equal(html.includes('<p>嵌套围栏结束后的段落。</p>'), true);

    // malicious HTML in info string, code body, and prose is fully escaped
    assert.equal(html.includes('<script>'), false);
    assert.equal(html.includes('<img'), false);
    assert.equal(html.includes('&lt;img'), true);
    assert.equal(html.includes('&lt;script&gt;alert(&quot;body&quot;)&lt;/script&gt;'), true);

    // Verify shared behavior in ordinary statement reader view
    const readerHtml = renderStatementReaderView({
      statementId: 'stmt-r2',
      seatId: 'seat-dup-1',
      agentId: 'claude',
      agentLabel: 'Claude',
      authorName: '架构评审',
      role: '后端架构',
      kind: 'proposal',
      roundLabel: '首轮独立提案',
      preview: '',
      loadedText: sampleMd,
      nextOffset: null,
      loadingFullText: false,
      textLoadError: null,
      canAskFollowup: false,
      targetedForFollowup: false,
      followupDisabledNote: null,
      pagerIndex: 0,
      pagerTotal: 1,
      prevStatementId: null,
      nextStatementId: null
    });
    assert.equal(readerHtml.includes('<div class="md-code-lang">c#</div>'), true);
    assert.equal(readerHtml.includes('<p>紧跟在 c# 代码块后的解释段落。</p>'), true);
    assert.equal(readerHtml.includes('<p>附加标题围栏后的正文说明。</p>'), true);
    assert.equal(readerHtml.includes('<script>'), false);

    // Verify shared behavior in decision package view
    const pkgWithFences: DecisionPackage = {
      ...PACKAGE_A,
      statements: [
        {
          statementId: 'stmt-p-r2',
          seatId: 'seat-dup-1',
          inputVersion: 1,
          kind: 'proposal',
          text: sampleMd
        }
      ],
      rounds: [],
      followups: []
    };
    const pkgHtml = renderDecisionPackageView({
      status: 'ready',
      result: { package: pkgWithFences, markdown: sampleMd },
      jsonText: '{}',
      error: null,
      viewMode: 'read',
      tocOpen: false,
      availableAgents: CATALOG
    });
    assert.equal(pkgHtml.includes('<div class="md-code-lang">c#</div>'), true);
    assert.equal(pkgHtml.includes('<h3>后续小节</h3>'), true);
    assert.equal(pkgHtml.includes('<p>附加标题围栏后的正文说明。</p>'), true);
    assert.equal(pkgHtml.includes('<script>'), false);
  });

  it('R3: explicit reload refreshes open package and invalidates closed cache without re-reading on mode toggles or panelChanged', async () => {
    let pkgReads = 0;
    let snapshot = 1;
    const buildPkgResult = (snap: number): DecisionPackageResult => {
      const reminder = snap === 1 ? 'pending' : snap === 2 ? 'sent' : 'failed';
      const readAt = snap * 1000;
      const pkg: DecisionPackage = {
        ...PACKAGE_A,
        readAt,
        followups: PACKAGE_A.followups.map((f, idx) =>
          idx === 1 ? { ...f, reminder } : f
        )
      };
      return {
        package: pkg,
        markdown: `# Refra 决策包 snapshot=${snap} readAt=${readAt} reminder=${reminder}\n`
      };
    };

    const env = createTestBridge({
      readDecisionPackage: (meetingId) => {
        pkgReads += 1;
        if (meetingId === CLOSED_MEETING_A.meetingId) {
          return { contractVersion, ok: true, value: buildPkgResult(snapshot) };
        }
        return { contractVersion, ok: true, value: RESULT_ZERO };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.openDecisionPackage();
    assert.equal(pkgReads, 1);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 1000);
    assert.equal(controller.getState().decisionPackageResult?.package.followups[1]?.reminder, 'pending');

    // Switch to raw-md and raw-json: MUST reuse cache (no extra read)
    controller.setDecisionPackageViewMode('raw-md');
    assert.equal(controller.getState().decisionPackageResult?.markdown.includes('reminder=pending'), true);
    controller.setDecisionPackageViewMode('raw-json');
    assert.equal(controller.getState().decisionPackageJsonText.includes('"reminder": "pending"'), true);
    assert.equal(pkgReads, 1);

    // Backend reminder changes pending -> sent; background panelChanged MUST NOT auto-refresh package
    snapshot = 2;
    await controller.handlePanelChanged({ projectId: PROJECT_A.projectId });
    assert.equal(pkgReads, 1);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 1000);

    // Explicit global reload while package is OPEN re-reads and updates readAt + Markdown + JSON together
    await controller.reload();
    assert.equal(pkgReads, 2);
    assert.equal(controller.getState().decisionPackageOpen, true);
    assert.equal(controller.getState().decisionPackageViewMode, 'raw-json');
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 2000);
    assert.equal(controller.getState().decisionPackageResult?.package.followups[1]?.reminder, 'sent');
    assert.equal(controller.getState().decisionPackageResult?.markdown.includes('readAt=2000 reminder=sent'), true);
    assert.equal(controller.getState().decisionPackageJsonText.includes('"readAt": 2000'), true);
    assert.equal(controller.getState().decisionPackageJsonText.includes('"reminder": "sent"'), true);

    // Mode toggle after refresh does NOT trigger extra reads
    controller.setDecisionPackageViewMode('raw-md');
    controller.setDecisionPackageViewMode('read');
    assert.equal(pkgReads, 2);

    // Closing and reopening WITHOUT explicit refresh respects valid cache
    snapshot = 3;
    controller.closeDecisionPackage();
    await controller.openDecisionPackage();
    assert.equal(pkgReads, 2);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 2000);

    // Closing, then explicit global reload invalidates unopened cache WITHOUT eager read; reopen fetches snapshot 3
    controller.closeDecisionPackage();
    await controller.reload();
    assert.equal(pkgReads, 2, 'Unopened package cache invalidation should not eagerly read while closed');
    await controller.openDecisionPackage();
    assert.equal(pkgReads, 3);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 3000);
    assert.equal(controller.getState().decisionPackageResult?.markdown.includes('readAt=3000 reminder=failed'), true);
    assert.equal(controller.getState().decisionPackageJsonText.includes('"reminder": "failed"'), true);

    // Explicit reloadSelectedHistory while closed invalidates cache; while open re-reads immediately
    snapshot = 4;
    controller.closeDecisionPackage();
    await controller.reloadSelectedHistory();
    assert.equal(pkgReads, 3);
    await controller.openDecisionPackage();
    assert.equal(pkgReads, 4);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 4000);

    snapshot = 5;
    await controller.reloadSelectedHistory();
    assert.equal(pkgReads, 5);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 5000);

    // Explicit reloadHistoryList while closed also invalidates unopened cache
    snapshot = 6;
    controller.closeDecisionPackage();
    await controller.reloadHistoryList();
    assert.equal(pkgReads, 5);
    await controller.openDecisionPackage();
    assert.equal(pkgReads, 6);
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 6000);

    // Verify real UI reload triggers exist and are wired in index.html & plugin-main.ts
    const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const pluginMain = readFileSync(new URL('../src/plugin-main.ts', import.meta.url), 'utf8');
    assert.equal(indexHtml.includes('data-action="reload"'), true);
    assert.equal(pluginMain.includes("case 'reload':"), true);
    assert.equal(pluginMain.includes('controller.reload()'), true);
    assert.equal(pluginMain.includes("case 'reload-selected-history':"), true);
    assert.equal(pluginMain.includes('controller.reloadSelectedHistory()'), true);
  });

  it('R3: explicit reload refreshes open package while an active meeting runs, fails closed without stale fallback, and ignores out-of-order/switched responses', async () => {
    let callIdx = 0;
    const req2Started = createDeferred<void>();
    const req2 = createDeferred<unknown>();
    const req3 = createDeferred<unknown>();
    const req4 = createDeferred<unknown>();

    const makeSnap = (readAt: number): DecisionPackageResult => ({
      package: { ...PACKAGE_A, readAt },
      markdown: `# Snapshot ${readAt}\n`
    });

    const activePanel: PanelSnapshot = {
      project: PROJECT_A,
      revision: 3,
      state: 'meeting',
      binding: 'bound',
      meetingId: 'mtg-active-other',
      inputVersion: 1,
      topic: '进行中的无关会议',
      phase: 'proposals_running',
      dispatchedCount: 1,
      answeredCount: 0,
      budget: null,
      seatProgress: CONFIG_FULL.seats.map((s) => ({ seatId: s.seatId, status: 'dispatched' as const })),
      configurationRevision: 1,
      configuration: CONFIG_FULL
    };

    const env = createTestBridge({
      panel: activePanel,
      readDecisionPackage: (meetingId) => {
        callIdx += 1;
        if (callIdx === 1) return { contractVersion, ok: true, value: makeSnap(100) };
        if (callIdx === 2) {
          req2Started.resolve();
          return req2.promise;
        }
        if (callIdx === 3) return req3.promise;
        if (callIdx === 4) return req4.promise;
        if (meetingId === CLOSED_MEETING_ZERO.meetingId) {
          return { contractVersion, ok: true, value: RESULT_ZERO };
        }
        return {
          contractVersion,
          ok: false,
          error: { code: 'storage_unavailable', message: '刷新读取失败' }
        };
      }
    });

    const controller = createPluginPanelController(env.bridge);
    await controller.load();
    await controller.toggleHistory();
    await controller.selectHistoryMeeting(CLOSED_MEETING_A.meetingId);
    await controller.openDecisionPackage();
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 100);

    // Overlapping explicit refreshes while an active meeting is running:
    // wait until slowRefresh has sent readDecisionPackage #2, then start fastRefresh (#3) which resolves first
    const slowRefresh = controller.reload();
    await req2Started.promise;
    const fastRefresh = controller.reload();
    req3.resolve({ contractVersion, ok: true, value: makeSnap(300) });
    await fastRefresh;
    assert.equal(controller.getState().decisionPackageStatus, 'ready');
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 300);

    req2.resolve({ contractVersion, ok: true, value: makeSnap(200) });
    await slowRefresh;
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 300);

    // Switch meeting while refresh is in-flight -> late response MUST NOT cross-contaminate
    const inFlightRefresh = controller.reloadDecisionPackage();
    assert.equal(controller.getState().decisionPackageStatus, 'loading');
    await controller.selectHistoryMeeting(CLOSED_MEETING_ZERO.meetingId);
    req4.resolve({ contractVersion, ok: true, value: makeSnap(400) });
    await inFlightRefresh;
    assert.equal(controller.getState().selectedHistoryMeetingId, CLOSED_MEETING_ZERO.meetingId);
    assert.equal(controller.getState().decisionPackageOpen, false);
    assert.equal(controller.getState().decisionPackageResult, null);

    // Explicit refresh failure on an already-open package MUST NOT keep stale package masquerading as new result
    await controller.selectHistoryMeeting(CLOSED_MEETING_A.meetingId);
    // Re-open with a valid snapshot first, then fail on explicit reload
    callIdx = 0; // next call (1) returns readAt=100
    await controller.openDecisionPackage();
    assert.equal(controller.getState().decisionPackageStatus, 'ready');
    assert.equal(controller.getState().decisionPackageResult?.package.readAt, 100);

    callIdx = 10; // next call fails with storage_unavailable
    await controller.reload();
    assert.equal(controller.getState().decisionPackageStatus, 'error');
    assert.equal(controller.getState().decisionPackageResult, null);
    assert.equal(controller.getState().decisionPackageJsonText, '');
    assert.equal(controller.getState().decisionPackageError?.code, 'storage_unavailable');
  });

  it('R4: generates unique, collision-free, deterministic seat display names across seats, proposals, reviews, followups, and source chips', () => {
    // 1. Exact reported collision case: "评审", "评审", "评审 #1"
    const seatsCollision = [
      { seatId: 'raw-id-alpha', displayName: '评审', agent: 'claude', role: '架构' },
      { seatId: 'raw-id-beta', displayName: '评审', agent: 'codex', role: '工程' },
      { seatId: 'raw-id-gamma', displayName: '评审 #1', agent: 'omp', role: '风险' }
    ];
    const roundRef = { roundId: 'rnd-r4', candidateId: 'cand-r4', candidateRevision: 1 };
    const roundObj = {
      roundId: roundRef.roundId,
      roundNumber: 1,
      additionalCallLimit: 3,
      concurrencyLimit: 1,
      reservedCount: 3,
      candidate: {
        candidateId: roundRef.candidateId,
        revision: 1,
        inputVersion: 1,
        text: '候选方案',
        sourceStatementIds: ['s-p0', 's-p1', 's-p2']
      }
    };
    const pkgCollision: DecisionPackage = {
      readAt: 500,
      meeting: {
        meetingId: 'mtg-r4-1',
        closedAt: 400,
        inputVersion: 1,
        topic: '席位重名消歧测试',
        phase: 'consensus',
        dispatchedCount: 6,
        answeredCount: 6,
        budget: null,
        seatProgress: seatsCollision.map((s) => ({ seatId: s.seatId, status: 'answered' as const })),
        configurationRevision: 1,
        configuration: { topic: '席位重名消歧测试', constraints: '', seats: seatsCollision },
        discussion: roundObj,
        conclusion: { ...roundRef, inputVersion: 1, outcome: 'consensus', statementIds: ['s-d0', 's-d1', 's-d2'] }
      },
      rounds: [
        {
          round: roundObj,
          scopeConfirmation: '全席核对',
          materialStatementIds: ['s-p0', 's-p1', 's-p2'],
          phase: 'consensus',
          conclusion: { ...roundRef, inputVersion: 1, outcome: 'consensus', statementIds: ['s-d0', 's-d1', 's-d2'] },
          seatProgress: seatsCollision.map((s) => ({ seatId: s.seatId, status: 'answered' as const })),
          budget: null
        }
      ],
      statements: [
        { statementId: 's-p0', seatId: 'raw-id-alpha', inputVersion: 1, kind: 'proposal', text: '提案 A' },
        { statementId: 's-p1', seatId: 'raw-id-beta', inputVersion: 1, kind: 'proposal', text: '提案 B' },
        { statementId: 's-p2', seatId: 'raw-id-gamma', inputVersion: 1, kind: 'proposal', text: '提案 C' },
        { statementId: 's-d0', seatId: 'raw-id-alpha', inputVersion: 1, kind: 'discussion', ...roundRef, stance: 'endorse', text: '表态 A' },
        { statementId: 's-d1', seatId: 'raw-id-beta', inputVersion: 1, kind: 'discussion', ...roundRef, stance: 'endorse', text: '表态 B' },
        { statementId: 's-d2', seatId: 'raw-id-gamma', inputVersion: 1, kind: 'discussion', ...roundRef, stance: 'endorse', text: '表态 C' }
      ],
      followups: [
        {
          meetingId: 'mtg-r4-1',
          inputVersion: 1,
          referenceStatementId: 's-p0',
          targetSeatId: 'raw-id-gamma',
          requestId: 'req-r4',
          phase: 'cancelled',
          createdAt: 410,
          reminder: 'sent',
          reason: 'meeting_stopped',
          question: '追问第三席'
        }
      ]
    };

    const renderCollision = () =>
      renderDecisionPackageView({
        status: 'ready',
        result: { package: pkgCollision, markdown: '' },
        jsonText: '{}',
        error: null,
        viewMode: 'read',
        tocOpen: false,
        availableAgents: CATALOG
      });

    const html1 = renderCollision();
    const html2 = renderCollision();
    assert.equal(html1, html2, 'Repeated renders must be completely deterministic');

    const seatNames = [...html1.matchAll(/class="pkg-seat-name">([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.equal(seatNames.length, 3);
    assert.equal(new Set(seatNames).size, 3, `Seat names must be unique, got: ${JSON.stringify(seatNames)}`);
    assert.deepEqual(seatNames, ['评审 #2', '评审 #3', '评审 #1']);

    // Same mapping applies consistently to proposals, reviews, followups, and all source chips
    assert.equal(html1.includes('评审 #2 · 首轮提案'), true);
    assert.equal(html1.includes('评审 #3 · 首轮提案'), true);
    assert.equal(html1.includes('评审 #1 · 首轮提案'), true);
    assert.equal(html1.includes('评审 #2 · 第 1 轮表态'), true);
    assert.equal(html1.includes('评审 #3 · 第 1 轮表态'), true);
    assert.equal(html1.includes('评审 #1 · 第 1 轮表态'), true);
    assert.equal(html1.includes('追问 #1 · 向 评审 #1 提问'), true);

    // Never leaks raw seatId
    for (const rawId of ['raw-id-alpha', 'raw-id-beta', 'raw-id-gamma']) {
      assert.equal(html1.includes(rawId), false);
    }

    // 2. Multi-layer existing numbering + empty displayName fallback + same-agent multiple seats
    const complexSeats = [
      { seatId: 's-1', displayName: '评审', agent: 'claude', role: 'A' },
      { seatId: 's-2', displayName: '评审', agent: 'claude', role: 'B' },
      { seatId: 's-3', displayName: '评审 #1', agent: 'codex', role: 'C' },
      { seatId: 's-4', displayName: '评审 #1', agent: 'codex', role: 'D' },
      { seatId: 's-5', displayName: '评审 #1 #1', agent: 'omp', role: 'E' },
      { seatId: 's-6', displayName: '评审 #2', agent: 'omp', role: 'F' },
      { seatId: 's-7', displayName: '   ', agent: 'claude', role: 'G' },
      { seatId: 's-8', displayName: '', agent: 'claude', role: 'H' },
      { seatId: 's-9', displayName: 'Claude #1', agent: 'codex', role: 'I' },
      { seatId: 's-10', displayName: '', agent: 'custom-agent', role: 'J' },
      { seatId: 's-11', displayName: '', agent: 'custom-agent', role: 'K' }
    ];
    const pkgComplex: DecisionPackage = {
      readAt: 600,
      meeting: {
        meetingId: 'mtg-r4-2',
        closedAt: 550,
        inputVersion: 1,
        topic: '多层编号与空名回退测试',
        phase: 'awaiting_dispatch',
        dispatchedCount: 0,
        answeredCount: 0,
        budget: null,
        seatProgress: complexSeats.map((s) => ({ seatId: s.seatId, status: 'waiting' as const })),
        configurationRevision: 1,
        configuration: { topic: '多层编号与空名回退测试', constraints: '', seats: complexSeats }
      },
      rounds: [],
      statements: [],
      followups: []
    };
    const complexHtml = renderDecisionPackageView({
      status: 'ready',
      result: { package: pkgComplex, markdown: '' },
      jsonText: '{}',
      error: null,
      viewMode: 'read',
      tocOpen: false,
      availableAgents: CATALOG
    });
    const complexNames = [...complexHtml.matchAll(/class="pkg-seat-name">([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.equal(complexNames.length, complexSeats.length);
    assert.equal(
      new Set(complexNames).size,
      complexSeats.length,
      `Complex seat names must all be unique, got: ${JSON.stringify(complexNames)}`
    );
    assert.deepEqual(complexNames, [
      '评审 #3',
      '评审 #4',
      '评审 #1 #2',
      '评审 #1 #3',
      '评审 #1 #1',
      '评审 #2',
      'Claude #2',
      'Claude #3',
      'Claude #1',
      'custom-agent #1',
      'custom-agent #2'
    ]);
    for (const s of complexSeats) {
      assert.equal(complexHtml.includes(s.seatId), false);
    }
  });
});
