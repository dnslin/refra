// 正式 Refra 插件「内联 DOM 同步与引用定位交互」无启动副作用 UI 模块。
// 仅对 PluginPanelState 做 type import，复用 plugin-roles 角色摘要，不含 CSS 或自动挂载逻辑。

import type { FieldError } from './shared/plugin-contract.ts';
import type { PluginPanelState } from './plugin-panel.ts';
import { formatSeatRoleSummary } from './plugin-roles.ts';

export interface InlinePatchElement {
  readonly id: string;
  textContent: string | null;
  innerHTML: string;
  disabled?: boolean;
  value?: string;
  getAttribute?(name: string): string | null;
  readonly classList: {
    remove(token: string): void;
    toggle(token: string, force?: boolean): boolean;
  };
  setAttribute(name: string, value: string): void;
  remove(): void;
}

export interface InlinePatchDocument {
  getElementById(id: string): InlinePatchElement | null;
  querySelector(selector: string): InlinePatchElement | null;
  querySelectorAll(selector: string): Iterable<InlinePatchElement>;
}

function escapeCssSelectorValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

function normalizeFieldKey(field: string): string {
  return field.replace(/\.(\d+)\./g, '[$1].').replace(/\.(\d+)$/g, '[$1]');
}

function hasSeatFieldErrors(fields: readonly FieldError[] | undefined, idx: number): boolean {
  if (!fields || fields.length === 0) return false;
  const prefix = `seats[${idx}].`;
  for (const item of fields) {
    const key = normalizeFieldKey(item.field);
    if (key === `${prefix}displayName` || key === `${prefix}agent` || key === `${prefix}role`) {
      return true;
    }
  }
  return false;
}

/** Refresh display branches without detaching forms or matching raw package controls. */
export function updatePanelEditingRegion(
  current: Element,
  next: Element,
  state: Readonly<PluginPanelState>,
  previousScope?: string
): string {
  const isDecisionPackageRaw =
    current.id !== 'composer-slot' &&
    state.viewMode === 'history' &&
    state.decisionPackageOpen &&
    state.decisionPackageStatus === 'ready' &&
    state.decisionPackageResult !== null &&
    (state.decisionPackageViewMode === 'raw-md' || state.decisionPackageViewMode === 'raw-json');

  const scope = isDecisionPackageRaw
    ? JSON.stringify([
        'decision-package-raw',
        state.configProject?.hostId,
        state.configProject?.projectId,
        state.configProject?.workspaceId,
        state.selectedHistoryMeetingId,
        state.decisionPackageMeetingId,
        state.decisionPackageResult!.package.meeting.meetingId,
        state.decisionPackageResult!.package.readAt,
        state.decisionPackageViewMode
      ])
    : JSON.stringify([
        state.configProject?.hostId,
        state.configProject?.projectId,
        state.configProject?.workspaceId,
        state.viewMode,
        state.panel?.state === 'meeting' ? state.panel.meetingId : null,
        ...(current.id === 'composer-slot' ? [state.followupDraft?.scope, state.followupDraft?.requestId] : [])
      ]);
  const retained = new Map<Node, Element>([[next, current]]);
  const keepPath = (oldElement: Element, newElement: Element): void => {
    let oldPart: Element | null = oldElement;
    let newPart: Element | null = newElement;
    while (oldPart && newPart && oldPart !== current && newPart !== next) {
      if (oldPart.tagName !== newPart.tagName) break;
      retained.set(newPart, oldPart);
      oldPart = oldPart.parentElement;
      newPart = newPart.parentElement;
    }
  };
  if (previousScope === scope) {
    if (isDecisionPackageRaw) {
      const currentRaw = current.querySelector('#pkg-raw-textarea');
      const nextRaw = next.querySelector('#pkg-raw-textarea');
      if (
        currentRaw &&
        nextRaw &&
        currentRaw.tagName === 'TEXTAREA' &&
        nextRaw.tagName === 'TEXTAREA' &&
        (currentRaw as HTMLTextAreaElement).value === (nextRaw as HTMLTextAreaElement).value
      ) {
        keepPath(currentRaw, nextRaw);
      }
    }
    for (const nextForm of next.querySelectorAll('#config-form, #followup-form')) {
      const currentForm = current.querySelector(`#${nextForm.id}`);
      if (!currentForm) continue;

      const controlKey = (control: Element): string => JSON.stringify([
        control.tagName,
        control.closest('[data-seat-id]')?.getAttribute('data-seat-id'),
        control.getAttribute('data-seat-field') ?? (control.id || control.getAttribute('name'))
      ]);
      const controls = new Map(
        Array.from(currentForm.querySelectorAll('input, textarea, select'), (control) => [controlKey(control), control])
      );
      keepPath(currentForm, nextForm);
      for (const nextControl of nextForm.querySelectorAll('input, textarea, select')) {
        const oldControl = controls.get(controlKey(nextControl));
        if (oldControl) keepPath(oldControl, nextControl);
      }
    }
  }

  const update = (oldElement: Element, newElement: Element): void => {
    if (oldElement !== current) {
      for (const attr of Array.from(oldElement.attributes)) {
        // Never briefly hide a live editor inside an already-open disclosure.
        if (attr.name === 'open' && oldElement.tagName === 'DETAILS') continue;
        if (!newElement.hasAttribute(attr.name)) oldElement.removeAttribute(attr.name);
      }
      for (const attr of newElement.attributes) {
        if (oldElement.getAttribute(attr.name) !== attr.value) oldElement.setAttribute(attr.name, attr.value);
      }
    }
    const isControl = oldElement.matches('input, textarea, select');
    const value = isControl ? (newElement as HTMLInputElement).value : undefined;
    if (!oldElement.matches('input, textarea')) {
      const children = Array.from(newElement.childNodes);
      const keptChildren = new Set(children.map((child) => retained.get(child)));
      for (const child of Array.from(oldElement.childNodes)) {
        if (!keptChildren.has(child as Element)) oldElement.removeChild(child);
      }
      let cursor = oldElement.firstChild;
      for (const child of children) {
        const kept = retained.get(child);
        if (kept) {
          if (kept !== cursor) oldElement.insertBefore(kept, cursor);
          update(kept, child as Element);
          cursor = kept.nextSibling;
        } else {
          oldElement.insertBefore(child, cursor);
        }
      }
    }
    // Equal values are deliberately not assigned: selection and active IME composition stay untouched.
    if (isControl) {
      const oldControl = oldElement as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      if (oldControl.value !== value) oldControl.value = value!;
    }
  };
  update(current, next);
  return scope;
}

