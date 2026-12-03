// 正式 Orca HTML Frame 插件面板入口：连接宿主 window.orca 桥与主题事件，不加载模拟数据。

import './plugin-styles.css';

import {
  detectOrcaHostBridge,
  type FrameColorScheme,
  type OrcaDisposable
} from './orca-bridge.ts';
import {
  createPluginPanelController,
  renderPluginPanelView,
  type DecisionPackageViewMode,
  type PluginPanelState,
  type SeatEditableField
} from './plugin-panel.ts';
import { selectDecisionPackageRawElement } from './plugin-decision-package-view.ts';
import {
  createStatementLocator,
  syncPanelInlineControls,
  updatePanelEditingRegion
} from './plugin-inline-controls.ts';
import {
  layoutBusWiresInContainer,
  syncBusFocusInContainer
} from './plugin-bus-wires.ts';
import type { RolePresetSelection } from './plugin-roles.ts';

function requireElement<T extends Element>(selector: string, ctor: { new (): T }): T {
  const el = document.querySelector(selector);
  if (!(el instanceof ctor)) {
    throw new Error(`Expected element matching "${selector}"`);
  }
  return el;
}

function applyThemeClass(scheme: FrameColorScheme): void {
  document.documentElement.classList.toggle('dark', scheme === 'dark');
  document.documentElement.classList.toggle('light', scheme === 'light');
}

function syncInitialTheme(hasHost: boolean): void {
  const root = document.documentElement;
  if (root.classList.contains('dark') || root.classList.contains('light')) {
    return;
  }
  if (hasHost) {
    const prefersDark =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
        : true;
    applyThemeClass(prefersDark ? 'dark' : 'light');
  } else {
    applyThemeClass('dark');
  }
}

const RAW_SELECTED_TOAST_TEXT = '已全选，请按 ⌘C / Ctrl+C 复制';
let toastTimer: number | undefined;

function showToast(message: string): void {
  const el = requireElement('#toast', HTMLElement);
  el.textContent = message;
  el.classList.add('visible');
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('visible'), 3200);
}

function dismissRawSelectedToast(): void {
  const el = document.getElementById('toast');
  if (el instanceof HTMLElement && el.textContent === RAW_SELECTED_TOAST_TEXT) {
    el.classList.remove('visible');
    if (toastTimer !== undefined) {
      window.clearTimeout(toastTimer);
      toastTimer = undefined;
    }
  }
}

function isSeatEditableField(value: string | undefined): value is SeatEditableField {
  return value === 'displayName' || value === 'agent' || value === 'role';
}

function isRolePresetSelection(value: string | undefined): value is RolePresetSelection {
  return (
    value === 'general' ||
    value === 'architect' ||
    value === 'engineer' ||
    value === 'reviewer' ||
    value === 'ops' ||
    value === 'custom'
  );
}

function focusSelector(selector: string): void {
  const el = document.querySelector(selector);
  if (el instanceof HTMLElement) {
    el.focus();
  }
}

function isDecisionPackageViewMode(value: string | undefined): value is DecisionPackageViewMode {
  return value === 'read' || value === 'raw-md' || value === 'raw-json';
}

