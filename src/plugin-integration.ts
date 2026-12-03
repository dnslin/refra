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
  showFullPaths: boolean;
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
    advancedOpen: false,
    showFullPaths: false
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
  toggleShowFullPaths(): void;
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
    },

    toggleShowFullPaths(): void {
      state.showFullPaths = !state.showFullPaths;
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

function describeScopeShort(scope: string): string {
  if (scope === 'user-current-local-instance') {
    return '本机用户级';
  }
  return scope;
}

/**
 * 仅在路径分隔符后插入 <wbr>，并将末段文件名包裹 .path-tail，
 * 避免长路径将 application.json 或 .refra-installing 拆断。
 */
function formatBreakablePath(rawPath: string): string {
  const idx = Math.max(rawPath.lastIndexOf('/'), rawPath.lastIndexOf('\\'));
  if (idx >= 0 && idx < rawPath.length - 1) {
    const head = escapeHtml(rawPath.slice(0, idx + 1)).replace(/([/\\])/g, '$1<wbr>');
    const tail = escapeHtml(rawPath.slice(idx + 1));
    return tail.length <= 36 ? `${head}<span class="path-tail">${tail}</span>` : `${head}${tail}`;
  }
  const escaped = escapeHtml(rawPath);
  return escaped.length <= 36 ? `<span class="path-tail">${escaped}</span>` : escaped;
}

function splitPathSegments(fullPath: string): { readonly dir: string; readonly base: string } {
  const idx = Math.max(fullPath.lastIndexOf('/'), fullPath.lastIndexOf('\\'));
  if (idx <= 0) return { dir: '', base: fullPath };
  return { dir: fullPath.slice(0, idx), base: fullPath.slice(idx + 1) };
}

function detectSharedHomePrefix(paths: readonly string[]): string | null {
  if (paths.length === 0) return null;
  const firstMatch = /^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=[/\\]|$)/.exec(
    paths[0]!
  );
  if (!firstMatch?.[1]) return null;
  const candidate = firstMatch[1];
  const allMatch = paths.every(
    (p) => p === candidate || p.startsWith(`${candidate}/`) || p.startsWith(`${candidate}\\`)
  );
  return allMatch ? candidate : null;
}

function abbreviateHomePath(rawPath: string, homePrefix: string | null, useFull: boolean): string {
  if (useFull || !homePrefix) return rawPath;
  if (rawPath === homePrefix) return '~';
  if (rawPath.startsWith(`${homePrefix}/`) || rawPath.startsWith(`${homePrefix}\\`)) {
    return `~${rawPath.slice(homePrefix.length)}`;
  }
  return rawPath;
}

function isStrictAncestorDir(ancestor: string, descendant: string): boolean {
  const a = ancestor.replace(/\\/g, '/').replace(/\/+$/, '');
  const d = descendant.replace(/\\/g, '/').replace(/\/+$/, '');
  return d.length > a.length && d.startsWith(`${a}/`);
}

function isKnownAppDir(dirPath: string): boolean {
  return dirPath.replace(/\\/g, '/').replace(/\/+$/, '').endsWith('/orca-refra');
}

function isKnownSkillDir(dirPath: string): boolean {
  return dirPath.replace(/\\/g, '/').replace(/\/+$/, '').endsWith('/skills/refra');
}

interface PlannedDirectoryGroup {
  readonly dir: string;
  readonly label: string;
  readonly files: readonly {
    readonly path: string;
    readonly name: string;
    readonly action: 'create' | 'update';
  }[];
}