export function syncPanelInlineControls(
  doc: InlinePatchDocument,
  state: Readonly<PluginPanelState>,
  editedFieldKey?: string
): void {
  const activeHighlightId =
    state.viewMode === 'history'
      ? state.historyHighlightedStatementId
      : state.highlightedStatementId;
  const expectedHighlightElId = activeHighlightId ? `stmt-${activeHighlightId}` : null;
  for (const el of doc.querySelectorAll('#panel-body .is-highlighted')) {
    if (el.id !== expectedHighlightElId) {
      el.classList.remove('is-highlighted');
    }
  }

  const dirtyEl = doc.getElementById('dirty-indicator');
  if (dirtyEl) {
    dirtyEl.textContent = state.dirty
      ? '未保存更改'
      : state.savedConfiguration !== null
        ? '已保存'
        : '尚未保存';
    dirtyEl.classList.toggle('is-dirty', state.dirty);
  }

  const discardBtn = doc.querySelector('[data-action="discard-edits"]');
  if (discardBtn && 'disabled' in discardBtn) {
    discardBtn.disabled = !state.dirty || state.saveStatus === 'saving';
  }

  const followupDraft = state.followupDraft;
  if (followupDraft) {
    const payloadLocked = followupDraft.submitting || !!followupDraft.submitError?.retrySameRequest;
    const question = doc.getElementById('followup-question-input');
    if (question) {
      question.disabled = payloadLocked || !!(state.followupTargetCapability && !state.followupTargetCapability.enabled);
    }
    for (const target of doc.querySelectorAll('[data-action="select-followup-target"]')) {
      target.disabled = payloadLocked;
    }
  }

  if (editedFieldKey) {
    const escapedKey = escapeCssSelectorValue(editedFieldKey);
    const slot = doc.querySelector(`[data-error-for="${escapedKey}"]`);
    if (slot) {
      slot.innerHTML = '';
    }
    const inputEl = doc.querySelector(`[name="${escapedKey}"]`);
    if (inputEl) {
      inputEl.classList.remove('is-invalid');
      inputEl.setAttribute('aria-invalid', 'false');
    }

    if (editedFieldKey === 'followupQuestion') {
      const submitBtn = doc.getElementById('followup-submit-btn');
      if (submitBtn && 'disabled' in submitBtn) {
        const draft = state.followupDraft;
        const capDisabled = !draft?.submitError?.retrySameRequest &&
          state.followupTargetCapability && !state.followupTargetCapability.enabled;
        submitBtn.disabled =
          !draft ||
          draft.submitting ||
          Boolean(capDisabled) ||
          draft.targetSeatId.length === 0 ||
          draft.question.trim().length === 0;
      }
      return;
    }

    if (editedFieldKey === 'maxDiscussionRounds') {
      const summaryEl = doc.getElementById('discussion-rounds-summary');
      const roundInput = doc.getElementById('config-max-rounds');
      const effectiveRounds = state.maxRoundsError ? null : (state.draft.maxDiscussionRounds ?? 3);
      if (summaryEl) {
        summaryEl.textContent =
          effectiveRounds === null ? '需修正' : `最多 ${effectiveRounds} 轮`;
        summaryEl.classList.toggle('is-invalid', Boolean(state.maxRoundsError));
      }
      if (slot) {
        slot.textContent = state.maxRoundsError ?? '';
        slot.classList.toggle('has-error', Boolean(state.maxRoundsError));
      }
      if (roundInput) {
        if ('value' in roundInput && roundInput.value !== state.maxRoundsInput) {
          roundInput.value = state.maxRoundsInput;
        }
        roundInput.classList.toggle('is-invalid', Boolean(state.maxRoundsError));
        roundInput.setAttribute('aria-invalid', String(Boolean(state.maxRoundsError)));
      }
      for (const presetBtn of doc.querySelectorAll('[data-action="set-max-rounds"]')) {
        const presetRaw = presetBtn.getAttribute?.('data-rounds');
        const isActive = effectiveRounds !== null && presetRaw === String(effectiveRounds);
        presetBtn.classList.toggle('is-active', isActive);
        presetBtn.setAttribute('aria-pressed', String(isActive));
      }
      const isSaving = state.saveStatus === 'saving';
      const decBtn = doc.querySelector('[data-action="step-max-rounds"][data-delta="-1"]');
      if (decBtn && 'disabled' in decBtn) {
        decBtn.disabled = isSaving || (effectiveRounds !== null && effectiveRounds <= 1);
      }
      const incBtn = doc.querySelector('[data-action="step-max-rounds"][data-delta="1"]');
      if (incBtn && 'disabled' in incBtn) {
        incBtn.disabled = isSaving || (effectiveRounds !== null && effectiveRounds >= 10);
      }
    }

    const seatFieldMatch = /^seats\[(\d+)\]\.(displayName|agent|role)$/.exec(editedFieldKey);
    if (seatFieldMatch && seatFieldMatch[1]) {
      const idx = Number(seatFieldMatch[1]);
      const fieldName = seatFieldMatch[2];
      const seat = state.draft.seats[idx];
      if (seat) {
        if (fieldName === 'displayName') {
          const rowNameEl = doc.querySelector(`[data-seat-index="${idx}"] .seat-row-name`);
          if (rowNameEl) {
            const catalogLabel =
              state.availableAgents.find((a) => a.id === seat.agent)?.name ?? seat.agent;
            rowNameEl.textContent = seat.displayName || catalogLabel;
          }
        } else if (fieldName === 'role') {
          const summary = formatSeatRoleSummary(seat.role);
          const roleBadgeEl = doc.querySelector(`[data-seat-index="${idx}"] .seat-role-badge`);
          if (roleBadgeEl) {
            roleBadgeEl.textContent = summary.badgeLabel;
            roleBadgeEl.classList.toggle('is-custom', summary.presetId === 'custom');
          }
          const roleSnippetEl = doc.querySelector(`[data-seat-index="${idx}"] .seat-role-snippet`);
          if (roleSnippetEl) {
            roleSnippetEl.textContent = summary.previewText;
          }
        }
        const seatItemEl = doc.querySelector(`.seat-item[data-seat-index="${idx}"]`);
        if (seatItemEl) {
          seatItemEl.classList.toggle('has-error', hasSeatFieldErrors(state.saveError?.fields, idx));
        }
      }
    }
  }

  if (!state.saveError) {
    doc.getElementById('save-error-banner')?.remove();
  }
}

