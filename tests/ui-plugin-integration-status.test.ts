import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  contractVersion,
  pluginRequests,
  type PanelProject,
  type PanelSnapshot,
  type PreparationConfiguration
} from '../src/shared/plugin-contract.ts';
import {
  createRefraClient,
  type OrcaFrameHostBridge
} from '../src/orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView
} from '../src/plugin-panel.ts';

const TEST_PROJECT: PanelProject = {
  hostId: 'host-local',
  projectId: 'proj-integration-status',
  workspaceId: 'ws-main',
  workspaceName: 'orca-refra'
};

const TEST_CONFIG: PreparationConfiguration = {
  topic: '应用级通道状态回归议题',
  constraints: '',
  seats: [{ seatId: 'seat-1', displayName: '架构席位', agent: 'claude', role: '架构设计' }]
};

function createIntegrationBridge(handlers: {
  readPanel: () => Promise<unknown> | unknown;
  readConfiguration: () => Promise<unknown> | unknown;
  listAvailableAgents?: () => Promise<unknown> | unknown;
}): OrcaFrameHostBridge {
  return {
    plugin: {
      async request(name: string): Promise<unknown> {
        if (name === pluginRequests.readPanel) {
          return await handlers.readPanel();
        }
        if (name === pluginRequests.readConfiguration) {
          return await handlers.readConfiguration();
        }
        if (name === pluginRequests.listAvailableAgents) {
          if (handlers.listAvailableAgents) return await handlers.listAvailableAgents();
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
}

describe('NI-05C-UI integration status failure projection & deprecated copy-entry removal', () => {
  it('surfaces integration_required on readPanel as compact enable-refra onboarding (never invalid_response or fake empty meeting) and recovers cleanly', async () => {
    let enabled = false;
    const backendMessage = 'Refra 应用级接入尚未授权或已禁用，请在安装流程完成授权后重试。';

    const bridge = createIntegrationBridge({
      readPanel: () =>
        enabled
          ? {
              contractVersion,
              ok: true,
              value: {
                project: TEST_PROJECT,
                revision: 1,
                state: 'empty',
                binding: 'bound'
              } satisfies PanelSnapshot
            }
          : {
              contractVersion,
              ok: false,
              error: { code: 'integration_required', message: backendMessage }
            },
      readConfiguration: () => ({
        contractVersion,
        ok: true,
        value: { project: TEST_PROJECT, revision: 1, configuration: TEST_CONFIG }
      })
    });

    const controller = createPluginPanelController(bridge);
    await controller.load();

    assert.equal(controller.getState().hostStatus, 'integration');
    assert.equal(controller.getState().readError?.code, 'integration_required');
    assert.equal(controller.getState().readError?.message, backendMessage);

    const onboardingView = renderPluginPanelView(controller.getState());
    assert.equal(onboardingView.phasePillText, '待启用');
    assert.equal(onboardingView.refreshDisabled, false);
    assert.equal(onboardingView.bodyHtml.includes('id="integration-onboarding-card"'), true);
    assert.equal(onboardingView.bodyHtml.includes('启用 Refra'), true);
    assert.equal(onboardingView.bodyHtml.includes('data-action="integration-plan-install"'), true);
    assert.equal(onboardingView.bodyHtml.includes(backendMessage), true);
    assert.equal(onboardingView.bodyHtml.includes('等待原主持发起会议'), false);
    assert.equal(onboardingView.bodyHtml.includes('保存配置'), false);

    // Recovers cleanly on explicit reload once integration is authorized
    enabled = true;
    await controller.reload();
    assert.equal(controller.getState().hostStatus, 'ready');
    assert.equal(controller.getState().readError, null);
    assert.equal(controller.getState().panel?.state, 'empty');
    assert.equal(controller.getState().integration.status?.state, 'ready');
  });

  it('surfaces integration_unavailable on readPanel as explicit error while preserving unsaved local draft', async () => {
    let broken = false;
    const unavailableMsg = '应用级接入上下文异常，暂无法核验或恢复 Refra 通道状态。';

    const bridge = createIntegrationBridge({
      readPanel: () =>
        broken
          ? {
              contractVersion,
              ok: false,
              error: { code: 'integration_unavailable', message: unavailableMsg }
            }
          : {
              contractVersion,
              ok: true,
              value: {
                project: TEST_PROJECT,
                revision: 1,
                state: 'empty',
                binding: 'bound'
              } satisfies PanelSnapshot
            },
      readConfiguration: () => ({
        contractVersion,
        ok: true,
        value: { project: TEST_PROJECT, revision: 1, configuration: TEST_CONFIG }
      })
    });

    const controller = createPluginPanelController(bridge);
    await controller.load();
    assert.equal(controller.getState().hostStatus, 'ready');

    controller.setTopic('本地草稿在 integration_unavailable 时应保留');
    assert.equal(controller.getState().dirty, true);

    broken = true;
    await controller.handlePanelChanged({ projectId: TEST_PROJECT.projectId });

    assert.equal(controller.getState().hostStatus, 'error');
    assert.equal(controller.getState().readError?.code, 'integration_unavailable');
    assert.equal(controller.getState().readError?.message, unavailableMsg);
    assert.equal(controller.getState().draft.topic, '本地草稿在 integration_unavailable 时应保留');

    const errView = renderPluginPanelView(controller.getState());
    assert.equal(errView.phasePillText, '读取失败');
    assert.equal(errView.bodyHtml.includes(unavailableMsg), true);
    assert.equal(errView.bodyHtml.includes('未保存的本地内容已保留'), true);
    assert.equal(errView.bodyHtml.includes('无会议'), false);
  });

  it('surfaces integration_required and integration_unavailable on readConfiguration without disguising as empty configuration', async () => {
    for (const [code, message, expectedHostStatus, expectedPill] of [
      ['integration_required', '读取准备配置前需先完成应用级接入授权。', 'integration', '待启用'],
      ['integration_unavailable', '应用级接入恢复异常，无法读取当前项目配置。', 'error', '读取失败']
    ] as const) {
      const bridge = createIntegrationBridge({
        readPanel: () => ({
          contractVersion,
          ok: true,
          value: {
            project: TEST_PROJECT,
            revision: 1,
            state: 'empty',
            binding: 'bound'
          } satisfies PanelSnapshot
        }),
        readConfiguration: () => ({
          contractVersion,
          ok: false,
          error: { code, message }
        })
      });

      const controller = createPluginPanelController(bridge);
      await controller.load();

      assert.equal(controller.getState().hostStatus, expectedHostStatus);
      assert.equal(controller.getState().readError?.code, code);
      assert.equal(controller.getState().readError?.message, message);

      const view = renderPluginPanelView(controller.getState());
      assert.equal(view.phasePillText, expectedPill);
      assert.equal(view.bodyHtml.includes(message), true);
      assert.equal(view.bodyHtml.includes('等待原主持发起会议'), false);
      assert.equal(view.bodyHtml.includes('保存配置'), false);
    }
  });

  it('removes readHostEntry and old host_entry_unavailable from bridge while preserving envelope/malformed/transport validation', async () => {
    let response: unknown = null;
    const bridge: OrcaFrameHostBridge = {
      plugin: {
        async request(): Promise<unknown> {
          if (response instanceof Error) throw response;
          return response;
        }
      }
    };
    const client = createRefraClient(bridge);

    // Deprecated readHostEntry client method must not exist
    assert.equal('readHostEntry' in client, false);

    // Deprecated host_entry_unavailable is no longer a valid failure code (maps to invalid_response)
    response = {
      contractVersion,
      ok: false,
      error: { code: 'host_entry_unavailable', message: '旧接入码不应再通过校验' }
    };
    const oldCodeRes = await client.readPanel();
    assert.equal(oldCodeRes.ok, false);
    if (!oldCodeRes.ok) {
      assert.equal(oldCodeRes.error.code, 'invalid_response');
    }

    // New integration codes pass bridge validation verbatim
    for (const code of ['integration_required', 'integration_unavailable'] as const) {
      response = { contractVersion, ok: false, error: { code, message: `msg:${code}` } };
      const res = await client.readPanel();
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.error.code, code);
        assert.equal(res.error.message, `msg:${code}`);
      }
    }

    // Unsupported contractVersion, malformed payload, and thrown transport error remain strictly rejected
    response = { contractVersion: 99, ok: true, value: {} };
    const badVer = await client.readPanel();
    assert.equal(badVer.ok, false);
    if (!badVer.ok) assert.equal(badVer.error.code, 'contract_version_unsupported');

    response = { contractVersion, ok: true, value: { bad: true } };
    const malformed = await client.readPanel();
    assert.equal(malformed.ok, false);
    if (!malformed.ok) assert.equal(malformed.error.code, 'invalid_response');

    response = new Error('bridge closed');
    const transportErr = await client.readPanel();
    assert.equal(transportErr.ok, false);
    if (!transportErr.ok) assert.equal(transportErr.error.code, 'transport_error');
  });

  it('removes deprecated sidebar copy-entry files, slot, CSS, and wiring while keeping plugin-inline-controls intact', () => {
    assert.equal(existsSync(new URL('../src/plugin-host-entry.ts', import.meta.url)), false);
    assert.equal(existsSync(new URL('../tests/ui-plugin-host-entry.test.ts', import.meta.url)), false);
    assert.equal(existsSync(new URL('../src/plugin-inline-controls.ts', import.meta.url)), true);

    const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const pluginMain = readFileSync(new URL('../src/plugin-main.ts', import.meta.url), 'utf8');
    const bridgeSrc = readFileSync(new URL('../src/orca-bridge.ts', import.meta.url), 'utf8');
    const pluginCss = readFileSync(new URL('../src/plugin-styles.css', import.meta.url), 'utf8');

    const combined = indexHtml + '\n' + pluginMain + '\n' + bridgeSrc + '\n' + pluginCss;
    for (const removed of [
      'host-entry-slot',
      'panel-host-entry-slot',
      'plugin-host-entry',
      'mountHostEntrySection',
      'readHostEntry',
      'HostEntryInstructions',
      'hostEntryTextLimit',
      'host_entry_unavailable',
      '全选接入请求',
      '主持接入说明'
    ]) {
      assert.equal(combined.includes(removed), false, `Deprecated host-entry remnant found: ${removed}`);
    }
  });
});
