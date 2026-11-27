import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  panelChanged,
  pluginRequests,
  type AvailableAgent,
  type AvailableAgents,
  type ConfigurationSaved,
  type ConfigurationSnapshot,
  type PanelProject,
  type PanelSnapshot,
  type PluginResult,
  type PreparationConfiguration,
  type SaveConfigurationInput
} from '../src/shared/plugin-contract.ts';
import {
  detectOrcaHostBridge,
  type OrcaFrameHostBridge
} from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';
import {
  ROLE_PRESETS,
  detectRolePreset,
  generateDefaultSeatName,
  generateStableSeatId,
  resolveAgentIconId
} from '../src/plugin-roles.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-refra-01',
  workspaceId: 'ws-main-secret-id',
  workspaceName: 'orca-refra'
};

const DEFAULT_TEST_CATALOG: AvailableAgent[] = [
  { id: 'claude', name: 'Claude Code', default: true },
  { id: 'codex', name: 'Codex', default: false },
  { id: 'omp', name: 'OMP', default: false },
  { id: 'antigravity', name: 'Antigravity', default: false }
];

interface BridgeCallRecord {
  readonly name: string;
  readonly input: unknown;
}

function createFakeWorkerBridge(options?: {
  panelState?: PanelSnapshot;
  initialConfig?: PreparationConfiguration | null;
  initialRevision?: number;
  catalogResult?: PluginResult<AvailableAgents>;
  onRequest?: (name: string, input: unknown) => Promise<unknown> | unknown;
}) {
  const calls: BridgeCallRecord[] = [];
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let revision = options?.initialRevision ?? 0;
  let storedConfig: PreparationConfiguration | null = options?.initialConfig ?? null;
  let panelState: PanelSnapshot = options?.panelState ?? {
    project: TEST_PROJECT,
    revision: 0,
    state: 'unbound',
    reason: 'host_binding_required'
  };
  let catalogResult: PluginResult<AvailableAgents> = options?.catalogResult ?? {
    contractVersion,
    ok: true,
    value: { agents: structuredClone(DEFAULT_TEST_CATALOG) }
  };

  const bridge: OrcaFrameHostBridge = {
    plugin: {
      async request(name: string, input?: unknown): Promise<unknown> {
        calls.push({ name, input });
        if (options?.onRequest) {
          return await options.onRequest(name, input);
        }

        if (name === pluginRequests.listAvailableAgents) {
          return catalogResult;
        }

        if (name === pluginRequests.listStatements) {
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }

        if (name === pluginRequests.listHistory) {
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }

        if (name === pluginRequests.readPanel) {
          const res: PluginResult<PanelSnapshot> = {
            contractVersion,
            ok: true,
            value: panelState
          };
          return res;
        }

        if (name === pluginRequests.readConfiguration) {
          const res: PluginResult<ConfigurationSnapshot> = {
            contractVersion,
            ok: true,
            value: {
              project: TEST_PROJECT,
              revision,
              configuration: storedConfig
            }
          };
          return res;
        }

        if (name === pluginRequests.saveConfiguration) {
          const payload = input as SaveConfigurationInput;
          if (!catalogResult.ok) {
            return {
              contractVersion,
              ok: false,
              error: {
                code: 'agent_catalog_unavailable',
                message: '无法核对可用 Agent 目录，已拒绝保存。'
              }
            };
          }
          if (payload.expectedRevision !== revision) {
            const conflict: PluginResult<ConfigurationSaved> = {
              contractVersion,
              ok: false,
              error: {
                code: 'revision_conflict',
                message: '配置已被其他操作更新，请先重新读取。'
              }
            };
            return conflict;
          }
          if (!payload.configuration.topic.trim()) {
            const invalid: PluginResult<ConfigurationSaved> = {
              contractVersion,
              ok: false,
              error: {
                code: 'invalid_input',
                message: '请填写议题。',
                fields: [{ field: 'topic', code: 'required', message: '请输入会议议题。' }]
              }
            };
            return invalid;
          }
          const availableIds = new Set(catalogResult.value.agents.map((a) => a.id));
          const badSeatFields = payload.configuration.seats
            .map((seat, idx) =>
              availableIds.has(seat.agent)
                ? null
                : {
                    field: `seats.${idx}.agent`,
                    code: 'invalid' as const,
                    message: `Agent「${seat.agent}」当前不可用，请更换。`
                  }
            )
            .filter((item): item is NonNullable<typeof item> => item !== null);
          if (badSeatFields.length > 0) {
            return {
              contractVersion,
              ok: false,
              error: {
                code: 'agent_unavailable',
                message: '存在不可用的 Agent，请更换后再保存。',
                fields: badSeatFields
              }
            };
          }
          revision += 1;
          storedConfig = structuredClone(payload.configuration);
          const saved: PluginResult<ConfigurationSaved> = {
            contractVersion,
            ok: true,
            value: {
              project: payload.project,
              revision
            }
          };
          return saved;
        }

        throw new Error(`Unexpected request: ${name}`);
      },
      on(event: string, handler: (payload: unknown) => void) {
        let bucket = listeners.get(event);
        if (!bucket) {
          bucket = new Set();
          listeners.set(event, bucket);
        }
        bucket.add(handler);
        return {
          dispose() {
            bucket?.delete(handler);
          }
        };
      }
    }
  };

  return {
    bridge,
    calls,
    getStored: () => ({ revision, config: storedConfig }),
    setPanelState: (next: PanelSnapshot) => {
      panelState = next;
    },
    setCatalogResult: (next: PluginResult<AvailableAgents>) => {
      catalogResult = next;
    },
    bumpRevisionExternally: (nextConfig: PreparationConfiguration) => {
      revision += 1;
      storedConfig = structuredClone(nextConfig);
    }
  };
}

