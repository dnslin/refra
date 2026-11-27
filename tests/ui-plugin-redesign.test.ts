import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type AvailableAgent,
  type MeetingSummary,
  type PanelProject,
  type PanelSnapshot,
  type PreparationSeat,
  type StatementPage,
  type StatementsWindow
} from '../src/shared/plugin-contract.ts';
import type { OrcaFrameHostBridge } from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';
import {
  extractStatementDigest,
  renderSafeMarkdown
} from '../src/plugin-statement-reader.ts';

const PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-redesign',
  workspaceId: 'ws-redesign',
  workspaceName: 'orca-refra'
};

const CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'omp', name: 'OMP', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

function makeSeats(count: number): PreparationSeat[] {
  const agents = ['claude', 'codex', 'omp', 'antigravity'];
  return Array.from({ length: count }, (_, idx) => ({
    seatId: `seat-${idx + 1}`,
    displayName: `席位 ${idx + 1}`,
    agent: agents[idx % agents.length]!,
    role: idx % 2 === 0 ? '架构设计' : '风险评审'
  }));
}

function makeMeetingBridge(
  seatCount: number,
  options?: {
    phase?: MeetingSummary['phase'];
    statements?: StatementsWindow['items'];
    readTextById?: Readonly<Record<string, StatementPage>>;
  }
): OrcaFrameHostBridge {
  const seats = makeSeats(seatCount);
  const phase = options?.phase ?? 'disagreement';
  const defaultStatements: StatementsWindow['items'] = options?.statements ?? [
    ...seats.map((seat) => ({
      statementId: `p-${seat.seatId}`,
      seatId: seat.seatId,
      inputVersion: 2,
      kind: 'proposal' as const,
      preview: `### 核心判断\n**${seat.displayName}** 建议保持轻量通知，避免引入重型队列。`
    })),
    ...seats.map((seat, idx) => ({
      statementId: `d1-${seat.seatId}`,
      seatId: seat.seatId,
      inputVersion: 2,
      kind: 'discussion' as const,
      stance: (idx === 0 ? 'object' : 'endorse') as 'object' | 'endorse',
      roundId: 'rnd-1',
      candidateId: 'cand-1',
      candidateRevision: 1,
      preview: `${seat.displayName} 对第 1 版方案的交叉意见。`
    }))
  ];

  const panel: PanelSnapshot = {
    project: PROJECT,
    revision: 3,
    state: 'meeting',
    binding: 'bound',
    meetingId: 'mtg-redesign',
    inputVersion: 2,
    topic: '侧栏图形与推入式单篇阅读重构验证',
    phase,
    dispatchedCount: seatCount,
    answeredCount: seatCount,
    budget: { callLimit: seatCount * 3, concurrencyLimit: 2, reservedCount: seatCount * 2 },
    seatProgress: seats.map((s) => ({ seatId: s.seatId, status: 'answered' as const })),
    configurationRevision: 2,
    configuration: {
      topic: '侧栏图形与推入式单篇阅读重构验证',
      constraints: '',
      maxDiscussionRounds: 3,
      seats
    },
    discussion: {
      roundId: 'rnd-1',
      roundNumber: 1,
      additionalCallLimit: seatCount,
      concurrencyLimit: 2,
      reservedCount: seatCount,
      candidate: {
        candidateId: 'cand-1',
        revision: 1,
        inputVersion: 2,
        text: '候选方案第 1 版：采用左→右扇入充能总线与单篇 Markdown 阅读层。',
        sourceStatementIds: [`p-${seats[0]!.seatId}`]
      }
    }
  };

  return {
    plugin: {
      request: async (name: string, payload?: unknown) => {
        switch (name) {
          case pluginRequests.readPanel:
            return { contractVersion, ok: true, value: panel };
          case pluginRequests.readConfiguration:
            return {
              contractVersion,
              ok: true,
              value: { project: PROJECT, revision: 2, configuration: panel.configuration }
            };
          case pluginRequests.listAvailableAgents:
            return { contractVersion, ok: true, value: { agents: CATALOG } };
          case pluginRequests.listStatements:
            return {
              contractVersion,
              ok: true,
              value: { items: defaultStatements, nextCursor: null }
            };
          case pluginRequests.readStatement: {
            const query = payload as { statementId: string };
            const custom = options?.readTextById?.[query.statementId];
            if (custom) {
              return { contractVersion, ok: true, value: custom };
            }
            const found = defaultStatements.find((s) => s.statementId === query.statementId);
            return {
              contractVersion,
              ok: true,
              value: {
                ...(found ?? {
                  statementId: query.statementId,
                  seatId: seats[0]!.seatId,
                  inputVersion: 2,
                  kind: 'proposal' as const
                }),
                text: `### ${query.statementId} 完整方案\n\n- 关键结论：**清晰分离总览与阅读**\n- 行内代码：\`revision\`\n\n> 安全转义验证：<script>alert(1)</script>`,
                suggestion: query.statementId.startsWith('d1-seat-1')
                  ? '补充 12 席位极限密度验证。'
                  : undefined,
                nextOffset: null
              } satisfies StatementPage
            };
          }
          case pluginRequests.listFollowups:
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          case pluginRequests.listHistory:
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          case pluginRequests.readMeeting:
            return {
              contractVersion,
              ok: true,
              value: { ...panel, closedAt: null }
            };
          case pluginRequests.followupCapability:
            return { contractVersion, ok: true, value: { enabled: true } };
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
}

describe('Refra sidebar visual redesign (charging bus, tile matrix, stepper, safe markdown reader)', () => {
  it('defaults to Left->Right charging bus, supports switching to tile matrix and replayCharge epoch bump', async () => {
    const controller = createPluginPanelController(makeMeetingBridge(4));
    await controller.load();

    assert.equal(controller.getState().visualMode, 'bus');
    const busHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(busHtml.includes('id="refra-bus-canvas"'), true);
    assert.equal(busHtml.includes('id="refra-hub-core"'), true);
    assert.equal(busHtml.includes('data-charge-epoch="0"'), true);
    assert.equal(busHtml.includes('class="digest-list"'), true);

    controller.replayCharge();
    assert.equal(
      renderPluginPanelView(controller.getState()).bodyHtml.includes('data-charge-epoch="1"'),
      true
    );

    controller.setVisualMode('matrix');
    const matrixHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(matrixHtml.includes('class="matrix-shell"'), true);
    assert.equal(matrixHtml.includes('class="col-ratio-bar"'), true);
    assert.equal(matrixHtml.includes('id="refra-matrix-inspect"'), true);
  });

  it('adapts charging bus density cleanly across 2, 6, and 12 seats without overflow hacks', async () => {
    const c2 = createPluginPanelController(makeMeetingBridge(2));
    await c2.load();
    const html2 = renderPluginPanelView(c2.getState()).bodyHtml;
    assert.equal(html2.includes('class="bus-canvas "'), true);
    assert.equal(html2.includes('2 个席位汇入核心'), true);

    const c6 = createPluginPanelController(makeMeetingBridge(6));
    await c6.load();
    const html6 = renderPluginPanelView(c6.getState()).bodyHtml;
    assert.equal(html6.includes('class="bus-canvas is-dense"'), true);
    assert.equal(html6.includes('6 个席位汇入核心'), true);

    const c12 = createPluginPanelController(makeMeetingBridge(12));
    await c12.load();
    const html12 = renderPluginPanelView(c12.getState()).bodyHtml;
    assert.equal(html12.includes('class="bus-canvas is-ultra"'), true);
    assert.equal(html12.includes('12 个席位汇入核心'), true);
  });

  it('supports seat filter, stance filter, round stepper, and push reader with prev/next paging', async () => {
    const controller = createPluginPanelController(makeMeetingBridge(4));
    await controller.load();

    // Filter to diverged only (only seat-1 objected in R1)
    controller.setStanceFilter('diverged');
    const divergedHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(divergedHtml.includes('id="stmt-d1-seat-1"'), true);
    assert.equal(divergedHtml.includes('id="stmt-d1-seat-2"'), false);
    controller.setStanceFilter('all');

    // Seat filter pins a single seat and clears cleanly
    controller.toggleSeatFilter('seat-2');
    const seat2Html = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(seat2Html.includes('筛选中：席位 2'), true);
    assert.equal(seat2Html.includes('id="stmt-d1-seat-2"'), true);
    assert.equal(seat2Html.includes('id="stmt-d1-seat-1"'), false);
    controller.clearSeatFilter();

    // Open push reader on d1-seat-1 -> renders Markdown, suggestion callout, and neutralizes <script>
    await controller.openStatementReader('d1-seat-1');
    const readerHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(readerHtml.includes('class="statement-reader'), true);
    assert.equal(readerHtml.includes('<h3>d1-seat-1 完整方案</h3>'), true);
    assert.equal(readerHtml.includes('<strong>清晰分离总览与阅读</strong>'), true);
    assert.equal(readerHtml.includes('<code>revision</code>'), true);
    assert.equal(readerHtml.includes('补充 12 席位极限密度验证。'), true);
    assert.equal(readerHtml.includes('<script>'), false);
    assert.equal(readerHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
    assert.equal(readerHtml.includes('1/4'), true);

    // Step to next seat in reader -> 2/4
    await controller.stepStatementReader(1);
    const nextReaderHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(controller.getState().readerStatementId, 'd1-seat-2');
    assert.equal(nextReaderHtml.includes('2/4'), true);

    // Close reader returns to overview with charging bus intact
    controller.closeStatementReader();
    assert.equal(controller.getState().readerStatementId, null);
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('id="refra-bus-canvas"'), true);
  });

  it('extracts clean digest text without raw markdown markers and renders safe markdown without XSS', () => {
    const digest = extractStatementDigest(
      '### 核心判断\n**不要造第二套队列**，保持 `panel.changed` 轻信号。\n- 详细说明第二行内容。'
    );
    assert.equal(digest.headline.includes('###'), false);
    assert.equal(digest.headline.includes('**'), false);
    assert.equal(digest.headline.includes('不要造第二套队列'), true);
    assert.equal(digest.excerpt.includes('详细说明第二行内容'), true);

    const rendered = renderSafeMarkdown(
      '## 标题\n\n- 要点 **加粗** 与 `code **not-bold**`\n\n```ts\nconst x = "<img onerror=alert(1)>";\n```\n\n> 引用 <script>x</script>'
    );
    assert.equal(rendered.includes('<h3>标题</h3>'), true);
    assert.equal(rendered.includes('<strong>加粗</strong>'), true);
    assert.equal(rendered.includes('<code>code **not-bold**</code>'), true);
    assert.equal(rendered.includes('<script>'), false);
    assert.equal(rendered.includes('<img'), false);
  });

  it('keeps plugin-styles.css free of transition: all and external URLs', () => {
    const css = readFileSync(new URL('../src/plugin-styles.css', import.meta.url), 'utf8');
    assert.equal(/transition\s*:\s*all\b/i.test(css), false);
    assert.equal(/https?:\/\//i.test(css), false);
  });
});