function mountPluginPanel(): void {
  const bridge = detectOrcaHostBridge(window);
  syncInitialTheme(bridge !== null);

  const disposables: OrcaDisposable[] = [];
  if (bridge?.on) {
    disposables.push(
      bridge.on('theme', (payload) => {
        if (payload && (payload.colorScheme === 'dark' || payload.colorScheme === 'light')) {
          applyThemeClass(payload.colorScheme);
        }
      })
    );
  }

  window.addEventListener('pagehide', () => {
    if (toastTimer !== undefined) {
      window.clearTimeout(toastTimer);
      toastTimer = undefined;
    }
    for (const d of disposables) {
      d.dispose();
    }
    disposables.length = 0;
  });

  const phasePill = requireElement('#panel-phase-pill', HTMLElement);
  const historyBtn = requireElement('[data-action="toggle-history"]', HTMLButtonElement);
  const refreshBtn = requireElement('[data-action="reload"]', HTMLButtonElement);
  const diagBtn = requireElement('[data-action="toggle-diagnostics"]', HTMLButtonElement);
  const panelBody = requireElement('#panel-body', HTMLElement);
  const composerSlot = requireElement('#composer-slot', HTMLElement);
  const footerDot = requireElement('#footer-status-dot', HTMLElement);
  const footerHost = requireElement('#footer-host-text', HTMLElement);
  const footerMeta = requireElement('#footer-meta-text', HTMLElement);

  let bodyEditorScope: string | undefined;
  let composerEditorScope: string | undefined;
  let hoveredBusSeatId: string | null = null;
  let prevReaderOpen = false;
  let prevPackageOpen = false;
  let prevRawSelected = false;
  let savedHistoryScrollTop: number | null = null;
  let pkgLocateFlashTimer: number | undefined;
  let lastAutoScrollKey = '';

  disposables.push({
    dispose() {
      if (pkgLocateFlashTimer !== undefined) {
        window.clearTimeout(pkgLocateFlashTimer);
        pkgLocateFlashTimer = undefined;
      }
    }
  });

  function locatePackageEntry(targetId: string): void {
    const el = document.getElementById(targetId);
    if (!(el instanceof HTMLElement)) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    for (const prev of panelBody.querySelectorAll('.pkg-entry.is-locate-flash')) {
      prev.classList.remove('is-locate-flash');
    }
    el.classList.add('is-locate-flash');
    if (pkgLocateFlashTimer !== undefined) {
      window.clearTimeout(pkgLocateFlashTimer);
    }
    pkgLocateFlashTimer = window.setTimeout(() => {
      el.classList.remove('is-locate-flash');
      pkgLocateFlashTimer = undefined;
    }, 1600);
  }

  function syncHorizontalViewportFocus(scrollKey: string): void {
    const stepper = panelBody.querySelector('.round-stepper');
    if (stepper instanceof HTMLElement && stepper.scrollWidth > stepper.clientWidth) {
      const activeStep = stepper.querySelector('.step-btn[aria-current="step"]');
      if (activeStep instanceof HTMLElement) {
        stepper.scrollLeft = Math.max(
          0,
          activeStep.offsetLeft - (stepper.clientWidth - activeStep.offsetWidth) / 2
        );
      }
    }
    const matrixScroll = panelBody.querySelector('.matrix-scroll');
    if (matrixScroll instanceof HTMLElement && matrixScroll.scrollWidth > matrixScroll.clientWidth) {
      const activeCol =
        matrixScroll.querySelector('.matrix-col-head.is-active') ??
        matrixScroll.querySelector('.matrix-col-head:last-of-type');
      if (activeCol instanceof HTMLElement) {
        matrixScroll.scrollLeft = Math.max(
          0,
          activeCol.offsetLeft + activeCol.offsetWidth - matrixScroll.clientWidth + 8
        );
      }
    }
    lastAutoScrollKey = scrollKey;
  }

  function scheduleVisualPostLayout(scrollKey: string, runBusWires: boolean): void {
    const run = (): void => {
      if (runBusWires) {
        layoutBusWiresInContainer(panelBody, hoveredBusSeatId);
      }
      if (scrollKey !== lastAutoScrollKey) {
        syncHorizontalViewportFocus(scrollKey);
      }
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(run);
    } else {
      run();
    }
  }

  function renderFull(state: Readonly<PluginPanelState>): void {
    const prevScroll = panelBody.scrollTop;
    const preservedOpenFolds = new Set<string>();
    for (const fold of panelBody.querySelectorAll('details[data-fold-id][open]')) {
      const foldId = fold.getAttribute('data-fold-id');
      if (foldId) {
        preservedOpenFolds.add(foldId);
      }
    }
    const view = renderPluginPanelView(state);
    phasePill.textContent = view.phasePillText;
    phasePill.className = view.phasePillClass;
    historyBtn.disabled = view.historyDisabled;
    historyBtn.setAttribute('aria-expanded', String(view.historyActive));
    historyBtn.classList.toggle('is-active', view.historyActive);
    refreshBtn.disabled = view.refreshDisabled;
    diagBtn.setAttribute('aria-expanded', String(view.diagnosticsOpen));
    diagBtn.classList.toggle('is-active', view.diagnosticsOpen);
    const nextBody = document.createElement('div');
    nextBody.innerHTML = view.bodyHtml;
    const nextComposer = document.createElement('div');
    nextComposer.innerHTML = view.composerHtml;
    bodyEditorScope = updatePanelEditingRegion(panelBody, nextBody, state, bodyEditorScope);
    composerEditorScope = updatePanelEditingRegion(composerSlot, nextComposer, state, composerEditorScope);
    for (const foldId of preservedOpenFolds) {
      const fold = panelBody.querySelector(`details[data-fold-id="${CSS.escape(foldId)}"]`);
      if (fold instanceof HTMLDetailsElement && !fold.open) {
        fold.open = true;
      }
    }
    footerDot.className = view.footerDotClass;
    footerHost.textContent = view.footerHostText;
    footerMeta.textContent = view.footerMetaText;

    const packageNowOpen = Boolean(
      state.viewMode === 'history' &&
        state.decisionPackageOpen &&
        state.selectedHistoryDetail !== null &&
        state.selectedHistoryDetail.closedAt !== null
    );
    const readerNowOpen = Boolean(
      state.viewMode === 'history' ? state.historyReaderStatementId : state.readerStatementId
    );
    if (packageNowOpen && !prevPackageOpen) {
      savedHistoryScrollTop = prevScroll;
      panelBody.scrollTop = 0;
    } else if (!packageNowOpen && prevPackageOpen) {
      panelBody.scrollTop = savedHistoryScrollTop ?? 0;
      savedHistoryScrollTop = null;
    } else if (readerNowOpen && !prevReaderOpen) {
      panelBody.scrollTop = 0;
    } else {
      panelBody.scrollTop = prevScroll;
    }
    if (prevRawSelected && !state.decisionPackageRawSelected) {
      dismissRawSelectedToast();
    }
    prevRawSelected = state.decisionPackageRawSelected;
    prevPackageOpen = packageNowOpen;
    prevReaderOpen = readerNowOpen;

    if (!readerNowOpen && !packageNowOpen) {
      const activeVisualMode = state.visualMode;
      const activeMeetingId =
        state.viewMode === 'history'
          ? state.selectedHistoryMeetingId ?? ''
          : state.panel?.state === 'meeting'
            ? state.panel.meetingId
            : '';
      const activeRoundKey =
        state.viewMode === 'history'
          ? state.historySelectedRoundKey ?? state.historyMeetingTab
          : state.selectedRoundKey ?? state.meetingTab;
      const scrollKey = `${state.viewMode}:${activeMeetingId}:${activeVisualMode}:${activeRoundKey}`;
      scheduleVisualPostLayout(scrollKey, activeVisualMode === 'bus');
    }
  }

  function patchInlineControls(state: Readonly<PluginPanelState>, editedFieldKey?: string): void {
    syncPanelInlineControls(document, state, editedFieldKey);
  }

  let lastEditedFieldKey: string | undefined;

  const controller = createPluginPanelController(
    bridge,
    (state, structural) => {
      if (structural) {
        renderFull(state);
      } else {
        patchInlineControls(state, lastEditedFieldKey);
      }
      lastEditedFieldKey = undefined;
    }
  );

  if (bridge) {
    disposables.push(controller.subscribeEvents());
  }

  if (typeof ResizeObserver !== 'undefined') {
    const busResizeObserver = new ResizeObserver(() => {
      if (controller.getState().visualMode === 'bus') {
        layoutBusWiresInContainer(panelBody, hoveredBusSeatId);
      }
    });
    busResizeObserver.observe(panelBody);
    disposables.push({
      dispose() {
        busResizeObserver.disconnect();
      }
    });
  }

  panelBody.addEventListener('pointerover', (event: PointerEvent) => {
    if (!(event.target instanceof Element)) return;
    const seatBtn = event.target.closest<HTMLElement>('[data-hover-seat]');
    if (seatBtn) {
      const seatId = seatBtn.dataset.hoverSeat ?? null;
      if (hoveredBusSeatId !== seatId) {
        hoveredBusSeatId = seatId;
        syncBusFocusInContainer(panelBody, hoveredBusSeatId);
      }
    }
    const tile = event.target.closest<HTMLElement>('[data-inspect]');
    if (tile) {
      const bar = panelBody.querySelector('#refra-matrix-inspect');
      if (bar) {
        bar.textContent = tile.dataset.inspect ?? '';
      }
    }
  });

  panelBody.addEventListener('pointerout', (event: PointerEvent) => {
    if (!(event.target instanceof Element)) return;
    const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    const seatBtn = event.target.closest<HTMLElement>('[data-hover-seat]');
    if (seatBtn && (!related || !seatBtn.contains(related))) {
      if (hoveredBusSeatId !== null) {
        hoveredBusSeatId = null;
        syncBusFocusInContainer(panelBody, null);
      }
    }
    const tile = event.target.closest<HTMLElement>('[data-inspect]');
    if (tile && (!related || !tile.contains(related))) {
      const bar = panelBody.querySelector<HTMLElement>('#refra-matrix-inspect');
      if (bar) {
        bar.innerHTML = bar.dataset.default ?? '';
      }
    }
  });

  const statementLocator = createStatementLocator({
    locateStatement: (statementId) => controller.locateStatement(statementId),
    getActiveHighlightId: () => {
      const st = controller.getState();
      return st.viewMode === 'history'
        ? st.historyHighlightedStatementId
        : st.highlightedStatementId;
    },
    clearHighlight: () => controller.clearHighlight(),
    findTargetElement: (statementId) => {
      const targetEl =
        document.getElementById(`stmt-${statementId}`) ??
        panelBody.querySelector('.located-statement-box');
      return targetEl instanceof HTMLElement ? targetEl : null;
    },
    scheduler: {
      setTimeout: (cb, ms) => window.setTimeout(cb, ms),
      clearTimeout: (handle) => window.clearTimeout(handle)
    }
  });
  disposables.push(statementLocator);

  document.addEventListener('click', (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const btn = event.target.closest('button');
    if (!(btn instanceof HTMLButtonElement) || btn.disabled) return;

    switch (btn.dataset.action) {
      case 'toggle-history':
        void controller.toggleHistory();
        break;
      case 'toggle-history-drawer':
        controller.toggleHistoryDrawer();
        break;
      case 'open-recent-history':
        void controller.openRecentHistory();
        break;
      case 'return-to-current':
      case 'return-to-setup':
        controller.returnToCurrent();
        break;
      case 'reload-history':
        void controller.reloadHistoryList();
        break;
      case 'load-more-history':
        void controller.loadMoreHistory();
        break;
      case 'select-history-meeting': {
        const idx = Number(btn.dataset.historyIndex);
        const target = Number.isInteger(idx) ? controller.getState().historyItems[idx] : undefined;
        if (target) {
          void controller.selectHistoryMeeting(target.meetingId);
        }
        break;
      }
      case 'reload-selected-history':
        void controller.reloadSelectedHistory();
        break;
      case 'open-decision-package':
        hoveredBusSeatId = null;
        void controller.openDecisionPackage();
        break;
      case 'close-decision-package':
        controller.closeDecisionPackage();
        break;
      case 'reload-decision-package':
        void controller.reloadDecisionPackage();
        break;
      case 'toggle-decision-package-toc':
        controller.toggleDecisionPackageToc();
        break;
      case 'jump-decision-package-chapter': {
        const targetId = btn.dataset.target;
        controller.toggleDecisionPackageToc(false);
        if (targetId) {
          const targetEl = document.getElementById(targetId);
          if (targetEl instanceof HTMLElement) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
        break;
      }
      case 'locate-decision-package-entry': {
        const targetId = btn.dataset.target;
        if (targetId) {
          locatePackageEntry(targetId);
        }
        break;
      }
      case 'set-decision-package-view': {
        const mode = btn.dataset.mode;
        if (isDecisionPackageViewMode(mode)) {
          controller.setDecisionPackageViewMode(mode);
          panelBody.scrollTop = 0;
        }
        break;
      }
      case 'select-decision-package-raw': {
        const curMode = controller.getState().decisionPackageViewMode;
        if (curMode !== 'raw-md' && curMode !== 'raw-json') {
          controller.setDecisionPackageViewMode('raw-md');
        }
        controller.setDecisionPackageRawSelected(true);
        const ta = document.getElementById('pkg-raw-textarea');
        if (ta instanceof HTMLTextAreaElement) {
          selectDecisionPackageRawElement(ta);
          ta.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          showToast(RAW_SELECTED_TOAST_TEXT);
        }
        break;
      }
      case 'reload':
        void controller.reload();
        break;
      case 'reload-catalog':
        void controller.reloadCatalog();
        break;
      case 'reload-statements':
        void controller.reloadStatements();
        break;
      case 'load-more-statements':
        void controller.loadMoreStatements();
        break;
      case 'switch-meeting-tab': {
        const nextTab = btn.dataset.meetingTab;
        if (nextTab === 'discussion' || nextTab === 'conclusion') {
          controller.setMeetingTab(nextTab);
          focusSelector(`#tab-${nextTab}`);
        }
        break;
      }
      case 'select-round-step': {
        const roundKey = btn.dataset.roundKey;
        if (roundKey) {
          hoveredBusSeatId = null;
          controller.selectRoundStep(roundKey);
        }
        break;
      }
      case 'set-visual-mode': {
        const mode = btn.dataset.visualMode;
        if (mode === 'bus' || mode === 'matrix') {
          hoveredBusSeatId = null;
          controller.setVisualMode(mode);
        }
        break;
      }
      case 'replay-charge':
        controller.replayCharge();
        break;
      case 'toggle-seat-filter': {
        const seatId = btn.dataset.seatId;
        if (seatId) {
          controller.toggleSeatFilter(seatId);
        }
        break;
      }
      case 'clear-seat-filter':
        controller.clearSeatFilter();
        break;
      case 'set-stance-filter': {
        const filter = btn.dataset.stanceFilter;
        if (filter === 'all' || filter === 'diverged' || filter === 'endorse') {
          controller.setStanceFilter(filter);
        }
        break;
      }
      case 'toggle-candidate-expanded':
        controller.toggleCandidateExpanded();
        break;
      case 'open-reader': {
        const statementId = btn.dataset.statementId;
        const roundKey = btn.dataset.roundKey;
        if (statementId) {
          hoveredBusSeatId = null;
          void controller.openStatementReader(statementId, roundKey).then(() => {
            panelBody.scrollTop = 0;
          });
        }
        break;
      }
      case 'close-reader':
        controller.closeStatementReader();
        break;
      case 'step-reader': {
        const delta = Number(btn.dataset.delta);
        if (Number.isInteger(delta) && delta !== 0) {
          void controller.stepStatementReader(delta).then(() => {
            panelBody.scrollTop = 0;
          });
        }
        break;
      }
      case 'locate-statement': {
        const statementId = btn.dataset.statementId;
        if (statementId) {
          void statementLocator.locate(statementId);
        }
        break;
      }
      case 'dismiss-located-statement':
        controller.dismissLocatedStatement();
        break;
      case 'ask-followup': {
        const statementId = btn.dataset.statementId;
        if (statementId) {
          void controller.openFollowupComposer(statementId).then(() => {
            focusSelector('#followup-question-input');
          });
        }
        break;
      }
      case 'collapse-followup': {
        const refId = controller.getState().followupDraft?.scope.referenceStatementId;
        controller.collapseFollowupComposer();
        if (document.getElementById('followup-draft-restore')) {
          focusSelector('#followup-draft-restore [data-action="resume-followup-draft"]');
        } else if (refId) {
          focusSelector(`[data-action="ask-followup"][data-statement-id="${CSS.escape(refId)}"]`);
        }
        break;
      }
      case 'cancel-followup': {
        const refId = controller.getState().followupDraft?.scope.referenceStatementId;
        controller.cancelFollowupComposer();
        if (refId) {
          focusSelector(`[data-action="ask-followup"][data-statement-id="${CSS.escape(refId)}"]`);
        }
        break;
      }
      case 'resume-followup-draft':
        void controller.resumeFollowupDraft().then(() => {
          focusSelector('#followup-question-input');
        });
        break;
      case 'discard-followup-draft': {
        const refId = controller.getState().followupDraft?.scope.referenceStatementId;
        controller.cancelFollowupComposer();
        if (refId) {
          focusSelector(`[data-action="ask-followup"][data-statement-id="${CSS.escape(refId)}"]`);
        }
        break;
      }
      case 'confirm-switch-followup':
        void controller.confirmSwitchFollowup().then(() => {
          focusSelector('#followup-question-input');
        });
        break;
      case 'cancel-switch-followup':
        controller.cancelSwitchFollowup();
        focusSelector('#followup-question-input');
        break;
      case 'reload-followups':
        void controller.reloadFollowups();
        break;
      case 'load-more-followups':
        void controller.loadMoreFollowups();
        break;
      case 'toggle-statement': {
        const statementId = btn.dataset.statementId;
        if (statementId) {
          const anchor = document.getElementById(`stmt-${statementId}`);
          const beforeTop = anchor ? anchor.getBoundingClientRect().top : null;
          void controller.toggleStatementExpanded(statementId).then(() => {
            const after = document.getElementById(`stmt-${statementId}`);
            if (beforeTop !== null && after) {
              const delta = after.getBoundingClientRect().top - beforeTop;
              if (Math.abs(delta) > 1) {
                panelBody.scrollTop += delta;
              }
            }
            const toggleBtn = document.querySelector(
              `[data-action="toggle-statement"][data-statement-id="${CSS.escape(statementId)}"]`
            );
            if (toggleBtn instanceof HTMLElement) {
              toggleBtn.focus({ preventScroll: true });
            }
          });
        }
        break;
      }
      case 'load-statement-more': {
        const statementId = btn.dataset.statementId;
        if (statementId) {
          const anchor = document.getElementById(`stmt-${statementId}`);
          const beforeTop = anchor ? anchor.getBoundingClientRect().top : null;
          void controller.loadStatementMoreText(statementId).then(() => {
            const after = document.getElementById(`stmt-${statementId}`);
            if (beforeTop !== null && after) {
              const delta = after.getBoundingClientRect().top - beforeTop;
              if (Math.abs(delta) > 1) {
                panelBody.scrollTop += delta;
              }
            }
          });
        }
        break;
      }
      case 'toggle-diagnostics':
        controller.toggleDiagnostics();
        break;
      case 'integration-plan-install':
        void controller.planInstallIntegration().then((ok) => {
          if (ok) {
            focusSelector('#integration-confirm-install-btn, #integration-install-plan button');
          } else {
            focusSelector('#integration-error-banner button');
          }
        });
        break;
      case 'integration-apply-install':
        void controller.applyInstallIntegration().then((ok) => {
          if (ok) {
            showToast('Refra 应用级接入已启用');
          } else {
            focusSelector('#integration-error-banner button');
          }
        });
        break;
      case 'integration-plan-remove':
        void controller.planRemoveIntegration().then((ok) => {
          if (ok) {
            focusSelector('#integration-confirm-remove-btn, #integration-remove-plan button');
          } else {
            focusSelector('#integration-remove-error button');
          }
        });
        break;
      case 'integration-apply-remove':
        void controller.applyRemoveIntegration().then((ok) => {
          if (ok) {
            showToast('已移除并停用应用级接入');
            focusSelector('#integration-removal-receipt button, #integration-enable-btn');
          } else {
            focusSelector('#integration-remove-error button');
          }
        });
        break;
      case 'integration-cancel-plan': {
        const wasRemove = controller.getState().integration.pendingPlan?.operation === 'remove';
        controller.cancelIntegrationPlan();
        focusSelector(wasRemove ? '#integration-plan-remove-btn' : '#integration-enable-btn');
        break;
      }
      case 'integration-dismiss-removal':
        controller.dismissIntegrationRemoval();
        focusSelector('#integration-enable-btn');
        break;
      case 'integration-toggle-full-paths':
        controller.toggleIntegrationFullPaths();
        focusSelector('[data-action="integration-toggle-full-paths"]');
        break;
      case 'toggle-agent-picker':
        controller.toggleAgentPicker();
        if (controller.getState().agentPickerOpen) {
          focusSelector('#agent-picker .agent-option-btn, #agent-picker [data-action="reload-catalog"]');
        }
        break;
      case 'close-agent-picker':
        controller.toggleAgentPicker(false);
        focusSelector('[data-action="toggle-agent-picker"]');
        break;
      case 'select-followup-target': {
        const seatId = btn.dataset.seatId;
        if (seatId) {
          void controller.setFollowupTargetSeat(seatId);
        }
        break;
      }
      case 'set-max-rounds': {
        const raw = btn.dataset.rounds;
        if (raw) {
          lastEditedFieldKey = 'maxDiscussionRounds';
          controller.setMaxDiscussionRounds(raw);
        }
        break;
      }
      case 'step-max-rounds': {
        const delta = Number(btn.dataset.delta);
        if (Number.isInteger(delta) && delta !== 0) {
          const current = controller.getState().draft.maxDiscussionRounds ?? 3;
          const next = Math.max(1, Math.min(10, current + delta));
          lastEditedFieldKey = 'maxDiscussionRounds';
          controller.setMaxDiscussionRounds(String(next));
        }
        break;
      }
      case 'pick-agent': {
        const agentId = btn.dataset.agentId;
        if (agentId) {
          const added = controller.addSeatFromAgent(agentId);
          if (added) {
            showToast(`已添加席位：${added.displayName}`);
            if (controller.getState().agentPickerOpen) {
              focusSelector(`#agent-picker [data-agent-id="${CSS.escape(agentId)}"]`);
            } else {
              focusSelector(
                `[data-seat-id="${CSS.escape(added.seatId)}"] [data-action="toggle-seat-editor"]`
              );
            }
          }
        }
        break;
      }
      case 'toggle-seat-editor': {
        const seatId = btn.dataset.seatId;
        if (seatId) {
          const wasExpanded = controller.getState().expandedSeatId === seatId;
          controller.toggleSeatEditor(seatId);
          if (!wasExpanded) {
            focusSelector(
              `[data-seat-editor="${CSS.escape(seatId)}"] [data-seat-field="displayName"]`
            );
          } else {
            focusSelector(
              `[data-seat-id="${CSS.escape(seatId)}"] [data-action="toggle-seat-editor"]`
            );
          }
        }
        break;
      }
      case 'select-role-preset': {
        const idx = Number(btn.dataset.seatIndex);
        const presetId = btn.dataset.presetId;
        if (Number.isInteger(idx) && isRolePresetSelection(presetId)) {
          controller.selectSeatRolePreset(idx, presetId);
          if (presetId === 'custom') {
            focusSelector(`[data-seat-index="${idx}"][data-seat-field="role"]`);
          }
        }
        break;
      }
      case 'remove-seat': {
        const idx = Number(btn.dataset.seatIndex);
        if (Number.isInteger(idx)) {
          controller.removeSeat(idx);
          showToast('已从草稿移除席位，可点击“还原”恢复。');
        }
        break;
      }
      case 'discard-edits':
        controller.discardLocalEdits();
        showToast('已还原为上次保存的配置。');
        break;
      default:
        break;
    }
  });

  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      const pendingPlan = controller.getState().integration.pendingPlan;
      const integrationBusy = controller.getState().integration.busy;
      if (pendingPlan && integrationBusy !== 'applying' && integrationBusy !== 'removing') {
        event.preventDefault();
        const wasRemove = pendingPlan.operation === 'remove';
        controller.cancelIntegrationPlan();
        focusSelector(wasRemove ? '#integration-plan-remove-btn' : '#integration-enable-btn');
        return;
      }
      if (controller.getState().agentPickerOpen) {
        event.preventDefault();
        controller.toggleAgentPicker(false);
        focusSelector('[data-action="toggle-agent-picker"]');
        return;
      }
      const draft = controller.getState().followupDraft;
      if (draft?.open && !draft.submitting) {
        event.preventDefault();
        const refId = draft.scope.referenceStatementId;
        controller.collapseFollowupComposer();
        if (document.getElementById('followup-draft-restore')) {
          focusSelector('#followup-draft-restore [data-action="resume-followup-draft"]');
        } else {
          focusSelector(`[data-action="ask-followup"][data-statement-id="${CSS.escape(refId)}"]`);
        }
        return;
      }
      const st = controller.getState();
      if (st.viewMode === 'history' && st.decisionPackageOpen) {
        event.preventDefault();
        if (st.decisionPackageTocOpen) {
          controller.toggleDecisionPackageToc(false);
        } else if (st.decisionPackageViewMode !== 'read') {
          controller.setDecisionPackageViewMode('read');
          panelBody.scrollTop = 0;
        } else {
          controller.closeDecisionPackage();
        }
        return;
      }
      const activeReaderId =
        st.viewMode === 'history' ? st.historyReaderStatementId : st.readerStatementId;
      if (activeReaderId) {
        event.preventDefault();
        controller.closeStatementReader();
        return;
      }
    }
    if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      !(
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
    ) {
      const st = controller.getState();
      if (st.viewMode === 'history' && st.decisionPackageOpen) {
        return;
      }
      const activeReaderId =
        st.viewMode === 'history' ? st.historyReaderStatementId : st.readerStatementId;
      if (activeReaderId) {
        event.preventDefault();
        void controller.stepStatementReader(event.key === 'ArrowLeft' ? -1 : 1).then(() => {
          panelBody.scrollTop = 0;
        });
        return;
      }
    }
    if (
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey) &&
      event.target instanceof HTMLTextAreaElement &&
      event.target.id === 'followup-question-input'
    ) {
      event.preventDefault();
      void controller.submitFollowup();
    }
  });

  document.addEventListener('input', (event: Event) => {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement && target.id === 'config-topic') {
      lastEditedFieldKey = 'topic';
      controller.setTopic(target.value);
      return;
    }
    if (target instanceof HTMLTextAreaElement && target.id === 'config-constraints') {
      lastEditedFieldKey = 'constraints';
      controller.setConstraints(target.value);
      return;
    }
    if (target instanceof HTMLTextAreaElement && target.id === 'followup-question-input') {
      lastEditedFieldKey = 'followupQuestion';
      controller.setFollowupQuestion(target.value);
      return;
    }
    if (target instanceof HTMLInputElement && target.id === 'config-max-rounds') {
      lastEditedFieldKey = 'maxDiscussionRounds';
      controller.setMaxDiscussionRounds(target.value);
      return;
    }
    if (
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
      target.dataset.seatIndex !== undefined &&
      isSeatEditableField(target.dataset.seatField)
    ) {
      const idx = Number(target.dataset.seatIndex);
      if (Number.isInteger(idx)) {
        lastEditedFieldKey = `seats[${idx}].${target.dataset.seatField}`;
        controller.setSeatField(idx, target.dataset.seatField, target.value);
      }
    }
  });

  document.addEventListener('change', (event: Event) => {
    const target = event.target;
    if (
      target instanceof HTMLSelectElement &&
      target.dataset.seatIndex !== undefined &&
      target.dataset.seatField === 'agent'
    ) {
      const idx = Number(target.dataset.seatIndex);
      if (Number.isInteger(idx)) {
        controller.setSeatField(idx, 'agent', target.value);
      }
    }
  });

  document.addEventListener('submit', (event: SubmitEvent) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === 'followup-form') {
      event.preventDefault();
      void controller.submitFollowup();
      return;
    }
    if (form.id !== 'config-form') return;
    event.preventDefault();
    void controller.save().then((ok) => {
      if (ok) {
        showToast('已保存');
      } else {
        document.getElementById('save-error-banner')?.scrollIntoView({ block: 'nearest' });
      }
    });
  });

  renderFull(controller.getState());
  if (bridge) {
    void controller.load();
  }
}

mountPluginPanel();