describe('formal Orca plugin panel (decluttered UX, dynamic agent catalog, roles, real contract)', () => {
  it('shows clean no-host notice without demo fallback when window.orca is absent', () => {
    assert.equal(detectOrcaHostBridge({}), null);
    assert.equal(detectOrcaHostBridge({ orca: {} }), null);

    const controller = createPluginPanelController(null);
    const view = renderPluginPanelView(controller.getState());

    assert.equal(controller.getState().hostStatus, 'no_host');
    assert.equal(view.phasePillText, '未连接');
    assert.equal(view.bodyHtml.includes('请在 Orca 中打开此插件'), true);
    assert.equal(view.bodyHtml.includes('图片上传'), false);
    assert.equal(view.refreshDisabled, true);
  });

  it('hides raw projectId/workspaceId/revision/contractVersion in default view and shows them only in explicit diagnostics', async () => {
    const fake = createFakeWorkerBridge({
      initialRevision: 2,
      initialConfig: {
        topic: '接口兼容性评审',
        constraints: '',
        seats: [
          { seatId: 'legacy-seat-x', displayName: '架构席位', agent: 'claude', role: '架构设计' }
        ]
      }
    });

    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    const defaultView = renderPluginPanelView(controller.getState());
    assert.equal(defaultView.phasePillText, '未发起');
    assert.equal(defaultView.phasePillClass, 'status-pill');
    assert.equal(defaultView.bodyHtml.includes('等待原主持发起会议'), true);
    assert.equal(defaultView.bodyHtml.includes('保存配置后，在原主持对话中确认开会'), true);
    assert.equal(defaultView.bodyHtml.includes('原主持会自动创建会议'), false);
    assert.equal(defaultView.bodyHtml.includes('orca-refra'), true);

    const visibleText = defaultView.bodyHtml.replace(/<[^>]+>/g, ' ');
    assert.equal(visibleText.includes('legacy-seat-x'), false, 'Internal seatId must not appear in visible text');

    // No raw technical IDs, versions, reason codes, or engineering disclaimer walls in default view
    for (const noise of [
      TEST_PROJECT.projectId,
      TEST_PROJECT.workspaceId,
      'contractVersion',
      '合同 v1',
      'host_binding_required',
      'v2',
      'pnpm refra bind',
      '由插件 Worker 持久化',
      '不会调用模型',
      'data-seat-field="seatId"'
    ]) {
      assert.equal(defaultView.bodyHtml.includes(noise), false, `Unexpected technical noise in default view: ${noise}`);
      assert.equal(defaultView.footerMetaText.includes(noise), false);
    }

    // Explicit diagnostics drawer reveals internal technical fields on demand
    controller.toggleDiagnostics();
    const diagView = renderPluginPanelView(controller.getState());
    assert.equal(diagView.diagnosticsOpen, true);
    assert.equal(diagView.bodyHtml.includes('id="diagnostics-drawer"'), true);
    assert.equal(diagView.bodyHtml.includes(TEST_PROJECT.projectId), true);
    assert.equal(diagView.bodyHtml.includes('v2'), true);

    controller.toggleDiagnostics();
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('id="diagnostics-drawer"'), false);
  });

  it('supports Antigravity and unknown future dynamic agents with local icon fallback and zero static fallback on empty/error', async () => {
    assert.equal(resolveAgentIconId('claude'), 'i-agent-claude');
    assert.equal(resolveAgentIconId('codex'), 'i-agent-codex');
    assert.equal(resolveAgentIconId('omp'), 'i-agent-omp');
    assert.equal(resolveAgentIconId('antigravity'), 'i-agent-antigravity');
    assert.equal(resolveAgentIconId('future-mystery-agent'), 'i-agent-generic');

    // 1. Dynamic catalog with Antigravity + unknown future agent
    const dynamicCatalog: AvailableAgent[] = [
      { id: 'antigravity', name: 'Antigravity', default: true },
      { id: 'future-agent', name: 'Future Agent', default: false }
    ];
    const fake = createFakeWorkerBridge({
      catalogResult: {
        contractVersion,
        ok: true,
        value: { agents: dynamicCatalog }
      }
    });

    const controller = createPluginPanelController(fake.bridge);
    await controller.load();
    controller.toggleAgentPicker(true);

    const pickerHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(pickerHtml.includes('Antigravity'), true);
    assert.equal(pickerHtml.includes('#i-agent-antigravity'), true);
    assert.equal(pickerHtml.includes('默认'), true);
    assert.equal(pickerHtml.includes('Future Agent'), true);
    assert.equal(pickerHtml.includes('#i-agent-generic'), true);
    // Static hardcoded agents that are NOT in catalog must NOT appear
    assert.equal(pickerHtml.includes('Claude Code'), false);
    assert.equal(pickerHtml.includes('Codex'), false);

    // Typing never re-queries catalog
    const catalogCallsBeforeTyping = fake.calls.filter(
      (c) => c.name === pluginRequests.listAvailableAgents
    ).length;
    controller.setTopic('输入时不应触发目录查询');
    assert.equal(
      fake.calls.filter((c) => c.name === pluginRequests.listAvailableAgents).length,
      catalogCallsBeforeTyping
    );

    // 2. Empty catalog is success (agents: []) and never fabricates fallback agents
    fake.setCatalogResult({ contractVersion, ok: true, value: { agents: [] } });
    await controller.reloadCatalog();
    controller.toggleAgentPicker(true);
    const emptyHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(emptyHtml.includes('未提供可用 Agent'), true);
    assert.equal(emptyHtml.includes('data-action="pick-agent"'), false);

    // 3. Catalog failure stays separate from configuration read and offers retry without fabricating agents
    fake.setCatalogResult({
      contractVersion,
      ok: false,
      error: { code: 'agent_catalog_unavailable', message: 'Orca 目录服务暂时不可用' }
    });
    await controller.reloadCatalog();
    assert.equal(controller.getState().hostStatus, 'ready'); // config view still intact!
    assert.equal(controller.getState().catalogStatus, 'error');
    const errPickerHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(errPickerHtml.includes('Orca 目录服务暂时不可用'), true);
    assert.equal(errPickerHtml.includes('data-action="reload-catalog"'), true);
    assert.equal(errPickerHtml.includes('data-action="pick-agent"'), false);
  });

  it('auto-generates unique stable seatIds for duplicate agents, handles presets & custom roles, and supports draft delete/restore', async () => {
    assert.equal(generateStableSeatId('antigravity', []), 'antigravity-1');
    assert.equal(generateStableSeatId('antigravity', ['antigravity-1']), 'antigravity-2');
    assert.equal(generateDefaultSeatName('Antigravity', ['Antigravity']), 'Antigravity 2');
    assert.equal(detectRolePreset('安全审计与合规'), 'custom');
    assert.equal(detectRolePreset(ROLE_PRESETS[1]!.roleText), 'architect');

    const initialConfig: PreparationConfiguration = {
      topic: '旧配置议题',
      constraints: '',
      seats: [
        {
          seatId: 'preserved-legacy-id',
          displayName: '安全专家',
          agent: 'claude',
          role: '安全审计与合规专项检查'
        }
      ]
    };

    const fake = createFakeWorkerBridge({
      initialRevision: 1,
      initialConfig
    });

    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    // Existing custom role is NEVER overwritten by presets and shows "自定义"
    const initialHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(initialHtml.includes('安全专家'), true);
    assert.equal(initialHtml.includes('自定义'), true);
    assert.equal(initialHtml.includes('安全审计与合规专项检查'), true);

    // Add TWO seats using the SAME Agent (Antigravity) while picker stays open for multi-pick
    controller.toggleAgentPicker(true);
    const seat1 = controller.addSeatFromAgent('antigravity');
    assert.equal(controller.getState().agentPickerOpen, true);
    const seat2 = controller.addSeatFromAgent('antigravity');
    assert.equal(controller.getState().agentPickerOpen, true);
    assert.ok(seat1 && seat2);
    const multiPickHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(multiPickHtml.includes('class="agent-count-pill" aria-label="已添加 2 席">2<'), true);
    assert.equal(multiPickHtml.includes('class="seat-row-trigger" data-action="toggle-seat-editor"'), true);
    controller.toggleAgentPicker(false);
    assert.equal(seat1.seatId, 'antigravity-1');
    assert.equal(seat2.seatId, 'antigravity-2');
    assert.equal(seat1.displayName, 'Antigravity');
    assert.equal(seat2.displayName, 'Antigravity 2');
    assert.equal(seat1.role, ROLE_PRESETS[0]!.roleText);

    // Inline rename + preset role + custom role on the newly added seats
    controller.toggleSeatEditor(seat1.seatId);
    controller.setSeatField(1, 'displayName', '  架构主审  ');
    controller.selectSeatRolePreset(1, 'architect');

    controller.toggleSeatEditor(seat2.seatId);
    controller.selectSeatRolePreset(2, 'custom');
    controller.setSeatField(2, 'role', '专门挑战性能瓶颈与内存泄漏');

    // Delete seat2 modifies local draft only (no backend save call yet)
    const saveCallsBeforeDelete = fake.calls.filter(
      (c) => c.name === pluginRequests.saveConfiguration
    ).length;
    controller.removeSeat(2);
    assert.equal(
      fake.calls.filter((c) => c.name === pluginRequests.saveConfiguration).length,
      saveCallsBeforeDelete
    );
    assert.equal(controller.getState().draft.seats.length, 2);

    // Restore reverts deleted & added draft edits back to saved configuration
    controller.discardLocalEdits();
    assert.equal(controller.getState().draft.seats.length, 1);
    assert.equal(controller.getState().draft.seats[0]?.seatId, 'preserved-legacy-id');
    assert.equal(controller.getState().draft.seats[0]?.role, '安全审计与合规专项检查');

    // Add two Antigravity seats again, customize, and save verbatim payload
    const sA = controller.addSeatFromAgent('antigravity')!;
    const sB = controller.addSeatFromAgent('antigravity')!;
    controller.setSeatField(1, 'displayName', '  架构主审  ');
    controller.selectSeatRolePreset(1, 'architect');
    controller.selectSeatRolePreset(2, 'custom');
    controller.setSeatField(2, 'role', '反方挑战者：专门找边界 bug');

    assert.equal(await controller.save(), true);
    const saved = fake.getStored().config!;
    assert.equal(fake.getStored().revision, 2);
    assert.equal(saved.seats[0]?.seatId, 'preserved-legacy-id');
    assert.equal(saved.seats[0]?.role, '安全审计与合规专项检查');
    assert.equal(saved.seats[1]?.seatId, sA.seatId);
    assert.equal(saved.seats[1]?.displayName, '  架构主审  ');
    assert.equal(saved.seats[1]?.role, ROLE_PRESETS[1]!.roleText);
    assert.equal(saved.seats[2]?.seatId, sB.seatId);
    assert.equal(saved.seats[2]?.role, '反方挑战者：专门找边界 bug');

    // Re-read preserves exact seatIds and custom role text
    await controller.reload();
    assert.equal(controller.getState().draft.seats[0]?.seatId, 'preserved-legacy-id');
    assert.equal(controller.getState().draft.seats[1]?.seatId, sA.seatId);
    assert.equal(controller.getState().draft.seats[2]?.role, '反方挑战者：专门找边界 bug');
  });

  it('preserves unavailable legacy agents, auto-expands seat editor on agent_unavailable, and recovers on switch', async () => {
    const fake = createFakeWorkerBridge({
      initialRevision: 1,
      initialConfig: {
        topic: '旧配置兼容测试',
        constraints: '',
        seats: [
          { seatId: 'old-1', displayName: '旧引擎', agent: 'retired-agent', role: '架构设计' },
          { seatId: 'old-2', displayName: '实现', agent: 'codex', role: '工程实现' }
        ]
      }
    });

    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    // Preserved verbatim without silent replacement, badged as unavailable
    assert.equal(controller.getState().draft.seats[0]?.agent, 'retired-agent');
    const htmlBefore = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(htmlBefore.includes('当前不可用'), true);

    // Saving returns agent_unavailable and auto-expands seat 0 editor with inline error
    assert.equal(await controller.save(), false);
    assert.equal(controller.getState().saveError?.code, 'agent_unavailable');
    assert.equal(controller.getState().expandedSeatId, 'old-1');
    const htmlErr = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(htmlErr.includes('retired-agent'), true);
    assert.equal(htmlErr.includes('data-seat-editor="old-1"'), true);

    // Switching seat 0 to available dynamic agent clears error and saves cleanly
    controller.setSeatField(0, 'agent', 'antigravity');
    assert.equal(controller.getState().saveError, null);
    assert.equal(await controller.save(), true);
    assert.equal(fake.getStored().config?.seats[0]?.agent, 'antigravity');
    assert.equal(fake.getStored().config?.seats[0]?.seatId, 'old-1');
  });

  it('keeps expired/unverified warnings explicit and projects real awaiting_dispatch meeting with 0 progress', async () => {
    const fake = createFakeWorkerBridge({
      panelState: {
        project: TEST_PROJECT,
        revision: 1,
        state: 'unbound',
        reason: 'host_binding_expired'
      }
    });
    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    const expiredView = renderPluginPanelView(controller.getState());
    assert.equal(expiredView.phasePillText, '主持已过期');
    assert.equal(expiredView.phasePillClass, 'status-pill is-warn');
    assert.equal(expiredView.bodyHtml.includes('原主持会话已过期'), true);

    const meetingConfig: PreparationConfiguration = {
      topic: '真实已建会议议题',
      constraints: '只读约束',
      seats: [
        { seatId: 'agy-1', displayName: 'Antigravity', agent: 'antigravity', role: '架构设计' },
        { seatId: 'omp-1', displayName: 'OMP', agent: 'omp', role: '运维可靠性' }
      ]
    };
    fake.setPanelState({
      project: TEST_PROJECT,
      revision: 2,
      state: 'meeting',
      binding: 'bound',
      meetingId: 'mtg-real-01',
      inputVersion: 1,
      topic: meetingConfig.topic,
      phase: 'awaiting_dispatch',
      dispatchedCount: 0,
      answeredCount: 0,
      budget: null,
      seatProgress: [
        { seatId: 'agy-1', status: 'waiting' },
        { seatId: 'omp-1', status: 'waiting' }
      ],
      configurationRevision: 1,
      configuration: meetingConfig
    });
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    const meetingView = renderPluginPanelView(controller.getState());
    assert.equal(meetingView.phasePillText, '待派发');
    assert.equal(meetingView.bodyHtml.includes('真实已建会议议题'), true);
    assert.equal(meetingView.bodyHtml.includes('已提交 0/2'), true);
    assert.equal(meetingView.bodyHtml.includes('已派发 0'), true);
    assert.equal(meetingView.bodyHtml.includes('会议已创建，成员尚未派发'), true);
    assert.equal(meetingView.bodyHtml.includes('#i-agent-antigravity'), true);
    assert.equal(meetingView.bodyHtml.includes('未派发'), true);
    assert.equal(meetingView.bodyHtml.includes('mtg-real-01'), false); // raw ID stays in diagnostics
    for (const forbidden of ['本轮准备中', '已回复', '已认可', '全员共识', '提出候选 A']) {
      assert.equal(meetingView.bodyHtml.includes(forbidden), false);
    }
  });

  it('preserves unsaved draft on panelChanged conflict and recovers via reload', async () => {
    const fake = createFakeWorkerBridge({
      initialRevision: 1,
      initialConfig: { topic: '初版', constraints: '', seats: [] }
    });
    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    controller.setTopic('本地未保存草稿');
    fake.bumpRevisionExternally({ topic: '远端新版', constraints: '', seats: [] });
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    assert.equal(controller.getState().draft.topic, '本地未保存草稿');
    assert.equal(controller.getState().configRevision, 1);
    assert.equal(controller.getState().remoteConfigNotice?.revision, 2);

    assert.equal(await controller.save(), false);
    assert.equal(controller.getState().saveError?.code, 'revision_conflict');
    assert.equal(controller.getState().draft.topic, '本地未保存草稿');

    await controller.reload();
    assert.equal(controller.getState().draft.topic, '远端新版');
    assert.equal(controller.getState().configRevision, 2);
  });

  it('ignores stale out-of-order async responses when a newer read finishes first', async () => {
    let panelReadCount = 0;
    let configReadCount = 0;
    let catalogReadCount = 0;
    let resolveStalePanel!: (value: unknown) => void;
    let resolveStaleConfig!: (value: unknown) => void;
    let resolveStaleCatalog!: (value: unknown) => void;
    const stalePanelPromise = new Promise((resolve) => {
      resolveStalePanel = resolve;
    });
    const staleConfigPromise = new Promise((resolve) => {
      resolveStaleConfig = resolve;
    });
    const staleCatalogPromise = new Promise((resolve) => {
      resolveStaleCatalog = resolve;
    });

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        request(name) {
          if (name === pluginRequests.readPanel) {
            panelReadCount += 1;
            if (panelReadCount === 1) return stalePanelPromise;
            return Promise.resolve({
              contractVersion,
              ok: true,
              value: {
                project: TEST_PROJECT,
                revision: 2,
                state: 'empty',
                binding: 'bound'
              }
            });
          }
          if (name === pluginRequests.readConfiguration) {
            configReadCount += 1;
            if (configReadCount === 1) return staleConfigPromise;
            return Promise.resolve({
              contractVersion,
              ok: true,
              value: {
                project: TEST_PROJECT,
                revision: 2,
                configuration: {
                  topic: '最新权威议题',
                  constraints: '最新约束',
                  seats: []
                }
              }
            });
          }
          if (name === pluginRequests.listAvailableAgents) {
            catalogReadCount += 1;
            if (catalogReadCount === 1) return staleCatalogPromise;
            return Promise.resolve({
              contractVersion,
              ok: true,
              value: {
                agents: [{ id: 'antigravity', name: 'Antigravity', default: true }]
              }
            });
          }
          throw new Error(`Unexpected request: ${name}`);
        }
      }
    };

    const controller = createPluginPanelController(bridge);
    const firstLoad = controller.load();
    const secondLoad = controller.reload();
    await secondLoad;

    assert.equal(controller.getState().configRevision, 2);
    assert.equal(controller.getState().panel?.state, 'empty');
    assert.equal(controller.getState().draft.topic, '最新权威议题');
    assert.deepEqual(
      controller.getState().availableAgents.map((a) => a.id),
      ['antigravity']
    );

    // User edits draft after newer read; stale first read resolves late in reverse order
    controller.setTopic('最新草稿不应被旧响应覆盖');
    resolveStalePanel({
      contractVersion,
      ok: true,
      value: {
        project: TEST_PROJECT,
        revision: 0,
        state: 'unbound',
        reason: 'host_binding_required'
      }
    });
    resolveStaleConfig({
      contractVersion,
      ok: true,
      value: {
        project: TEST_PROJECT,
        revision: 0,
        configuration: {
          topic: '迟到的旧议题',
          constraints: '',
          seats: []
        }
      }
    });
    resolveStaleCatalog({
      contractVersion,
      ok: true,
      value: {
        agents: [{ id: 'claude', name: 'Claude Code', default: true }]
      }
    });
    await firstLoad;

    assert.equal(controller.getState().configRevision, 2);
    assert.equal(controller.getState().panel?.state, 'empty');
    assert.equal(controller.getState().draft.topic, '最新草稿不应被旧响应覆盖');
    assert.deepEqual(
      controller.getState().availableAgents.map((a) => a.id),
      ['antigravity']
    );
  });

  it('keeps read failure, unsupported contractVersion, malformed snapshot, and unknown save timeout distinct from empty/success', async () => {
    // 1. Storage/sqlite read failure is never disguised as empty
    const sqliteFail = createFakeWorkerBridge({
      onRequest: async (name) => {
        if (name === pluginRequests.listAvailableAgents) {
          return { contractVersion, ok: true, value: { agents: DEFAULT_TEST_CATALOG } };
        }
        if (name === pluginRequests.readPanel) {
          return {
            contractVersion,
            ok: false,
            error: { code: 'sqlite_unavailable', message: 'SQLite 存储不可用' }
          };
        }
        return {
          contractVersion,
          ok: true,
          value: { project: TEST_PROJECT, revision: 0, configuration: null }
        };
      }
    });
    const c1 = createPluginPanelController(sqliteFail.bridge);
    await c1.load();
    assert.equal(c1.getState().hostStatus, 'error');
    assert.equal(c1.getState().readError?.code, 'sqlite_unavailable');
    const v1 = renderPluginPanelView(c1.getState());
    assert.equal(v1.phasePillText, '读取失败');
    assert.equal(v1.bodyHtml.includes('等待原主持发起会议'), false);

    // 2. Unsupported contractVersion rejected explicitly
    const badVersion = createFakeWorkerBridge({
      onRequest: async () => ({ contractVersion: 99, ok: true, value: {} })
    });
    const c2 = createPluginPanelController(badVersion.bridge);
    await c2.load();
    assert.equal(c2.getState().hostStatus, 'error');
    assert.equal(c2.getState().readError?.code, 'contract_version_unsupported');

    // 3. Malformed meeting snapshot (dispatchedCount != 0) rejected as invalid_response
    const malformed = createFakeWorkerBridge({
      onRequest: async (name) => {
        if (name === pluginRequests.listAvailableAgents) {
          return { contractVersion, ok: true, value: { agents: DEFAULT_TEST_CATALOG } };
        }
        if (name === pluginRequests.readPanel) {
          return {
            contractVersion,
            ok: true,
            value: {
              project: TEST_PROJECT,
              revision: 1,
              state: 'meeting',
              binding: 'bound',
              meetingId: 'm-bad',
              inputVersion: 1,
              topic: '畸形会议',
              phase: 'awaiting_dispatch',
              dispatchedCount: 2,
              configurationRevision: 1,
              configuration: { topic: '畸形会议', constraints: '', seats: [] }
            }
          };
        }
        return {
          contractVersion,
          ok: true,
          value: { project: TEST_PROJECT, revision: 1, configuration: null }
        };
      }
    });
    const c3 = createPluginPanelController(malformed.bridge);
    await c3.load();
    assert.equal(c3.getState().hostStatus, 'error');
    assert.equal(c3.getState().readError?.code, 'invalid_response');

    // 4. Transport timeout on save preserves draft, never shows saved, and never auto-retries
    let saveAttempts = 0;
    const timeoutSave = createFakeWorkerBridge({
      onRequest: async (name) => {
        if (name === pluginRequests.listAvailableAgents) {
          return { contractVersion, ok: true, value: { agents: DEFAULT_TEST_CATALOG } };
        }
        if (name === pluginRequests.readPanel) {
          return {
            contractVersion,
            ok: true,
            value: { project: TEST_PROJECT, revision: 0, state: 'empty', binding: 'bound' }
          };
        }
        if (name === pluginRequests.readConfiguration) {
          return {
            contractVersion,
            ok: true,
            value: { project: TEST_PROJECT, revision: 0, configuration: null }
          };
        }
        if (name === pluginRequests.listHistory) {
          return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
        }
        if (name === pluginRequests.saveConfiguration) {
          saveAttempts += 1;
        }
        throw Object.assign(new Error('bridge timed out'), { code: 'timeout' });
      }
    });
    const c4 = createPluginPanelController(timeoutSave.bridge);
    await c4.load();
    c4.setTopic('超时保留草稿');
    assert.equal(await c4.save(), false);
    assert.equal(saveAttempts, 1);
    assert.equal(c4.getState().saveStatus, 'error');
    assert.equal(c4.getState().saveError?.code, 'transport_error');
    assert.equal(c4.getState().draft.topic, '超时保留草稿');
    assert.equal(renderPluginPanelView(c4.getState()).bodyHtml.includes('id="save-confirmation"'), false);
  });

  it('preserves verbatim topic and multiline constraints with leading/trailing spaces across save and reload', async () => {
    const fake = createFakeWorkerBridge();
    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    const rawTopic = '  图片上传与对象存储边界评审 📷  ';
    const rawConstraints = '  第一行：保留前导空格与换行\n第二行：保留尾部空格  \n';
    controller.setTopic(rawTopic);
    controller.setConstraints(rawConstraints);
    controller.addSeatFromAgent('claude');
    controller.addSeatFromAgent('antigravity');

    assert.equal(await controller.save(), true);
    const saveCall = fake.calls.find((c) => c.name === pluginRequests.saveConfiguration);
    assert.ok(saveCall);
    const sent = saveCall.input as SaveConfigurationInput;
    assert.equal(sent.configuration.topic, rawTopic);
    assert.equal(sent.configuration.constraints, rawConstraints);

    await controller.reload();
    assert.equal(controller.getState().configRevision, 1);
    assert.equal(controller.getState().draft.topic, rawTopic);
    assert.equal(controller.getState().draft.constraints, rawConstraints);
  });

  it('omits persistent save-confirmation banner on save success, tracks real saved/dirty badge, and keeps error/conflict banners', async () => {
    const fake = createFakeWorkerBridge();
    const controller = createPluginPanelController(fake.bridge);
    await controller.load();

    // Unsaved initial state
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('>尚未保存<'), true);

    controller.setTopic('保存反馈回归议题');
    controller.addSeatFromAgent('claude');
    controller.addSeatFromAgent('codex');
    assert.equal(renderPluginPanelView(controller.getState()).bodyHtml.includes('>未保存更改<'), true);

    // Save succeeds: no persistent green save-confirmation callout and no auto-create promise
    assert.equal(await controller.save(), true);
    const savedHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(savedHtml.includes('id="save-confirmation"'), false);
    assert.equal(savedHtml.includes('confirm-box is-saved'), false);
    assert.equal(savedHtml.includes('原主持会自动创建会议'), false);
    assert.equal(savedHtml.includes('准备配置已保存'), false);
    assert.equal(savedHtml.includes('>已保存<'), true);

    // Editing again after save returns header badge to dirty state
    controller.setTopic('保存后再次编辑');
    const dirtyAgainHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(controller.getState().dirty, true);
    assert.equal(dirtyAgainHtml.includes('>未保存更改<'), true);

    // Save error / conflict still displays actionable error banner
    fake.bumpRevisionExternally({ topic: '外部新版', constraints: '', seats: [] });
    assert.equal(await controller.save(), false);
    const conflictHtml = renderPluginPanelView(controller.getState()).bodyHtml;
    assert.equal(conflictHtml.includes('id="save-error-banner"'), true);
    assert.equal(conflictHtml.includes('重新读取'), true);

    // Main entry uses concise toast without scrolling to a save-confirmation box
    const pluginMain = readFileSync(new URL('../src/plugin-main.ts', import.meta.url), 'utf8');
    assert.equal(pluginMain.includes("showToast('已保存')"), true);
    assert.equal(pluginMain.includes('save-confirmation'), false);
  });

  it('keeps formal root index.html and plugin entry isolated from demo assets and external URLs', () => {
    const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const pluginMain = readFileSync(new URL('../src/plugin-main.ts', import.meta.url), 'utf8');
    const pluginPanel = readFileSync(new URL('../src/plugin-panel.ts', import.meta.url), 'utf8');
    const pluginRoles = readFileSync(new URL('../src/plugin-roles.ts', import.meta.url), 'utf8');
    const bridgeCode = readFileSync(new URL('../src/orca-bridge.ts', import.meta.url), 'utf8');
    const pluginCss = readFileSync(new URL('../src/plugin-styles.css', import.meta.url), 'utf8');

    assert.equal(indexHtml.includes('<script type="module" src="/src/plugin-main.ts"></script>'), true);
    assert.equal(bridgeCode.includes(panelChanged), false);
    assert.equal(bridgeCode.includes('panelChanged'), true);
    assert.equal(indexHtml.includes('id="i-refra"'), true);
    assert.equal(indexHtml.includes('href="#i-refra"'), true);
    assert.equal(indexHtml.includes('<h1 class="panel-title">Refra</h1>'), true);
    assert.equal(indexHtml.includes('id="i-agent-antigravity"'), true);
    assert.equal(indexHtml.includes('id="i-agent-generic"'), true);
    assert.equal(indexHtml.includes('id="i-minus"'), true);

    const formalCombined = indexHtml + pluginMain + pluginPanel + pluginRoles + bridgeCode;
    for (const forbidden of [
      'demo-data',
      'demo-main',
      '样稿演示工具',
      '模拟推进',
      '图片上传：客户端直传还是应用服务中转？',
      '提出候选 A'
    ]) {
      assert.equal(formalCombined.includes(forbidden), false);
    }

    const htmlWithoutSvgNs = indexHtml.replaceAll('http://www.w3.org/2000/svg', '');
    assert.equal(/https?:\/\//i.test(htmlWithoutSvgNs), false);
    assert.equal(/https?:\/\//i.test(pluginCss), false);
    assert.match(pluginCss, /\.panel-body:has\(>\s*\.setup-form\)\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
    assert.match(pluginCss, /\.panel-body\s*>\s*\.setup-form\s*\{[^}]*flex:\s*1\s+0\s+auto;/s);
    assert.match(pluginCss, /\.setup-submit-row\s*\{[^}]*position:\s*sticky;[^}]*bottom:\s*0;[^}]*margin:\s*auto\s+-16px\s+0;/s);
  });

  it('accepts a save acknowledgement after its subscribed change notification starts a refresh', async () => {
    const fake = createFakeWorkerBridge();
    const request = fake.bridge.plugin.request.bind(fake.bridge.plugin);
    const listeners: ((payload: unknown) => void)[] = [];
    fake.bridge.plugin.on = (_name, listener) => {
      listeners.push(listener);
      return { dispose() {} };
    };
    let acknowledge!: () => void;
    let notifyStarted!: () => void;
    const acknowledgement = new Promise<void>((resolve) => { acknowledge = resolve; });
    const notificationStarted = new Promise<void>((resolve) => { notifyStarted = resolve; });
    fake.bridge.plugin.request = async (name, input) => {
      const result = await request(name, input);
      if (name === pluginRequests.saveConfiguration) {
        for (const listener of listeners) listener({ projectId: TEST_PROJECT.projectId });
        notifyStarted();
        await acknowledgement;
      }
      return result;
    };
    const controller = createPluginPanelController(fake.bridge);
    await controller.load();
    const subscription = controller.subscribeEvents();
    controller.addSeatFromAgent('claude');
    controller.addSeatFromAgent('codex');
    controller.setTopic('保存回执不能被自己的广播取消');
    const saved = controller.save();
    await notificationStarted;
    acknowledge();
    assert.equal(await saved, true);
    assert.notEqual(controller.getState().saveStatus, 'saving');
    assert.equal(controller.getState().dirty, false);
    assert.equal(controller.getState().configRevision, 1);
    assert.equal(controller.getState().savedConfiguration?.topic, '保存回执不能被自己的广播取消');
    subscription.dispose();
  });

  it('does not apply a late save acknowledgement after switching projects', async () => {
    const fake = createFakeWorkerBridge();
    const request = fake.bridge.plugin.request.bind(fake.bridge.plugin);
    let currentProject = TEST_PROJECT;
    let acknowledge!: () => void;
    const acknowledgement = new Promise<void>((resolve) => { acknowledge = resolve; });
    fake.bridge.plugin.request = async (name, input) => {
      if (name === pluginRequests.saveConfiguration) {
        const submitted = input as SaveConfigurationInput;
        await acknowledgement;
        return { contractVersion, ok: true, value: { project: submitted.project, revision: 1 } };
      }
      if (currentProject !== TEST_PROJECT) {
        if (name === pluginRequests.readPanel) return { contractVersion, ok: true, value: { project: currentProject, revision: 3, state: 'empty', binding: 'bound' } };
        if (name === pluginRequests.readConfiguration) return { contractVersion, ok: true, value: { project: currentProject, revision: 3, configuration: { topic: '新项目配置', constraints: '', seats: [] } } };
      }
      return request(name, input);
    };
    const controller = createPluginPanelController(fake.bridge);
    await controller.load();
    controller.setTopic('旧项目的在途保存');
    controller.addSeatFromAgent('claude');
    controller.addSeatFromAgent('codex');
    const saved = controller.save();
    currentProject = { ...TEST_PROJECT, projectId: 'another-project', workspaceId: 'another-workspace' };
    await controller.reload();
    acknowledge();
    assert.equal(await saved, false);
    assert.equal(controller.getState().configRevision, 3);
    assert.equal(controller.getState().savedConfiguration?.topic, '新项目配置');
    assert.equal(controller.getState().draft.topic, '新项目配置');
    assert.equal(controller.getState().dirty, false);
  });
});