function buildInstallDirectoryGroups(plan: IntegrationPlanView): PlannedDirectoryGroup[] {
  const uniqueDirs = [...new Set(plan.directories)];
  const leafDirs = uniqueDirs.filter(
    (dir) => !uniqueDirs.some((other) => other !== dir && isStrictAncestorDir(dir, other))
  );

  const groupMap = new Map<
    string,
    { readonly path: string; readonly name: string; readonly action: 'create' | 'update' }[]
  >();
  for (const dir of leafDirs) {
    groupMap.set(dir, []);
  }

  for (const file of plan.files) {
    let matchedDir: string | null = null;
    for (const dir of leafDirs) {
      if (isStrictAncestorDir(dir, file.path)) {
        if (!matchedDir || dir.length > matchedDir.length) {
          matchedDir = dir;
        }
      }
    }
    const targetDir = matchedDir ?? splitPathSegments(file.path).dir;
    if (!groupMap.has(targetDir)) {
      groupMap.set(targetDir, []);
    }
    const relName = matchedDir
      ? file.path.slice(matchedDir.replace(/[/\\]+$/, '').length + 1)
      : splitPathSegments(file.path).base;
    groupMap.get(targetDir)!.push({
      path: file.path,
      name: relName,
      action: file.action
    });
  }

  const entries = [...groupMap.entries()];
  const customTotal = entries.filter(([dir]) => !isKnownAppDir(dir) && !isKnownSkillDir(dir)).length;
  let customIdx = 0;

  return entries.map(([dir, files]) => {
    let label: string;
    if (isKnownAppDir(dir)) {
      label = '应用数据目录';
    } else if (isKnownSkillDir(dir)) {
      label = '共享技能目录';
    } else {
      customIdx += 1;
      label = customTotal > 1 ? `目标目录 #${customIdx}` : '目标目录';
    }
    return { dir, label, files };
  });
}

function splitConflictDiagnostic(raw: string): {
  readonly reason: string;
  readonly path: string | null;
} {
  const match = /^([^：:]+)[：:]\s*(\/.+|[A-Za-z]:\\.+)$/.exec(raw);
  if (!match?.[1] || !match[2]) return { reason: raw, path: null };
  return { reason: match[1].trim(), path: match[2].trim() };
}

