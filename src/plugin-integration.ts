// 正式 Refra 插件「一次性用户级安装授权与设置内移除」独立纯模块。
// 只消费 src/shared/integration-contract.ts 浏览器安全类型；零 Node 依赖、零剪贴板/终端调用、零路径/ID 手填表单。

import type {
  IntegrationPlanView,
  IntegrationRemoval,
  IntegrationStatus
} from './shared/integration-contract.ts';
import type { ClientError, RefraPluginClient } from './orca-bridge.ts';

export type IntegrationBusyOperation =
  | 'idle'
  | 'reading'
  | 'planning_install'
  | 'applying'
  | 'planning_remove'
  | 'removing';

export interface IntegrationPanelState {
  status: IntegrationStatus | null;
  busy: IntegrationBusyOperation;
  pendingPlan: IntegrationPlanView | null;
  planExpired: boolean;
  error: ClientError | null;
  lastRemoval: IntegrationRemoval | null;
  advancedOpen: boolean;
}

export interface IntegrationOnboardingRenderInput {
  readonly integration: Readonly<IntegrationPanelState>;
  readonly readError: ClientError | null;
  readonly hasLocalDraft: boolean;
  readonly nowMs?: number;
}

export interface IntegrationSettingsRenderInput {
  readonly integration: Readonly<IntegrationPanelState>;
  readonly nowMs?: number;
}

export interface IntegrationHeaderMeta {
  readonly pillText: string;
  readonly pillClass: string;
  readonly footerDotClass: string;
  readonly footerHostText: string;
  readonly footerMetaText: string;
}

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