export interface LocateFocusElement {
  scrollIntoView(options?: ScrollIntoViewOptions): void;
  focus(options?: FocusOptions): void;
}

export interface LocateTimerScheduler<TTimer = number> {
  setTimeout(callback: () => void, delayMs: number): TTimer;
  clearTimeout(handle: TTimer): void;
}

export interface StatementLocatorDeps<TTimer = number> {
  locateStatement(statementId: string): Promise<void>;
  getActiveHighlightId(): string | null;
  clearHighlight(): void;
  findTargetElement(statementId: string): LocateFocusElement | null;
  scheduler: LocateTimerScheduler<TTimer>;
  highlightDurationMs?: number;
}

export interface StatementLocator {
  locate(statementId: string): Promise<void>;
  dispose(): void;
}

export function createStatementLocator<TTimer = number>(
  deps: StatementLocatorDeps<TTimer>
): StatementLocator {
  const durationMs = deps.highlightDurationMs ?? 1800;
  let locateGen = 0;
  let disposed = false;
  let highlightTimer: TTimer | undefined;

  function cancelTimer(): void {
    if (highlightTimer !== undefined) {
      deps.scheduler.clearTimeout(highlightTimer);
      highlightTimer = undefined;
    }
  }

  return {
    async locate(statementId: string): Promise<void> {
      if (disposed || !statementId) return;
      const gen = ++locateGen;
      cancelTimer();
      await deps.locateStatement(statementId);
      if (disposed || gen !== locateGen) return;
      if (deps.getActiveHighlightId() !== statementId) return;
      const targetEl = deps.findTargetElement(statementId);
      if (targetEl) {
        targetEl.scrollIntoView({ block: 'nearest' });
        targetEl.focus({ preventScroll: true });
      }
      cancelTimer();
      highlightTimer = deps.scheduler.setTimeout(() => {
        highlightTimer = undefined;
        if (disposed || gen !== locateGen) return;
        if (deps.getActiveHighlightId() === statementId) {
          deps.clearHighlight();
        }
      }, durationMs);
    },

    dispose(): void {
      disposed = true;
      locateGen += 1;
      cancelTimer();
    }
  };
}