function buildInstallPlanLeadSentence(
  plan: IntegrationPlanView,
  expired: boolean,
  hasConflicts: boolean,
  busy: IntegrationBusyOperation,
  expiryClock: string
): string {
  if (busy === 'applying') {
    return '正在按已核对的计划写入本机用户级文件并启用 Refra，请等待后台完成。';
  }
  if (hasConflicts) {
    return `检测到 ${plan.conflicts.length} 项冲突，暂不可确认安装；系统不会覆盖外来或被修改的文件。`;
  }
  if (expired) {
    return expiryClock
      ? `当前安装计划已于 ${expiryClock} 过期，不可直接确认；请点击下方「重新预览」核对最新磁盘状态。`
      : '当前安装计划已过期，不可直接确认；请点击下方「重新预览」核对最新磁盘状态。';
  }
  const createCount = plan.files.filter((f) => f.action === 'create').length;
  const updateCount = plan.files.filter((f) => f.action === 'update').length;
  if (plan.files.length === 0) {
    return '目标文件均已存在且与当前版本一致，本次无需写入文件；确认后直接启用本机用户级接入，不改动业务项目。';
  }
  if (createCount > 0 && updateCount === 0) {
    return `将在以下本机用户级目录新建 ${createCount} 个接入文件以启用 Refra；不改动业务项目，不自动建会或调用成员。`;
  }
  if (updateCount > 0 && createCount === 0) {
    return `将更新以下本机用户级目录中的 ${updateCount} 个接入文件（应用入口与共享技能元数据），不改动业务项目，不自动建会或调用成员。`;
  }
  return `将在以下本机用户级目录新建 ${createCount} 个、更新 ${updateCount} 个接入文件，不改动业务项目，不自动建会或调用成员。`;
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
  expired: boolean,
  showFullPaths: boolean
): string {
  const isBusy = busy !== 'idle';
  const hasConflicts = plan.conflicts.length > 0;
  const confirmDisabled = isBusy || expired || hasConflicts;
  const expiryClock = formatPlanExpiryClock(plan.expiresAt);
  const groups = buildInstallDirectoryGroups(plan);
  const allPaths = [...plan.directories, ...plan.files.map((f) => f.path)];
  const homePrefix = detectSharedHomePrefix(allPaths);

  const statusPillHtml =
    busy === 'applying'
      ? '<span class="stance-pill is-working">写入中</span>'
      : expired
        ? '<span class="stance-pill is-warn">计划已过期</span>'
        : hasConflicts
          ? `<span class="stance-pill is-error">${plan.conflicts.length} 项冲突</span>`
          : '<span class="stance-pill is-ok">可确认</span>';

  const leadSentence = buildInstallPlanLeadSentence(plan, expired, hasConflicts, busy, expiryClock);
  const expiryMeta = expiryClock
    ? expired
      ? `已于 ${expiryClock} 过期`
      : `有效期至 ${expiryClock}`
    : '';

  const conflictBlockHtml = hasConflicts
    ? `<section class="install-conflict-block" role="alert" aria-label="安装冲突详情">
        <div class="install-conflict-head">${renderIcon('alert')}<span>冲突详情（需先处理后再重新预览）</span></div>
        <ul class="install-conflict-list">
          ${plan.conflicts
            .map((raw) => {
              const parsed = splitConflictDiagnostic(raw);
              return `<li class="install-conflict-item">
                <span class="install-conflict-reason">${escapeHtml(parsed.reason)}</span>
                ${
                  parsed.path
                    ? `<span class="install-conflict-path" title="${escapeHtml(
                        parsed.path
                      )}">${formatBreakablePath(parsed.path)}</span>`
                    : ''
                }
              </li>`;
            })
            .join('')}
        </ul>
      </section>`
    : '';

  const totalFiles = plan.files.length;
  const sectionSummary =
    totalFiles === 0
      ? `${groups.length} 个目录 · 无文件变更`
      : `${groups.length} 个目录 · ${totalFiles} 个文件`;

  const groupsHtml = groups
    .map((group) => {
      const shownDir = abbreviateHomePath(group.dir, homePrefix, showFullPaths);
      const countText = group.files.length > 0 ? `${group.files.length} 个文件` : '无变更';
      const listHtml =
        group.files.length === 0
          ? `<p class="install-zero-note">该目录内受管文件均与当前版本一致，无需写入。</p>`
          : `<ul class="install-file-list">
              ${group.files
                .map((file) => {
                  const actionLabel = file.action === 'create' ? '新增' : '更新';
                  const actionCls = file.action === 'create' ? 'is-create' : 'is-update';
                  return `<li class="install-file-item" title="${escapeHtml(file.path)}">
                    <span class="install-file-name">${formatBreakablePath(file.name)}</span>
                    <span class="install-file-action ${actionCls}">${actionLabel}</span>
                  </li>`;
                })
                .join('')}
            </ul>`;
      return `<div class="install-dir-group">
        <div class="install-dir-head">
          <div class="install-dir-title-row">
            <span class="install-dir-label">${escapeHtml(group.label)}</span>
            <span class="install-dir-count">${escapeHtml(countText)}</span>
          </div>
          <div class="install-dir-path" title="${escapeHtml(group.dir)}">${formatBreakablePath(
            shownDir
          )}</div>
        </div>
        ${listHtml}
      </div>`;
    })
    .join('');

  const confirmLabel =
    busy === 'applying'
      ? '正在写入并启用…'
      : totalFiles === 0
        ? '确认启用 Refra'
        : plan.files.every((f) => f.action === 'update')
          ? '确认更新并启用'
          : '确认安装并启用';

  const footerCaption = hasConflicts
    ? '处理冲突并重新预览后方可确认。'
    : expired
      ? '旧计划不可复用，重新预览后方可确认。'
      : busy === 'applying'
        ? '正在写入已核对的文件，请勿重复操作。'
        : '启用后持久生效，可随时在「设置与诊断」移除。';

  return `<section class="install-sheet" id="integration-install-plan" aria-label="确认安装计划">
    <article class="install-doc">
      <header class="install-header">
        <div class="install-header-top">
          <h2 class="install-title">${renderIcon('shield')}<span>确认安装计划</span></h2>
          ${statusPillHtml}
        </div>
        <p class="install-lead">${escapeHtml(leadSentence)}</p>
        <div class="install-meta-line">
          <span>范围：${escapeHtml(describeScopeShort(plan.scope))}</span>
          ${
            expiryMeta
              ? `<span class="install-meta-sep">·</span><span>${escapeHtml(expiryMeta)}</span>`
              : ''
          }
        </div>
      </header>

      ${conflictBlockHtml}

      <section class="install-section" aria-label="写入范围与文件清单">
        <div class="install-section-head">
          <div class="install-section-title-group">
            <h3 class="install-section-title">写入范围</h3>
            <span class="install-section-count">${escapeHtml(sectionSummary)}</span>
          </div>
          ${
            homePrefix
              ? `<button type="button" class="install-path-toggle" data-action="integration-toggle-full-paths" aria-pressed="${String(
                  showFullPaths
                )}">${showFullPaths ? '简写 ~ 路径' : '显示完整路径'}</button>`
              : ''
          }
        </div>
        <div class="install-dir-groups">${groupsHtml}</div>
      </section>

      <details class="install-details" data-fold-id="integration-plan-details">
        <summary>${renderIcon('chevron', 'install-details-chevron')}<span>完整路径与运行资源</span></summary>
        <div class="install-details-body">
          <div class="install-detail-group">
            <span class="install-detail-label">涉及用户级目录（${plan.directories.length}）</span>
            <ul class="install-detail-list">
              ${plan.directories
                .map(
                  (d) =>
                    `<li title="${escapeHtml(d)}">${formatBreakablePath(d)}</li>`
                )
                .join('')}
            </ul>
          </div>
          <div class="install-detail-group">
            <span class="install-detail-label">待写入完整路径（${plan.files.length}）</span>
            ${
              plan.files.length === 0
                ? `<p class="install-policy-note">本次计划无文件写入变更。</p>`
                : `<ul class="install-detail-list">${plan.files
                    .map(
                      (f) =>
                        `<li title="${escapeHtml(f.path)}">[${
                          f.action === 'create' ? '新增' : '更新'
                        }] ${formatBreakablePath(f.path)}</li>`
                    )
                    .join('')}</ul>`
            }
          </div>
          <div class="install-detail-group">
            <span class="install-detail-label">本机运行资源</span>
            <ul class="install-detail-list">
              <li class="install-detail-kv"><span class="install-detail-k">Node 运行时</span><span>${formatBreakablePath(
                plan.resources.node
              )}</span></li>
              <li class="install-detail-kv"><span class="install-detail-k">Orca CLI</span><span>${formatBreakablePath(
                plan.resources.cli
              )}</span></li>
              <li class="install-detail-kv"><span class="install-detail-k">宿主命令入口</span><span>${formatBreakablePath(
                plan.resources.client
              )}</span></li>
              <li class="install-detail-kv"><span class="install-detail-k">技能启动器</span><span>${formatBreakablePath(
                plan.resources.launcher
              )}</span></li>
            </ul>
          </div>
          <p class="install-policy-note">说明：本页仅授权写入上述用户级目录，不会改动业务项目，也不会自动建会或调用模型成员。卸载插件不会自动清理用户目录，可随时在「设置与诊断」的高级区移除受管文件。</p>
        </div>
      </details>
    </article>

    <div class="install-footer">
      <p class="install-footer-caption">${escapeHtml(footerCaption)}</p>
      <div class="install-footer-actions" role="group" aria-label="安装计划操作">
        <button type="button" class="orca-btn orca-btn-ghost install-action-btn install-action-cancel" data-action="integration-cancel-plan" ${
          isBusy ? 'disabled' : ''
        }>取消</button>
        <button type="button" class="orca-btn orca-btn-outline install-action-btn install-action-replan" data-action="integration-plan-install" ${
          isBusy ? 'disabled' : ''
        }>
          ${renderIcon('refresh')}<span>${busy === 'planning_install' ? '重新预览中…' : '重新预览'}</span>
        </button>
        <button type="button" class="orca-btn orca-btn-solid install-action-btn install-action-primary" id="integration-confirm-install-btn" data-action="integration-apply-install" ${
          confirmDisabled ? 'disabled' : ''
        }>
          ${
            busy === 'applying' ? renderIcon('loader', 'icon-spin') : renderIcon('check')
          }<span>${escapeHtml(confirmLabel)}</span>
        </button>
      </div>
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
    const bannersHtml =
      removalReceiptHtml || errorHtml || draftNoteHtml
        ? `<div class="install-plan-banners">${removalReceiptHtml}${errorHtml}${draftNoteHtml}</div>`
        : '';
    return `<div class="install-plan-host">
      ${bannersHtml}
      ${renderInstallPlanCard(plan, integration.busy, expired, integration.showFullPaths)}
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