function renderIcon(name: string, cls = ''): string {
  return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

export function createInitialIntegrationState(): IntegrationPanelState {
  return {
    status: null,
    busy: 'idle',
    pendingPlan: null,
    planExpired: false,
    error: null,
    lastRemoval: null,
    advancedOpen: false
  };
}

export interface IntegrationCoordinator {
  syncFromBusinessFailure(error: ClientError): Promise<'integration' | 'error'>;
  markBusinessReady(): void;
  planInstall(): Promise<boolean>;
  applyInstall(): Promise<boolean>;
  planRemove(): Promise<boolean>;
  applyRemove(): Promise<boolean>;
  cancelPlan(): void;
  dismissRemoval(): void;
}

export function createIntegrationCoordinator(deps: {
  readonly state: IntegrationPanelState;
  readonly getClient: () => RefraPluginClient | null;
  readonly now: () => number;
  readonly notify: (structural: boolean) => void;
  readonly onInstalledReady: () => Promise<void>;
  readonly onRemoved: (removal: IntegrationRemoval) => void;
}): IntegrationCoordinator {
  const { state, getClient, now, notify, onInstalledReady, onRemoved } = deps;
  // Separate sequence counters so read-only status syncs (panelChanged / in-flight business reads)
  // never invalidate in-flight plan/apply/remove operations or wedge state.busy.
  let operationSeq = 0;
  let statusSyncSeq = 0;

  return {
    async syncFromBusinessFailure(error: ClientError): Promise<'integration' | 'error'> {
      const client = getClient();
      if (!client) return 'error';
      if (state.busy === 'applying' || state.busy === 'removing') {
        return error.code === 'integration_required' ? 'integration' : 'error';
      }
      const currentStatusSeq = ++statusSyncSeq;
      const res = await client.readIntegration();
      if (currentStatusSeq !== statusSyncSeq) {
        return error.code === 'integration_required' ? 'integration' : 'error';
      }
      if (res.ok) {
        state.status = res.value;
        if (res.value.state === 'approval_required' || res.value.state === 'disabled') {
          if (state.pendingPlan?.operation === 'remove') {
            state.pendingPlan = null;
            state.planExpired = false;
          }
          return 'integration';
        }
        return 'error';
      }
      if (error.code === 'integration_required') {
        if (state.status?.state !== 'disabled') {
          state.status = {
            state: 'approval_required',
            mode: 'inactive',
            detail: error.message
          };
        }
        if (state.pendingPlan?.operation === 'remove') {
          state.pendingPlan = null;
          state.planExpired = false;
        }
        return 'integration';
      }
      state.status = {
        state: 'unavailable',
        mode: 'inactive',
        detail: error.message
      };
      return 'error';
    },

    markBusinessReady(): void {
      statusSyncSeq += 1;
      state.status = { state: 'ready', mode: 'application' };
      state.lastRemoval = null;
      if (state.busy === 'planning_install') {
        operationSeq += 1;
        state.busy = 'idle';
        state.pendingPlan = null;
        state.planExpired = false;
        state.error = null;
        return;
      }
      if (state.pendingPlan?.operation === 'install') {
        state.pendingPlan = null;
        state.planExpired = false;
        state.error = null;
      }
    },

    async planInstall(): Promise<boolean> {
      const client = getClient();
      if (!client || state.busy !== 'idle') return false;
      const currentOpSeq = ++operationSeq;
      state.busy = 'planning_install';
      state.error = null;
      state.planExpired = false;
      notify(true);

      const res = await client.planIntegration('install');
      if (currentOpSeq !== operationSeq) return false;

      state.busy = 'idle';
      if (state.status?.state === 'ready') {
        state.pendingPlan = null;
        state.planExpired = false;
        state.error = null;
        notify(true);
        return false;
      }
      if (!res.ok) {
        state.pendingPlan = null;
        state.error = res.error;
        notify(true);
        return false;
      }
      state.pendingPlan = res.value;
      state.planExpired = isIntegrationPlanExpired(res.value, now());
      state.error = null;
      notify(true);
      return true;
    },

    async applyInstall(): Promise<boolean> {
      const client = getClient();
      const plan = state.pendingPlan;
      if (!client || state.busy !== 'idle' || !plan || plan.operation !== 'install') {
        return false;
      }
      if (plan.conflicts.length > 0) {
        return false;
      }
      if (isIntegrationPlanExpired(plan, now())) {
        state.pendingPlan = null;
        state.planExpired = true;
        state.error = {
          code: 'command_expired',
          message: '安装计划已过期；必须重新预览最新安装计划后再手动确认。'
        };
        notify(true);
        return false;
      }

      const currentOpSeq = ++operationSeq;
      const planId = plan.planId;
      state.busy = 'applying';
      state.error = null;
      notify(true);

      const res = await client.applyIntegration(planId);
      if (currentOpSeq !== operationSeq) return false;

      state.busy = 'idle';
      state.pendingPlan = null;

      if (!res.ok) {
        state.error = res.error;
        state.planExpired = res.error.message.includes('过期');
        notify(true);
        return false;
      }

      statusSyncSeq += 1;
      state.status = res.value;
      state.lastRemoval = null;
      if (res.value.state !== 'ready') {
        state.error = {
          code: 'integration_unavailable',
          message: res.value.detail || '安装完成后应用通道尚未就绪，请重新检查。'
        };
        notify(true);
        return false;
      }

      state.error = null;
      state.planExpired = false;
      notify(true);
      await onInstalledReady();
      return true;
    },

    async planRemove(): Promise<boolean> {
      const client = getClient();
      if (!client || state.busy !== 'idle') return false;
      const currentOpSeq = ++operationSeq;
      state.advancedOpen = true;
      state.busy = 'planning_remove';
      state.error = null;
      state.planExpired = false;
      notify(true);

      const res = await client.planIntegration('remove');
      if (currentOpSeq !== operationSeq) return false;

      state.busy = 'idle';
      if (state.status && state.status.state !== 'ready') {
        state.pendingPlan = null;
        state.planExpired = false;
        notify(true);
        return false;
      }
      if (!res.ok) {
        state.pendingPlan = null;
        state.error = res.error;
        notify(true);
        return false;
      }
      state.pendingPlan = res.value;
      state.planExpired = isIntegrationPlanExpired(res.value, now());
      state.error = null;
      notify(true);
      return true;
    },

    async applyRemove(): Promise<boolean> {
      const client = getClient();
      const plan = state.pendingPlan;
      if (!client || state.busy !== 'idle' || !plan || plan.operation !== 'remove') {
        return false;
      }
      if (plan.conflicts.length > 0) {
        return false;
      }
      if (isIntegrationPlanExpired(plan, now())) {
        state.pendingPlan = null;
        state.planExpired = true;
        state.error = {
          code: 'command_expired',
          message: '移除计划已过期；必须重新预览移除计划后再手动确认。'
        };
        notify(true);
        return false;
      }

      const currentOpSeq = ++operationSeq;
      const planId = plan.planId;
      state.busy = 'removing';
      state.error = null;
      notify(true);

      const res = await client.removeIntegration(planId);
      if (currentOpSeq !== operationSeq) return false;

      state.busy = 'idle';
      state.pendingPlan = null;

      if (!res.ok) {
        state.error = res.error;
        state.planExpired = res.error.message.includes('过期');
        notify(true);
        return false;
      }

      statusSyncSeq += 1;
      state.status = res.value.state;
      state.lastRemoval = res.value;
      state.error = null;
      state.planExpired = false;
      state.advancedOpen = false;
      onRemoved(res.value);
      return true;
    },

    cancelPlan(): void {
      if (state.busy === 'applying' || state.busy === 'removing') {
        return;
      }
      operationSeq += 1;
      state.busy = 'idle';
      state.pendingPlan = null;
      state.planExpired = false;
      state.error = null;
      notify(true);
    },

    dismissRemoval(): void {
      if (!state.lastRemoval) return;
      state.lastRemoval = null;
      notify(true);
    }
  };
}

export function isIntegrationPlanExpired(
  plan: IntegrationPlanView | null,
  nowMs = Date.now()
): boolean {
  if (!plan) return false;
  return nowMs > plan.expiresAt;
}

export function formatPlanExpiryClock(expiresAt: number): string {
  if (!Number.isFinite(expiresAt)) return '';
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function describeScopeLabel(scope: string): string {
  if (scope === 'user-current-local-instance') {
    return '当前本机 Orca 用户级实例（不写入业务项目）';
  }
  return scope;
}

export function describeIntegrationHeader(
  integration: Readonly<IntegrationPanelState>
): IntegrationHeaderMeta {
  if (integration.busy === 'applying') {
    return {
      pillText: '启用中',
      pillClass: 'status-pill is-working',
      footerDotClass: 'status-dot status-working',
      footerHostText: '正在启用应用级接入…',
      footerMetaText: '请等待后台完成写入'
    };
  }
  if (integration.busy === 'removing') {
    return {
      pillText: '移除中',
      pillClass: 'status-pill is-working',
      footerDotClass: 'status-dot status-working',
      footerHostText: '正在移除应用级接入…',
      footerMetaText: '用户修改与历史将保留'
    };
  }
  if (integration.status?.state === 'disabled') {
    return {
      pillText: '已停用',
      pillClass: 'status-pill',
      footerDotClass: 'status-dot status-info',
      footerHostText: '应用级接入已停用',
      footerMetaText: '可在上方重新授权启用'
    };
  }
  if (integration.status?.state === 'unavailable') {
    return {
      pillText: '暂不可用',
      pillClass: 'status-pill is-error',
      footerDotClass: 'status-dot status-error',
      footerHostText: '应用级接入暂不可用',
      footerMetaText: ''
    };
  }
  return {
    pillText: '待启用',
    pillClass: 'status-pill',
    footerDotClass: 'status-dot status-info',
    footerHostText: '需一次性安装授权',
    footerMetaText: '仅写入用户目录，不改业务项目'
  };
}

function renderPathList(paths: readonly string[], emptyLabel: string): string {
  if (paths.length === 0) {
    return `<p class="integration-empty-note">${escapeHtml(emptyLabel)}</p>`;
  }
  return `<ul class="integration-path-list">${paths
    .map((path) => `<li><code>${escapeHtml(path)}</code></li>`)
    .join('')}</ul>`;
}

function renderPlannedFilesList(files: IntegrationPlanView['files']): string {
  if (files.length === 0) {
    return `<p class="integration-empty-note">目标文件均已存在且与当前版本一致，确认后直接激活本组件授权。</p>`;
  }
  return `<ul class="integration-file-list">${files
    .map((file) => {
      const actionLabel = file.action === 'create' ? '新建' : '更新';
      const badgeCls = file.action === 'create' ? 'is-info' : 'is-warn';
      return `<li class="integration-file-row">
        <span class="stance-pill ${badgeCls}">${actionLabel}</span>
        <code>${escapeHtml(file.path)}</code>
      </li>`;
    })
    .join('')}</ul>`;
}

function renderConflictsBlock(conflicts: readonly string[]): string {
  if (conflicts.length === 0) return '';
  return `<div class="orca-callout is-error integration-conflicts" role="alert">
    <div class="callout-title">${renderIcon('alert')}<span>检测到 ${conflicts.length} 项冲突，暂不可确认</span></div>
    <ul class="integration-conflict-list">${conflicts
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('')}</ul>
    <p class="callout-note">请先处理上述冲突后重新预览计划；系统不会自动覆盖外来或被修改的文件。</p>
  </div>`;
}

export function renderRemovalReceipt(removal: IntegrationRemoval): string {
  const hasIssues = removal.issues.length > 0;
  const boxClass = hasIssues ? 'orca-callout is-warn' : 'waiting-strip is-complete';
  const titleText = hasIssues ? '应用级接入已停用（部分路径存在提示）' : '应用级接入已移除并停用';

  const issuesHtml = hasIssues
    ? `<div class="integration-block">
        <div class="integration-block-label">未自动清理或异常路径（${removal.issues.length}）</div>
        <ul class="integration-issue-list">${removal.issues
          .map(
            (issue) =>
              `<li class="integration-issue-item"><code>${escapeHtml(
                issue.path
              )}</code><span class="integration-issue-msg">${escapeHtml(issue.message)}</span></li>`
          )
          .join('')}</ul>
      </div>`
    : '';

  return `<section class="${boxClass} integration-receipt" id="integration-removal-receipt" role="${
    hasIssues ? 'alert' : 'status'
  }">
    <div class="integration-receipt-head">
      <div class="callout-title">${renderIcon(hasIssues ? 'alert' : 'check')}<span>${titleText}</span></div>
      <button type="button" class="orca-icon-btn" data-action="integration-dismiss-removal" aria-label="关闭移除结果提示">
        ${renderIcon('close')}
      </button>
    </div>
    <p>已停用 Refra 应用级通道。用户自行修改的文件与历史会议记录均已保留；卸载插件不会自动清理用户目录。</p>
    <div class="integration-block">
      <div class="integration-block-label">已移除受管文件（${removal.removed.length}）</div>
      ${renderPathList(removal.removed, '本次无需移除受管文件。')}
    </div>
    <div class="integration-block">
      <div class="integration-block-label">已保留路径（${removal.preserved.length}）</div>
      ${renderPathList(removal.preserved, '无额外保留路径记录。')}
    </div>
    ${issuesHtml}
  </section>`;
}

function renderInstallPlanCard(
  plan: IntegrationPlanView,
  busy: IntegrationBusyOperation,
  expired: boolean
): string {
  const isBusy = busy !== 'idle';
  const hasConflicts = plan.conflicts.length > 0;
  const confirmDisabled = isBusy || expired || hasConflicts;
  const expiryText = formatPlanExpiryClock(plan.expiresAt);

  const statusPillHtml = expired
    ? '<span class="stance-pill is-warn">计划已过期</span>'
    : hasConflicts
      ? `<span class="stance-pill is-error">存在 ${plan.conflicts.length} 项冲突</span>`
      : '<span class="stance-pill is-ok">可确认启用</span>';

  const expiredCalloutHtml = expired
    ? `<div class="orca-callout is-warn" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>当前安装计划已过期</span></div>
        <p>为确保写入范围与当前磁盘一致，必须重新预览最新计划后再手动确认，系统不会自动确认新范围。</p>
      </div>`
    : '';

  return `<section class="integration-card integration-plan-card" id="integration-install-plan" aria-label="安装计划预览">
    <div class="integration-card-head">
      <div class="integration-card-title">${renderIcon('shield')}<h2>预览安装计划</h2></div>
      ${statusPillHtml}
    </div>

    <div class="integration-meta-block">
      <div class="integration-meta-row">
        <span class="integration-meta-label">作用范围</span>
        <span class="integration-meta-value">${escapeHtml(describeScopeLabel(plan.scope))}</span>
      </div>
      <div class="integration-meta-row">
        <span class="integration-meta-label">权限与边界</span>
        <span class="integration-meta-value">仅在以下 2 个用户级目录写入插件通信与共享技能元数据；不修改业务项目，不自动建会或调用模型成员。</span>
      </div>
      ${
        expiryText
          ? `<div class="integration-meta-row">
              <span class="integration-meta-label">计划有效期</span>
              <span class="integration-meta-value">至 ${escapeHtml(expiryText)}（过期或文件变化须重新预览）</span>
            </div>`
          : ''
      }
    </div>

    ${expiredCalloutHtml}
    ${renderConflictsBlock(plan.conflicts)}

    <div class="integration-block">
      <div class="integration-block-label">涉及用户级目录（${plan.directories.length}）</div>
      ${renderPathList(plan.directories, '无目标目录。')}
    </div>

    <div class="integration-block">
      <div class="integration-block-label">待写入文件清单（${plan.files.length}）</div>
      ${renderPlannedFilesList(plan.files)}
    </div>

    <p class="integration-footnote">启用后将持久生效，后续开会无需重复安装；可随时在“设置与诊断”的高级区移除（卸载插件不会自动清理用户目录）。</p>

    <div class="integration-actions">
      <button type="button" class="orca-btn orca-btn-solid" id="integration-confirm-install-btn" data-action="integration-apply-install" ${
        confirmDisabled ? 'disabled' : ''
      }>
        ${renderIcon('check')}<span>${busy === 'applying' ? '安装启用中…' : '确认安装并启用'}</span>
      </button>
      <button type="button" class="orca-btn orca-btn-outline" data-action="integration-plan-install" ${
        isBusy ? 'disabled' : ''
      }>
        ${renderIcon('refresh')}<span>${busy === 'planning_install' ? '重新预览中…' : '重新预览'}</span>
      </button>
      <button type="button" class="orca-btn orca-btn-ghost" data-action="integration-cancel-plan" ${
        isBusy ? 'disabled' : ''
      }>取消</button>
    </div>
  </section>`;
}

export function renderIntegrationOnboardingView(
  input: IntegrationOnboardingRenderInput
): string {
  const { integration, readError, hasLocalDraft } = input;
  const nowMs = input.nowMs ?? Date.now();
  const isBusy = integration.busy !== 'idle';
  const isDisabledState = integration.status?.state === 'disabled';
  const plan =
    integration.pendingPlan?.operation === 'install' ? integration.pendingPlan : null;
  const expired = integration.planExpired || isIntegrationPlanExpired(plan, nowMs);

  const removalReceiptHtml = integration.lastRemoval
    ? renderRemovalReceipt(integration.lastRemoval)
    : '';

  const errorHtml = integration.error
    ? `<section class="orca-callout is-error" id="integration-error-banner" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>${
          integration.planExpired ? '安装计划已失效' : '操作未完成'
        }</span></div>
        <p>${escapeHtml(integration.error.message)}</p>
        <p class="callout-note">旧计划不可复用；请重新预览最新安装计划并核对目录清单后再确认。</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-install" ${
            isBusy ? 'disabled' : ''
          }>
            ${renderIcon('refresh')}<span>${
              integration.busy === 'planning_install' ? '正在生成计划…' : '重新预览安装计划'
            }</span>
          </button>
        </div>
      </section>`
    : '';

  const draftNoteHtml = hasLocalDraft
    ? `<p class="integration-draft-note">未保存的本地配置草稿已保留，启用后可继续编辑。</p>`
    : '';

  if (plan) {
    return `<div class="plugin-state-view integration-view">
      ${removalReceiptHtml}
      ${errorHtml}
      ${renderInstallPlanCard(plan, integration.busy, expired)}
      ${draftNoteHtml}
    </div>`;
  }

  const backendDetail = integration.status?.detail || readError?.message || '';
  const headingText = isDisabledState ? '重新启用 Refra' : '启用 Refra';
  const summaryText = isDisabledState
    ? 'Refra 应用级接入当前已停用；原用户修改与历史记录已保留。如需恢复使用，请先预览安装计划并确认授权。'
    : '首次使用 Refra 前需完成一次性用户级安装授权，仅写入本机应用数据目录与共享技能目录，不会改动任何业务项目。';

  return `<div class="plugin-state-view integration-view">
    ${removalReceiptHtml}
    ${errorHtml}
    <section class="integration-card" id="integration-onboarding-card" aria-label="启用 Refra 应用级接入">
      <div class="integration-card-head">
        <div class="integration-card-title">${renderIcon('shield')}<h2>${headingText}</h2></div>
        <span class="stance-pill is-muted">${isDisabledState ? '已停用' : '一次性授权'}</span>
      </div>
      <p class="integration-summary">${summaryText}</p>
      ${
        backendDetail
          ? `<p class="integration-backend-detail">${escapeHtml(backendDetail)}</p>`
          : ''
      }
      <ul class="integration-highlights">
        <li>仅写入本机用户目录与共享技能目录，业务项目全程只读。</li>
        <li>点击下方按钮先预览真实目录、文件清单与冲突，核对并确认后才写入。</li>
        <li>启用后自动持久生效，每次开会无需重复安装，也不会自动调用成员模型。</li>
      </ul>
      ${draftNoteHtml}
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-solid" id="integration-enable-btn" data-action="integration-plan-install" ${
          isBusy ? 'disabled' : ''
        }>
          ${renderIcon('shield')}<span>${
            integration.busy === 'planning_install'
              ? '正在生成安装计划…'
              : integration.busy === 'reading'
                ? '正在检查状态…'
                : '启用 Refra（预览计划）'
          }</span>
        </button>
        <button type="button" class="orca-btn orca-btn-outline" data-action="reload" ${
          isBusy ? 'disabled' : ''
        }>
          ${renderIcon('refresh')}<span>重新检查</span>
        </button>
      </div>
    </section>
  </div>`;
}

export function renderIntegrationSettingsSection(
  input: IntegrationSettingsRenderInput
): string {
  const { integration } = input;
  const nowMs = input.nowMs ?? Date.now();
  const isBusy = integration.busy !== 'idle';
  const removePlan =
    integration.pendingPlan?.operation === 'remove' ? integration.pendingPlan : null;
  const expired = integration.planExpired || isIntegrationPlanExpired(removePlan, nowMs);
  const open =
    integration.advancedOpen ||
    removePlan !== null ||
    integration.busy === 'planning_remove' ||
    integration.busy === 'removing' ||
    integration.error !== null;

  const errorHtml = integration.error
    ? `<div class="orca-callout is-error integration-settings-alert" id="integration-remove-error" role="alert">
        <div class="callout-title">${renderIcon('alert')}<span>移除操作未完成</span></div>
        <p>${escapeHtml(integration.error.message)}</p>
        <div class="callout-actions">
          <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-remove" ${
            isBusy ? 'disabled' : ''
          }>
            ${renderIcon('refresh')}<span>重新预览移除计划</span>
          </button>
        </div>
      </div>`
    : '';

  let bodyHtml: string;
  if (removePlan) {
    const hasConflicts = removePlan.conflicts.length > 0;
    const confirmDisabled = isBusy || expired || hasConflicts;
    const expiryText = formatPlanExpiryClock(removePlan.expiresAt);
    bodyHtml = `<div class="integration-remove-review" id="integration-remove-plan" aria-label="移除应用级接入计划确认">
      <div class="integration-remove-head">
        <strong>确认移除应用级接入</strong>
        ${
          expired
            ? '<span class="stance-pill is-warn">计划已过期</span>'
            : hasConflicts
              ? `<span class="stance-pill is-error">存在 ${removePlan.conflicts.length} 项冲突</span>`
              : '<span class="stance-pill is-warn">需显式确认</span>'
        }
      </div>
      ${
        expired
          ? `<div class="orca-callout is-warn integration-settings-alert" role="alert">
              <div class="callout-title">${renderIcon('alert')}<span>移除计划已过期</span></div>
              <p>请重新预览移除计划后再确认，系统不会自动确认新范围。</p>
            </div>`
          : ''
      }
      ${renderConflictsBlock(removePlan.conflicts)}
      <div class="integration-block">
        <div class="integration-block-label">受管用户级目录（${removePlan.directories.length}）</div>
        ${renderPathList(removePlan.directories, '无受管目录。')}
      </div>
      ${
        expiryText
          ? `<p class="integration-footnote">计划有效期至 ${escapeHtml(expiryText)}；若文件变化或过期必须重新预览。</p>`
          : ''
      }
      <p class="integration-remove-policy">移除后将停用应用级通道并清理本组件托管的未改动文件；<strong>用户自行修改过的文件及既有会议历史记录会被保留</strong>。卸载插件时不会自动清理用户目录。</p>
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-danger is-compact" id="integration-confirm-remove-btn" data-action="integration-apply-remove" ${
          confirmDisabled ? 'disabled' : ''
        }>
          ${renderIcon('trash')}<span>${integration.busy === 'removing' ? '正在移除…' : '确认移除应用级接入'}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="integration-plan-remove" ${
          isBusy ? 'disabled' : ''
        }>
          ${renderIcon('refresh')}<span>重新预览</span>
        </button>
        <button type="button" class="orca-btn orca-btn-ghost is-compact" data-action="integration-cancel-plan" ${
          isBusy ? 'disabled' : ''
        }>取消</button>
      </div>
    </div>`;
  } else {
    bodyHtml = `<div class="integration-remove-intro">
      <p class="integration-remove-policy">当前已启用用户级应用通道。移除属于高级维护操作，会保留用户自行修改的文件与已有会议历史记录；请注意卸载插件时不会自动清理用户目录，如需停用清理请在此主动执行。</p>
      <div class="integration-actions">
        <button type="button" class="orca-btn orca-btn-outline is-compact" id="integration-plan-remove-btn" data-action="integration-plan-remove" ${
          isBusy ? 'disabled' : ''
        }>
          ${renderIcon('trash')}<span>${
            integration.busy === 'planning_remove' ? '正在生成移除计划…' : '移除应用级接入…'
          }</span>
        </button>
      </div>
    </div>`;
  }

  return `<details class="integration-advanced-fold" id="integration-settings-section" data-fold-id="integration-settings" ${
    open ? 'open' : ''
  }>
    <summary class="integration-advanced-summary">
      <span class="disclosure-summary-left">${renderIcon('chevron', 'disclosure-chevron')}<span>高级 · 应用级接入管理</span></span>
      <span class="stance-pill is-ok">已启用</span>
    </summary>
    <div class="integration-advanced-body">
      ${errorHtml}
      ${bodyHtml}
    </div>
  </details>`;
}
