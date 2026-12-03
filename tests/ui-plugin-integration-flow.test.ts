import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type PanelProject,
  type PanelSnapshot,
  type PreparationConfiguration
} from '../src/shared/plugin-contract.ts';
import {
  integrationRequests,
  type IntegrationOperation,
  type IntegrationPlanView,
  type IntegrationRemoval,
  type IntegrationStatus
} from '../src/shared/integration-contract.ts';
import {
  createRefraClient,
  parseIntegrationPlanView,
  parseIntegrationRemoval,
  parseIntegrationStatus,
  type OrcaFrameHostBridge
} from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';
import {
  createInitialIntegrationState,
  createIntegrationCoordinator
} from '../src/plugin-integration.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'local',
  projectId: 'proj-cutover-ui',
  workspaceId: 'ws-cutover',
  workspaceName: 'orca-refra'
};

const SAMPLE_CONFIG: PreparationConfiguration = {
  topic: '全链路应用级接入验收议题',
  constraints: '仅写入用户目录，业务项目只读',
  maxDiscussionRounds: 3,
  seats: [
    { seatId: 'claude-1', displayName: '架构席位', agent: 'claude', role: '架构设计' },
    { seatId: 'codex-1', displayName: '实现席位', agent: 'codex', role: '工程实现' }
  ]
};

function makeSamplePlan(
  operation: IntegrationOperation,
  overrides: Partial<IntegrationPlanView> = {}
): IntegrationPlanView {
  return {
    planId: `plan-${operation}-001`,
    operation,
    expiresAt: 1_700_000_060_000,
    scope: 'user-current-local-instance',
    directories: [
      '/Users/demo/.local/state/orca-refra',
      '/Users/demo/.agents/skills/refra'
    ],
    files: [
      { path: '/Users/demo/.local/state/orca-refra/application.json', action: 'create' },
      { path: '/Users/demo/.local/state/orca-refra/entry.json', action: 'create' },
      { path: '/Users/demo/.agents/skills/refra/SKILL.md', action: 'update' },
      { path: '/Users/demo/.agents/skills/refra/install.json', action: 'create' }
    ],
    conflicts: [],
    resources: {
      node: '/usr/local/bin/node',
      cli: '/Applications/Orca.app/Contents/Resources/bin/orca',
      client: '/opt/orca-refra/host-cli.mjs',
      launcher: '/opt/orca-refra/skill-client.mjs'
    },
    ...overrides
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('D1 bridge validation for bare-payload integration RPCs', () => {
  it('validates IntegrationStatus, strips internal backend fields, and rejects inconsistent state/mode', async () => {
    const validReady = parseIntegrationStatus({
      state: 'ready',
      mode: 'application',
      detail: '应用通道已就绪',
      application: { installationId: 'secret-backend-id', installationRoot: '/hidden' }
    });
    assert.equal(validReady.ok, true);
    if (validReady.ok) {
      assert.deepEqual(validReady.value, {
        state: 'ready',
        mode: 'application',
        detail: '应用通道已就绪'
      });
      assert.equal('application' in validReady.value, false);
    }

    // Inconsistent state/mode combinations must be strictly rejected
    assert.equal(parseIntegrationStatus({ state: 'ready', mode: 'inactive' }).ok, false);
    assert.equal(parseIntegrationStatus({ state: 'approval_required', mode: 'application' }).ok, false);
    assert.equal(parseIntegrationStatus({ state: 'disabled', mode: 'application' }).ok, false);
    assert.equal(parseIntegrationStatus({ state: 'unknown_state', mode: 'inactive' }).ok, false);
    assert.equal(parseIntegrationStatus({ contractVersion: 1, ok: true, value: { state: 'ready', mode: 'application' } }).ok, false);
    assert.equal(parseIntegrationStatus(null).ok, false);
  });

  it('validates IntegrationPlanView and IntegrationRemoval strictly and sends bare payloads without fabricating contractVersion', async () => {
    const calls: { name: string; input: unknown }[] = [];
    let responder: (name: string, input: unknown) => unknown = () => {
      throw new Error('not set');
    };

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string, input?: unknown): Promise<unknown> {
          calls.push({ name, input });
          return responder(name, input);
        }
      }
    };
    const client = createRefraClient(bridge);

    // 1. Valid plan request sends ONLY { operation }
    const samplePlan = makeSamplePlan('install');
    responder = () => samplePlan;
    const planRes = await client.planIntegration('install');
    assert.equal(planRes.ok, true);
    assert.deepEqual(calls.at(-1), {
      name: integrationRequests.plan,
      input: { operation: 'install' }
    });

    // 2. Operation mismatch in returned plan is rejected
    responder = () => makeSamplePlan('remove');
    const mismatchedOp = await client.planIntegration('install');
    assert.equal(mismatchedOp.ok, false);
    if (!mismatchedOp.ok) assert.equal(mismatchedOp.error.code, 'invalid_response');

    // 3. Malformed plan fields rejected (empty directories, invalid file action, missing resources, null byte)
    assert.equal(parseIntegrationPlanView({ ...samplePlan, directories: [] }).ok, false);
    assert.equal(
      parseIntegrationPlanView({ ...samplePlan, files: [{ path: '/tmp/a', action: 'delete' }] }).ok,
      false
    );
    assert.equal(
      parseIntegrationPlanView({
        ...samplePlan,
        resources: { ...samplePlan.resources, launcher: '' }
      }).ok,
      false
    );
    assert.equal(
      parseIntegrationPlanView({ ...samplePlan, directories: ['/tmp/bad\0path'] }).ok,
      false
    );

    // 4. applyIntegration sends ONLY { planId } and wraps thrown Worker error into ClientCallResult
    responder = () => {
      throw new Error('安装计划已过期；请重新生成。');
    };
    const expiredRes = await client.applyIntegration('plan-expired-9');
    assert.deepEqual(calls.at(-1), {
      name: integrationRequests.apply,
      input: { planId: 'plan-expired-9' }
    });
    assert.equal(expiredRes.ok, false);
    if (!expiredRes.ok) {
      assert.equal(expiredRes.error.code, 'transport_error');
      assert.equal(expiredRes.error.message, '安装计划已过期；请重新生成。');
    }

    // 5. removeIntegration sends ONLY { planId } and validates IntegrationRemoval strictly
    const validRemoval: IntegrationRemoval = {
      removed: ['/Users/demo/.agents/skills/refra/install.json'],
      preserved: ['/Users/demo/.local/state/orca-refra/refra.sqlite'],
      issues: [{ path: '/Users/demo/.agents/skills/refra/SKILL.md', message: '已被用户修改，已保留' }],
      state: { state: 'disabled', mode: 'inactive' }
    };
    responder = () => validRemoval;
    const remRes = await client.removeIntegration('plan-remove-001');
    assert.deepEqual(calls.at(-1), {
      name: integrationRequests.remove,
      input: { planId: 'plan-remove-001' }
    });
    assert.equal(remRes.ok, true);
    if (remRes.ok) {
      assert.deepEqual(remRes.value, validRemoval);
    }

    assert.equal(
      parseIntegrationRemoval({ ...validRemoval, state: { state: 'ready', mode: 'inactive' } }).ok,
      false
    );
    assert.equal(
      parseIntegrationRemoval({ ...validRemoval, issues: [{ path: '', message: 'bad' }] }).ok,
      false
    );
  });
});

describe('D1 one-time installation authorization & settings removal flow', () => {
  it('completes first-time onboarding -> preview real plan -> explicit confirm with exact planId -> enters normal ready UI without re-prompting', async () => {
    const calls: { name: string; input: unknown }[] = [];
    let integrationStatus: IntegrationStatus = {
      state: 'approval_required',
      mode: 'inactive'
    };
    const issuedPlan = makeSamplePlan('install', {
      planId: 'plan-worker-uuid-42',
      expiresAt: 1_700_000_060_000
    });

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string, input?: unknown): Promise<unknown> {
          calls.push({ name, input });
          if (name === integrationRequests.read) return integrationStatus;
          if (name === integrationRequests.plan) return issuedPlan;
          if (name === integrationRequests.apply) {
            const payload = input as { planId: string };
            assert.equal(payload.planId, issuedPlan.planId);
            integrationStatus = { state: 'ready', mode: 'application' };
            return { ...integrationStatus, application: { installationId: 'internal-only' } };
          }
          if (integrationStatus.state !== 'ready') {
            return {
              contractVersion,
              ok: false,
              error: {
                code: 'integration_required',
                message: '用户级接入未启用；请先完成一次安装授权。'
              }
            };
          }
          if (name === pluginRequests.readPanel) {
            return {
              contractVersion,
              ok: true,
              value: {
                project: TEST_PROJECT,
                revision: 2,
                state: 'empty',
                binding: 'bound'
              } satisfies PanelSnapshot
            };
          }
          if (name === pluginRequests.readConfiguration) {
            return {
              contractVersion,
              ok: true,
              value: { project: TEST_PROJECT, revision: 2, configuration: SAMPLE_CONFIG }
            };
          }
          if (name === pluginRequests.listAvailableAgents) {
            return {
              contractVersion,
              ok: true,
              value: {
                agents: [
                  { id: 'claude', name: 'Claude Code', default: true },
                  { id: 'codex', name: 'Codex', default: false }
                ]
              }
            };
          }
          if (name === pluginRequests.listHistory) {
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          }
          throw new Error(`Unexpected request: ${name}`);
        }
      }
    };

    const nowMs = 1_700_000_000_000;
    const controller = createPluginPanelController(bridge, undefined, { now: () => nowMs });

    // Step 1: Initial load shows compact "启用 Refra" entry (no fake empty meeting, no copy text, no inputs)
    await controller.load();
    assert.equal(controller.getState().hostStatus, 'integration');
    const step1View = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(step1View.phasePillText, '待启用');
    assert.equal(step1View.bodyHtml.includes('id="integration-onboarding-card"'), true);
    assert.equal(step1View.bodyHtml.includes('启用 Refra'), true);
    assert.equal(step1View.bodyHtml.includes('<input'), false);
    assert.equal(step1View.bodyHtml.includes('<select'), false);
    assert.equal(step1View.bodyHtml.includes('等待原主持发起会议'), false);
    assert.equal(calls.some((c) => c.name === integrationRequests.apply), false);

    // Step 2: Request plan preview -> shows Worker's exact 2 directories, file list, permissions, no auto-apply
    assert.equal(await controller.planInstallIntegration(), true);
    assert.equal(calls.some((c) => c.name === integrationRequests.apply), false);
    const step2View = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(step2View.bodyHtml.includes('id="integration-install-plan"'), true);
    assert.equal(step2View.bodyHtml.includes('/Users/demo/.local/state/orca-refra'), true);
    assert.equal(step2View.bodyHtml.includes('/Users/demo/.agents/skills/refra'), true);
    assert.equal(step2View.bodyHtml.includes('SKILL.md'), true);
    assert.equal(step2View.bodyHtml.includes('新建'), true);
    assert.equal(step2View.bodyHtml.includes('更新'), true);
    assert.equal(step2View.bodyHtml.includes('确认安装并启用'), true);
    assert.equal(step2View.bodyHtml.includes('id="integration-confirm-install-btn" data-action="integration-apply-install" disabled'), false);

    // Step 3: Explicit confirm sends ONLY exact planId and transitions directly to ready configuration view
    assert.equal(await controller.applyInstallIntegration(), true);
    assert.equal(controller.getState().hostStatus, 'ready');
    assert.equal(controller.getState().integration.status?.state, 'ready');
    const step3View = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(step3View.phasePillText, '无会议');
    assert.equal(step3View.bodyHtml.includes('全链路应用级接入验收议题'), true);
    assert.equal(step3View.bodyHtml.includes('id="integration-onboarding-card"'), false);

    // Step 4: Subsequent reload goes straight to ready view without re-enabling
    const installApplyCount = calls.filter((c) => c.name === integrationRequests.apply).length;
    await controller.reload();
    assert.equal(controller.getState().hostStatus, 'ready');
    assert.equal(calls.filter((c) => c.name === integrationRequests.apply).length, installApplyCount);
  });

  it('blocks confirmation when plan has conflicts, rejects locally expired plan without auto-confirm, and handles server-side changed/expired apply errors cleanly', async () => {
    let clock = 1_700_000_000_000;
    let planSeq = 0;
    let applyCalls = 0;
    let nextPlan = makeSamplePlan('install', {
      planId: 'plan-conflict-1',
      expiresAt: clock + 60_000,
      conflicts: ['外来同名文件不属于本组件：/Users/demo/.agents/skills/refra/SKILL.md']
    });
    let applyError: Error | null = null;

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string): Promise<unknown> {
          if (name === integrationRequests.read) {
            return { state: 'approval_required', mode: 'inactive' } satisfies IntegrationStatus;
          }
          if (name === integrationRequests.plan) {
            planSeq += 1;
            return nextPlan;
          }
          if (name === integrationRequests.apply) {
            applyCalls += 1;
            if (applyError) throw applyError;
            return { state: 'ready', mode: 'application' } satisfies IntegrationStatus;
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'integration_required', message: '尚未启用应用级接入。' }
          };
        }
      }
    };

    const controller = createPluginPanelController(bridge, undefined, { now: () => clock });
    await controller.load();

    // 1. Conflicted plan renders conflicts, disables confirm button, and refuses apply
    await controller.planInstallIntegration();
    const conflictView = renderPluginPanelView(controller.getState(), { nowMs: clock });
    assert.equal(conflictView.bodyHtml.includes('外来同名文件不属于本组件'), true);
    assert.equal(conflictView.bodyHtml.includes('检测到 1 项冲突'), true);
    assert.equal(await controller.applyInstallIntegration(), false);
    assert.equal(applyCalls, 0);

    // 2. Clean plan that expires locally BEFORE confirm -> does NOT send apply, does NOT auto-replan/confirm
    nextPlan = makeSamplePlan('install', {
      planId: 'plan-clean-2',
      expiresAt: clock + 30_000,
      conflicts: []
    });
    await controller.planInstallIntegration();
    const planCountBeforeExpire = planSeq;
    clock += 45_000; // advance past expiresAt
    const expiredPreviewView = renderPluginPanelView(controller.getState(), { nowMs: clock });
    assert.equal(expiredPreviewView.bodyHtml.includes('计划已过期'), true);
    assert.equal(await controller.applyInstallIntegration(), false);
    assert.equal(applyCalls, 0);
    assert.equal(planSeq, planCountBeforeExpire, 'Must never auto-replan on expiry');
    assert.equal(controller.getState().integration.pendingPlan, null);
    assert.equal(controller.getState().integration.error !== null, true);

    // 3. Server-side file-changed rejection on apply clears consumed plan and shows persistent actionable alert
    nextPlan = makeSamplePlan('install', {
      planId: 'plan-changed-3',
      expiresAt: clock + 60_000,
      files: [],
      conflicts: []
    });
    applyError = new Error('计划的上下文、文件或资源已变化；必须重新生成计划。');
    await controller.planInstallIntegration();
    const upToDateView = renderPluginPanelView(controller.getState(), { nowMs: clock });
    assert.equal(upToDateView.bodyHtml.includes('目标文件均已存在且与当前版本一致'), true);

    assert.equal(await controller.applyInstallIntegration(), false);
    assert.equal(applyCalls, 1);
    assert.equal(controller.getState().integration.pendingPlan, null);
    const errView = renderPluginPanelView(controller.getState(), { nowMs: clock });
    assert.equal(errView.bodyHtml.includes('id="integration-error-banner"'), true);
    assert.equal(errView.bodyHtml.includes('计划的上下文、文件或资源已变化；必须重新生成计划。'), true);
    assert.equal(errView.bodyHtml.includes('重新预览安装计划'), true);
  });

  it('prevents duplicate clicks and ignores out-of-order plan promises when cancelled and re-planned', async () => {
    const plan1 = createDeferred<IntegrationPlanView>();
    const plan2 = createDeferred<IntegrationPlanView>();
    let planCallCount = 0;

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string): Promise<unknown> {
          if (name === integrationRequests.read) {
            return { state: 'approval_required', mode: 'inactive' } satisfies IntegrationStatus;
          }
          if (name === integrationRequests.plan) {
            planCallCount += 1;
            return planCallCount === 1 ? plan1.promise : plan2.promise;
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'integration_required', message: '尚未启用' }
          };
        }
      }
    };

    const controller = createPluginPanelController(bridge, undefined, { now: () => 1_700_000_000_000 });
    await controller.load();

    // Rapid double click during planning -> only 1 RPC issued
    const p1a = controller.planInstallIntegration();
    const p1b = controller.planInstallIntegration();
    assert.equal(planCallCount, 1);
    assert.equal(await p1b, false);
    assert.equal(controller.getState().integration.busy, 'planning_install');

    // User cancels while plan 1 is in flight, then starts plan 2
    controller.cancelIntegrationPlan();
    assert.equal(controller.getState().integration.busy, 'idle');

    const p2 = controller.planInstallIntegration();
    assert.equal(planCallCount, 2);

    // Plan 2 resolves first -> becomes active plan
    plan2.resolve(makeSamplePlan('install', { planId: 'plan-new-2', expiresAt: 1_700_000_060_000 }));
    assert.equal(await p2, true);
    assert.equal(controller.getState().integration.pendingPlan?.planId, 'plan-new-2');

    // Stale Plan 1 resolves AFTER Plan 2 -> MUST be ignored!
    plan1.resolve(makeSamplePlan('install', { planId: 'plan-stale-1', expiresAt: 1_700_000_060_000 }));
    assert.equal(await p1a, false);
    assert.equal(controller.getState().integration.pendingPlan?.planId, 'plan-new-2');
  });

  it('keeps removal isolated in Settings/Advanced with explicit confirmation, preserves unsaved draft, and renders removed/preserved/issues receipt', async () => {
    let integrationStatus: IntegrationStatus = { state: 'ready', mode: 'application' };
    const removeCalls: unknown[] = [];
    const removePlan = makeSamplePlan('remove', {
      planId: 'plan-remove-77',
      expiresAt: 1_700_000_060_000
    });
    const removalReceipt: IntegrationRemoval = {
      removed: ['/Users/demo/.agents/skills/refra/install.json'],
      preserved: [
        '/Users/demo/.agents/skills/refra/SKILL.md',
        '/Users/demo/.local/state/orca-refra/refra.sqlite'
      ],
      issues: [{ path: '/Users/demo/.agents/skills/refra/SKILL.md', message: '检测到用户自定义修改，已保留' }],
      state: { state: 'disabled', mode: 'inactive' }
    };

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string, input?: unknown): Promise<unknown> {
          if (name === integrationRequests.read) return integrationStatus;
          if (name === integrationRequests.plan) {
            assert.ok(input && typeof input === 'object' && 'operation' in input);
            return input.operation === 'remove'
              ? removePlan : makeSamplePlan('install', { planId: 'plan-reenable', expiresAt: 1_700_000_060_000 });
          }
          if (name === integrationRequests.remove) {
            removeCalls.push(input);
            integrationStatus = removalReceipt.state;
            return removalReceipt;
          }
          if (name === integrationRequests.apply) {
            integrationStatus = { state: 'ready', mode: 'application' };
            return integrationStatus;
          }
          if (integrationStatus.state !== 'ready') {
            return {
              contractVersion,
              ok: false,
              error: { code: 'integration_required', message: '应用级接入已停用。' }
            };
          }
          if (name === pluginRequests.readPanel) {
            return {
              contractVersion,
              ok: true,
              value: {
                project: TEST_PROJECT,
                revision: 3,
                state: 'empty',
                binding: 'bound'
              } satisfies PanelSnapshot
            };
          }
          if (name === pluginRequests.readConfiguration) {
            return {
              contractVersion,
              ok: true,
              value: { project: TEST_PROJECT, revision: 3, configuration: SAMPLE_CONFIG }
            };
          }
          if (name === pluginRequests.listAvailableAgents) {
            return {
              contractVersion,
              ok: true,
              value: { agents: [{ id: 'claude', name: 'Claude Code', default: true }] }
            };
          }
          if (name === pluginRequests.listHistory) {
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          }
          throw new Error(`Unexpected request: ${name}`);
        }
      }
    };

    const nowMs = 1_700_000_000_000;
    const controller = createPluginPanelController(bridge, undefined, { now: () => nowMs });
    await controller.load();
    controller.setTopic('未保存草稿在移除后应保持');

    // Daily view does NOT expose removal button or legacy pnpm refra command
    const dailyView = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(dailyView.bodyHtml.includes('integration-settings-section'), false);
    assert.equal(dailyView.bodyHtml.includes('移除应用级接入'), false);

    // Open Settings & Diagnostics drawer -> advanced section discloses preservation & no uninstall auto-clean
    controller.toggleDiagnostics();
    const settingsView = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(settingsView.bodyHtml.includes('id="integration-settings-section"'), true);
    assert.equal(settingsView.bodyHtml.includes('卸载插件时不会自动清理用户目录'), true);
    assert.equal(settingsView.bodyHtml.includes('保留'), true);
    assert.equal(settingsView.bodyHtml.includes('pnpm refra'), false);

    // Step 1: Preview remove plan
    assert.equal(await controller.planRemoveIntegration(), true);
    assert.equal(removeCalls.length, 0);
    const reviewRemoveView = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(reviewRemoveView.bodyHtml.includes('id="integration-remove-plan"'), true);
    assert.equal(reviewRemoveView.bodyHtml.includes('确认移除应用级接入'), true);
    assert.equal(reviewRemoveView.bodyHtml.includes('/Users/demo/.agents/skills/refra'), true);

    // Step 2: Explicit confirm removes integration, shows receipt (removed/preserved/issues), preserves unsaved draft
    assert.equal(await controller.applyRemoveIntegration(), true);
    assert.deepEqual(removeCalls, [{ planId: 'plan-remove-77' }]);
    assert.equal(controller.getState().hostStatus, 'integration');
    assert.equal(controller.getState().draft.topic, '未保存草稿在移除后应保持');
    const postRemoveView = renderPluginPanelView(controller.getState(), { nowMs });
    assert.equal(postRemoveView.phasePillText, '已停用');
    assert.equal(postRemoveView.bodyHtml.includes('id="integration-removal-receipt"'), true);
    assert.equal(postRemoveView.bodyHtml.includes('install.json'), true);
    assert.equal(postRemoveView.bodyHtml.includes('refra.sqlite'), true);
    assert.equal(postRemoveView.bodyHtml.includes('检测到用户自定义修改，已保留'), true);
    assert.equal(postRemoveView.bodyHtml.includes('重新启用 Refra'), true);
    assert.equal(postRemoveView.bodyHtml.includes('未保存的本地配置草稿已保留'), true);

    // Dismissing receipt keeps disabled onboarding clean
    controller.dismissIntegrationRemoval();
    assert.equal(
      renderPluginPanelView(controller.getState(), { nowMs }).bodyHtml.includes('id="integration-removal-receipt"'),
      false
    );
    assert.equal(await controller.planInstallIntegration(), true);
    assert.equal(await controller.applyInstallIntegration(), true);
    assert.equal(controller.getState().hostStatus, 'ready');
    assert.equal(controller.getState().draft.topic, '未保存草稿在移除后应保持');
    assert.equal(controller.getState().dirty, true);
  });

  it('handles panelChanged integration sync safely: ignores events during in-flight apply and transitions smoothly to ready + catalog when enabled elsewhere', async () => {
    let integrationStatus: IntegrationStatus = { state: 'approval_required', mode: 'inactive' };
    const applyDeferred = createDeferred<IntegrationStatus>();
    let observedStatuses: string[] = [];

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string): Promise<unknown> {
          if (name === integrationRequests.read) return integrationStatus;
          if (name === integrationRequests.plan) {
            return makeSamplePlan('install', { planId: 'plan-sync-1', expiresAt: 1_700_000_060_000 });
          }
          if (name === integrationRequests.apply) {
            return await applyDeferred.promise;
          }
          if (integrationStatus.state !== 'ready') {
            return {
              contractVersion,
              ok: false,
              error: { code: 'integration_required', message: '尚未启用应用级接入。' }
            };
          }
          if (name === pluginRequests.readPanel) {
            return {
              contractVersion,
              ok: true,
              value: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' } satisfies PanelSnapshot
            };
          }
          if (name === pluginRequests.readConfiguration) {
            return {
              contractVersion,
              ok: true,
              value: { project: TEST_PROJECT, revision: 1, configuration: SAMPLE_CONFIG }
            };
          }
          if (name === pluginRequests.listAvailableAgents) {
            return {
              contractVersion,
              ok: true,
              value: { agents: [{ id: 'claude', name: 'Claude Code', default: true }] }
            };
          }
          if (name === pluginRequests.listHistory) {
            return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
          }
          throw new Error(`Unexpected request: ${name}`);
        }
      }
    };

    const controller = createPluginPanelController(
      bridge,
      (st) => {
        observedStatuses.push(st.hostStatus);
      },
      { now: () => 1_700_000_000_000 }
    );
    await controller.load();
    assert.equal(controller.getState().hostStatus, 'integration');
    assert.equal(controller.getState().catalogStatus, 'error');

    // 1. panelChanged while apply is in flight MUST be ignored (no loading flash or race)
    await controller.planInstallIntegration();
    const applyPromise = controller.applyInstallIntegration();
    assert.equal(controller.getState().integration.busy, 'applying');
    observedStatuses = [];
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.deepEqual(observedStatuses, []);

    // Finish apply -> transitions cleanly to ready
    integrationStatus = { state: 'ready', mode: 'application' };
    applyDeferred.resolve(integrationStatus);
    assert.equal(await applyPromise, true);
    assert.equal(controller.getState().hostStatus, 'ready');
    assert.equal(controller.getState().catalogStatus, 'ready');

    // 2. External enable via panelChanged from integration state transitions without loading flash and loads catalog
    integrationStatus = { state: 'approval_required', mode: 'inactive' };
    await controller.reload();
    assert.equal(controller.getState().hostStatus, 'integration');
    assert.equal(controller.getState().catalogStatus, 'error');

    observedStatuses = [];
    integrationStatus = { state: 'ready', mode: 'application' };
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
    assert.equal(observedStatuses.includes('loading'), false);
    assert.equal(controller.getState().hostStatus, 'ready');
    assert.equal(controller.getState().catalogStatus, 'ready');
  });

  it('prevents syncFromBusinessFailure from invalidating or wedging pending planInstall/planRemove (direct coordinator & panelChanged/in-flight read races)', async () => {
    // 1. Direct coordinator repro: planInstall() pending -> syncFromBusinessFailure(integration_required) -> resolve plan
    {
      const planDeferred = createDeferred<IntegrationPlanView>();
      const readIntDeferred = createDeferred<IntegrationStatus>();
      const bridge: OrcaFrameHostBridge = {
        plugin: {
          async request(name: string): Promise<unknown> {
            if (name === integrationRequests.plan) return await planDeferred.promise;
            if (name === integrationRequests.read) return await readIntDeferred.promise;
            throw new Error(`Unexpected request: ${name}`);
          }
        }
      };
      const client = createRefraClient(bridge);
      const state = createInitialIntegrationState();
      const coordinator = createIntegrationCoordinator({
        state,
        getClient: () => client,
        now: () => 1_700_000_000_000,
        notify: () => {},
        onInstalledReady: async () => {},
        onRemoved: () => {}
      });

      const planPromise = coordinator.planInstall();
      assert.equal(state.busy, 'planning_install');

      const syncPromise = coordinator.syncFromBusinessFailure({
        code: 'integration_required',
        message: '用户级接入未启用'
      });
      readIntDeferred.resolve({ state: 'approval_required', mode: 'inactive' });
      assert.equal(await syncPromise, 'integration');
      assert.equal(state.busy, 'planning_install');

      const issued = makeSamplePlan('install', { planId: 'plan-repro-ok', expiresAt: 1_700_000_060_000 });
      planDeferred.resolve(issued);
      assert.equal(await planPromise, true);
      assert.equal(state.busy, 'idle');
      assert.equal(state.pendingPlan?.planId, 'plan-repro-ok');
    }

    // 2. Controller path: Worker plan('install') emits panelChanged AND pre-existing in-flight reload returns integration_required
    {
      const installPlanDeferred = createDeferred<IntegrationPlanView>();
      const stalePanelReadDeferred = createDeferred<unknown>();
      let panelReadCount = 0;
      let applyCalls = 0;
      let integrationStatus: IntegrationStatus = { state: 'approval_required', mode: 'inactive' };
      const emittedPlan = makeSamplePlan('install', {
        planId: 'plan-panel-changed-ok',
        expiresAt: 1_700_000_060_000
      });

      const bridge: OrcaFrameHostBridge = {
        plugin: {
          async request(name: string, input?: unknown): Promise<unknown> {
            if (name === integrationRequests.read) return integrationStatus;
            if (name === integrationRequests.plan) return await installPlanDeferred.promise;
            if (name === integrationRequests.apply) {
              applyCalls += 1;
              assert.deepEqual(input, { planId: emittedPlan.planId });
              integrationStatus = { state: 'ready', mode: 'application' };
              return integrationStatus;
            }
            if (name === pluginRequests.readPanel) {
              panelReadCount += 1;
              if (panelReadCount === 2) return await stalePanelReadDeferred.promise;
              if (integrationStatus.state !== 'ready') {
                return {
                  contractVersion,
                  ok: false,
                  error: { code: 'integration_required', message: '需要授权启用' }
                };
              }
              return {
                contractVersion,
                ok: true,
                value: { project: TEST_PROJECT, revision: 1, state: 'empty', binding: 'bound' } satisfies PanelSnapshot
              };
            }
            if (name === pluginRequests.readConfiguration) {
              if (integrationStatus.state !== 'ready') {
                return {
                  contractVersion,
                  ok: false,
                  error: { code: 'integration_required', message: '需要授权启用' }
                };
              }
              return {
                contractVersion,
                ok: true,
                value: { project: TEST_PROJECT, revision: 1, configuration: SAMPLE_CONFIG }
              };
            }
            if (name === pluginRequests.listAvailableAgents) {
              return {
                contractVersion,
                ok: true,
                value: { agents: [{ id: 'claude', name: 'Claude Code', default: true }] }
              };
            }
            if (name === pluginRequests.listHistory) {
              return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
            }
            throw new Error(`Unexpected request: ${name}`);
          }
        }
      };

      const controller = createPluginPanelController(bridge, undefined, { now: () => 1_700_000_000_000 });
      await controller.load();
      assert.equal(controller.getState().hostStatus, 'integration');

      // Start an in-flight reload BEFORE clicking planInstall, then start planInstall, then fire panelChanged (as Worker integrationChange does)
      const inFlightReload = controller.reload();
      const planPromise = controller.planInstallIntegration();
      assert.equal(controller.getState().integration.busy, 'planning_install');

      // Duplicate click during planning still rejected
      assert.equal(await controller.planInstallIntegration(), false);

      // Worker plan pushes panelChanged while plan is pending
      await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
      assert.equal(controller.getState().integration.busy, 'planning_install');

      // Pre-existing in-flight reload settles with integration_required while plan is still pending
      stalePanelReadDeferred.resolve({
        contractVersion,
        ok: false,
        error: { code: 'integration_required', message: '旧在途读取返回 integration_required' }
      });
      await inFlightReload;
      assert.equal(controller.getState().integration.busy, 'planning_install');

      // Resolve plan -> cleanly transitions to idle with valid pendingPlan and requires explicit confirm (no auto-approve)
      installPlanDeferred.resolve(emittedPlan);
      assert.equal(await planPromise, true);
      assert.equal(controller.getState().integration.busy, 'idle');
      assert.equal(controller.getState().integration.pendingPlan?.planId, emittedPlan.planId);
      assert.equal(applyCalls, 0);

      // Explicit confirm still succeeds with exact planId
      assert.equal(await controller.applyInstallIntegration(), true);
      assert.equal(applyCalls, 1);
      assert.equal(controller.getState().hostStatus, 'ready');
    }

    // 3. planRemove() pending + Worker panelChanged (ready) + external real integration_unavailable (preserves draft & surfaces error without wedging busy)
    {
      const removePlan1Deferred = createDeferred<IntegrationPlanView>();
      const removePlan2Deferred = createDeferred<IntegrationPlanView>();
      let planCalls = 0;
      let integrationStatus: IntegrationStatus = { state: 'ready', mode: 'application' };
      let businessUnavailable: string | null = null;

      const bridge: OrcaFrameHostBridge = {
        plugin: {
          async request(name: string): Promise<unknown> {
            if (name === integrationRequests.read) return integrationStatus;
            if (name === integrationRequests.plan) {
              planCalls += 1;
              return planCalls === 1 ? await removePlan1Deferred.promise : await removePlan2Deferred.promise;
            }
            if (businessUnavailable) {
              return {
                contractVersion,
                ok: false,
                error: { code: 'integration_unavailable', message: businessUnavailable }
              };
            }
            if (name === pluginRequests.readPanel) {
              return {
                contractVersion,
                ok: true,
                value: { project: TEST_PROJECT, revision: 2, state: 'empty', binding: 'bound' } satisfies PanelSnapshot
              };
            }
            if (name === pluginRequests.readConfiguration) {
              return {
                contractVersion,
                ok: true,
                value: { project: TEST_PROJECT, revision: 2, configuration: SAMPLE_CONFIG }
              };
            }
            if (name === pluginRequests.listAvailableAgents) {
              return {
                contractVersion,
                ok: true,
                value: { agents: [{ id: 'claude', name: 'Claude Code', default: true }] }
              };
            }
            if (name === pluginRequests.listHistory) {
              return { contractVersion, ok: true, value: { items: [], nextCursor: null } };
            }
            throw new Error(`Unexpected request: ${name}`);
          }
        }
      };

      const controller = createPluginPanelController(bridge, undefined, { now: () => 1_700_000_000_000 });
      await controller.load();
      controller.setTopic('规划移除期间保留未保存草稿');

      // 3a. planRemove() pending + panelChanged from Worker integrationChange -> does not wedge or discard plan
      const rem1Promise = controller.planRemoveIntegration();
      assert.equal(controller.getState().integration.busy, 'planning_remove');
      await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
      assert.equal(controller.getState().integration.busy, 'planning_remove');
      removePlan1Deferred.resolve(
        makeSamplePlan('remove', { planId: 'plan-rem-sync-1', expiresAt: 1_700_000_060_000 })
      );
      assert.equal(await rem1Promise, true);
      assert.equal(controller.getState().integration.busy, 'idle');
      assert.equal(controller.getState().integration.pendingPlan?.planId, 'plan-rem-sync-1');
      assert.equal(controller.getState().draft.topic, '规划移除期间保留未保存草稿');

      // Cancel works cleanly after race
      controller.cancelIntegrationPlan();
      assert.equal(controller.getState().integration.pendingPlan, null);

      // 3b. External real integration_unavailable during planRemove() surfaces error, preserves draft, and never wedges busy
      const rem2Promise = controller.planRemoveIntegration();
      assert.equal(controller.getState().integration.busy, 'planning_remove');
      businessUnavailable = '外部运行时异常导致应用通道不可用';
      integrationStatus = { state: 'unavailable', mode: 'inactive', detail: businessUnavailable };
      await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });
      assert.equal(controller.getState().hostStatus, 'error');
      assert.equal(controller.getState().readError?.code, 'integration_unavailable');
      assert.equal(controller.getState().draft.topic, '规划移除期间保留未保存草稿');

      // When rem2 settles with failure, busy resets cleanly to idle (never permanently planning_remove)
      removePlan2Deferred.reject(new Error('应用通道不可用，无法生成移除计划'));
      assert.equal(await rem2Promise, false);
      assert.equal(controller.getState().integration.busy, 'idle');
      assert.equal(controller.getState().hostStatus, 'error');
      assert.equal(controller.getState().draft.topic, '规划移除期间保留未保存草稿');
    }

    // 4. External enable (ready) during pending planInstall() resets busy=idle immediately and discards late plan
    {
      const lateInstallDeferred = createDeferred<IntegrationPlanView>();
      const bridge: OrcaFrameHostBridge = {
        plugin: {
          async request(name: string): Promise<unknown> {
            if (name === integrationRequests.plan) return await lateInstallDeferred.promise;
            throw new Error(`Unexpected request: ${name}`);
          }
        }
      };
      const client = createRefraClient(bridge);
      const state = createInitialIntegrationState();
      const coordinator = createIntegrationCoordinator({
        state,
        getClient: () => client,
        now: () => 1_700_000_000_000,
        notify: () => {},
        onInstalledReady: async () => {},
        onRemoved: () => {}
      });

      const pendingInstall = coordinator.planInstall();
      assert.equal(state.busy, 'planning_install');
      coordinator.markBusinessReady();
      assert.equal(state.busy, 'idle');
      assert.equal(state.status?.state, 'ready');

      lateInstallDeferred.resolve(makeSamplePlan('install', { planId: 'plan-late-obsolete' }));
      assert.equal(await pendingInstall, false);
      assert.equal(state.busy, 'idle');
      assert.equal(state.pendingPlan, null);
    }
  });

  it('guarantees zero terminal, Node runtime, legacy bind, navigator.clipboard, or execCommand access across ALL UI modules', () => {
    const uiFiles = [
      '../index.html',
      '../src/orca-bridge.ts',
      '../src/plugin-main.ts',
      '../src/plugin-integration.ts',
      '../src/plugin-panel.ts',
      '../src/plugin-decision-package-view.ts'
    ];
    const allSources = uiFiles
      .map((rel) => readFileSync(new URL(rel, import.meta.url), 'utf8'))
      .join('\n');

    for (const forbidden of [
      'navigator.clipboard',
      'execCommand',
      'pbcopy',
      'pnpm refra',
      'node:fs',
      'node:child_process',
      'ApplicationRuntime',
      'worker-integration'
    ]) {
      assert.equal(allSources.includes(forbidden), false, `Forbidden reference found in UI bundle: ${forbidden}`);
    }
  });

  it('renders approved install confirmation layout dynamically across reinstall, parent dirs, zero-file, long HOME path toggle, applying, and flat CSS rules', async () => {
    const nowMs = 1_700_000_000_000;
    let currentPlan: IntegrationPlanView = makeSamplePlan('install', {
      planId: 'plan-reinstall-2026',
      expiresAt: nowMs + 120_000,
      directories: [
        '/Users/demo/.local/state/orca-refra',
        '/Users/demo/.agents/skills/refra'
      ],
      files: [
        { path: '/Users/demo/.local/state/orca-refra/runtime.json', action: 'update' },
        { path: '/Users/demo/.local/state/orca-refra/.refra-owner.json', action: 'update' },
        { path: '/Users/demo/.agents/skills/refra/SKILL.md', action: 'update' },
        { path: '/Users/demo/.agents/skills/refra/.refra-owner.json', action: 'update' }
      ],
      resources: {
        node: '/usr/local/bin/node',
        cli: '/opt/refra/cli.mjs',
        client: '/opt/refra/client.mjs',
        launcher: '/opt/refra/launcher.mjs'
      },
      conflicts: []
    });
    const applyDeferred = createDeferred<IntegrationStatus>();
    let holdApply = false;

    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(name: string): Promise<unknown> {
          if (name === integrationRequests.read) {
            return { state: 'approval_required', mode: 'inactive' } satisfies IntegrationStatus;
          }
          if (name === integrationRequests.plan) {
            return currentPlan;
          }
          if (name === integrationRequests.apply) {
            if (holdApply) return applyDeferred.promise;
            return { state: 'ready', mode: 'application' } satisfies IntegrationStatus;
          }
          return {
            contractVersion,
            ok: false,
            error: { code: 'integration_required', message: '尚未启用应用级接入。' }
          };
        }
      }
    };

    const controller = createPluginPanelController(bridge, undefined, { now: () => nowMs });
    await controller.load();
    await controller.planInstallIntegration();

    // 1. Reinstall update: all 4 updates grouped into 2 dirs, duplicate .refra-owner.json preserved per dir,
    // single-row 3-action footer with 确认更新并启用
    const stripWbrAndTags = (html: string) => html.replace(/<wbr\s*\/?>/g, '').replace(/<[^>]+>/g, '');
    const reinstallHtml = renderPluginPanelView(controller.getState(), { nowMs }).bodyHtml;
    const reinstallText = stripWbrAndTags(reinstallHtml);
    assert.equal(reinstallHtml.includes('确认安装计划'), true);
    assert.equal(reinstallHtml.includes('确认更新并启用'), true);
    assert.equal(reinstallHtml.includes('2 个目录 · 4 个文件'), true);
    assert.equal((reinstallHtml.match(/class="install-dir-group"/g) ?? []).length, 2);
    assert.equal((reinstallHtml.match(/\.refra-owner\.json/g) ?? []).length >= 2, true);
    assert.equal(reinstallText.includes('~/.local/state/orca-refra'), true);
    assert.equal(reinstallText.includes('~/.agents/skills/refra'), true);
    assert.equal(reinstallHtml.includes('显示完整路径'), true);
    assert.equal(reinstallHtml.includes('完整路径与运行资源'), true);
    assert.equal(reinstallText.includes('/opt/refra/cli.mjs'), true);
    assert.equal(reinstallText.includes('/opt/refra/launcher.mjs'), true);
    // Single-row footer contains Cancel, Repreview, Confirm
    assert.equal(reinstallHtml.includes('data-action="integration-cancel-plan"'), true);
    assert.equal(reinstallHtml.includes('data-action="integration-plan-install"'), true);
    assert.equal(reinstallHtml.includes('data-action="integration-apply-install"'), true);
    // Tail filenames stay wrapped in .path-tail so extensions like .json never split mid-token
    assert.equal(reinstallHtml.includes('<span class="path-tail">.refra-owner.json</span>'), true);

    // 2. Toggle full paths switches ~ shorthand to full paths in directory headers without re-planning
    assert.equal(controller.getState().integration.showFullPaths, false);
    controller.toggleIntegrationFullPaths();
    assert.equal(controller.getState().integration.showFullPaths, true);
    const fullPathHtml = renderPluginPanelView(controller.getState(), { nowMs }).bodyHtml;
    const fullPathText = stripWbrAndTags(fullPathHtml);
    assert.equal(fullPathHtml.includes('简写 ~ 路径'), true);
    assert.equal(fullPathText.includes('~/.local/state/orca-refra'), false);
    assert.equal(fullPathText.includes('/Users/demo/.local/state/orca-refra'), true);

    // 3. Intermediate parent directories collapse cleanly into leaf group while <details> keeps verbatim directories
    currentPlan = makeSamplePlan('install', {
      planId: 'plan-first-install-parent-dirs',
      expiresAt: nowMs + 120_000,
      directories: [
        '/Users/very-long-workspace-user/.agents',
        '/Users/very-long-workspace-user/.agents/skills',
        '/Users/very-long-workspace-user/.agents/skills/refra',
        '/Users/very-long-workspace-user/.local/state/orca-refra'
      ],
      files: [
        { path: '/Users/very-long-workspace-user/.agents/skills/refra/SKILL.md', action: 'create' },
        { path: '/Users/very-long-workspace-user/.local/state/orca-refra/runtime.json', action: 'create' }
      ],
      conflicts: []
    });
    await controller.planInstallIntegration();
    assert.equal(controller.getState().integration.showFullPaths, true, 'Re-preview preserves user full-path view choice');
    controller.toggleIntegrationFullPaths();
    assert.equal(controller.getState().integration.showFullPaths, false);
    const parentCollapsedHtml = renderPluginPanelView(controller.getState(), { nowMs }).bodyHtml;
    const parentCollapsedText = stripWbrAndTags(parentCollapsedHtml);
    assert.equal((parentCollapsedHtml.match(/class="install-dir-group"/g) ?? []).length, 2);
    assert.equal(parentCollapsedHtml.includes('确认安装并启用'), true);
    assert.equal(parentCollapsedText.includes('~/.agents/skills/refra'), true);
    assert.equal(parentCollapsedText.includes('/Users/very-long-workspace-user/.agents/skills'), true);

    // 4. Legal zero-file plan renders honest empty-file state and 确认启用 Refra
    currentPlan = makeSamplePlan('install', {
      planId: 'plan-zero-files',
      expiresAt: nowMs + 120_000,
      directories: ['/Users/demo/.local/state/orca-refra'],
      files: [],
      conflicts: []
    });
    await controller.planInstallIntegration();
    const zeroFileHtml = renderPluginPanelView(controller.getState(), { nowMs }).bodyHtml;
    assert.equal(zeroFileHtml.includes('无文件变更'), true);
    assert.equal(zeroFileHtml.includes('确认启用 Refra'), true);

    // 5. Applying state disables buttons and shows explicit progress label
    holdApply = true;
    const applyingPromise = controller.applyInstallIntegration();
    const applyingHtml = renderPluginPanelView(controller.getState(), { nowMs }).bodyHtml;
    assert.equal(applyingHtml.includes('正在写入并启用…'), true);
    assert.equal(applyingHtml.includes('id="integration-confirm-install-btn" data-action="integration-apply-install" disabled'), true);
    applyDeferred.reject(new Error('模拟中途失败'));
    await applyingPromise;

    // 6. CSS hygiene: no colored left bar on install conflict block, no transition: all, no external URLs
    const cssText = readFileSync(new URL('../src/plugin-styles.css', import.meta.url), 'utf8');
    const conflictRule = /\.install-conflict-block\s*\{[^}]*\}/.exec(cssText);
    assert.ok(conflictRule, '.install-conflict-block rule must exist');
    assert.equal(conflictRule[0].includes('border-left'), false, '.install-conflict-block must not use colored border-left bar');
    assert.equal(cssText.includes('transition: all'), false);
  });
});
