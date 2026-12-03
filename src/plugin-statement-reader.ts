// 正式 Refra 插件「单篇沉浸阅读层、安全轻量 Markdown 渲染与摘要提炼」纯视图模块。
// 无 DOM 依赖、无 demo 数据，先做完整 HTML 转义再解析轻量 Markdown，杜绝注入风险。

import type { DiscussionStance } from './shared/plugin-contract.ts';
import { formatSeatRoleSummary, resolveAgentIconId } from './plugin-roles.ts';
import { mapDiscussionStance, sliceUtf16Safe } from './plugin-meeting-view.ts';

export interface StatementDigestParts {
  readonly headline: string;
  readonly excerpt: string;
}

export interface StatementReaderViewItem {
  readonly statementId: string;
  readonly seatId: string;
  readonly agentId: string;
  readonly agentLabel: string;
  readonly authorName: string;
  readonly role: string;
  readonly kind: 'proposal' | 'discussion' | 'followup_answer';
  readonly stance?: DiscussionStance;
  readonly candidateRevision?: number;
  readonly roundLabel: string;
  readonly preview: string;
  readonly loadedText: string | null;
  readonly suggestion?: string;
  readonly nextOffset: number | null;
  readonly loadingFullText: boolean;
  readonly textLoadError: string | null;
  readonly followupContextHtml?: string;
  readonly canAskFollowup: boolean;
  readonly targetedForFollowup: boolean;
  readonly highlighted?: boolean;
  readonly followupDisabledNote: string | null;
  readonly pagerIndex: number;
  readonly pagerTotal: number;
  readonly prevStatementId: string | null;
  readonly nextStatementId: string | null;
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

function renderAgentBadge(agentId: string, label: string): string {
  const symbolId = resolveAgentIconId(agentId);
  return `<span class="agent-badge" aria-hidden="true" title="${escapeHtml(label)}"><svg class="agent-icon"><use href="#${symbolId}"/></svg></span>`;
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

interface CodeFenceOpen {
  readonly char: '`' | '~';
  readonly length: number;
  readonly lang: string;
}

function parseCodeFenceOpen(trimmedLine: string): CodeFenceOpen | null {
  const backtick = /^(`{3,})([^`]*)$/.exec(trimmedLine);
  if (backtick && backtick[1]) {
    const info = (backtick[2] ?? '').trim();
    const lang = info ? (info.split(/\s+/, 1)[0] ?? '') : '';
    return { char: '`', length: backtick[1].length, lang };
  }
  const tilde = /^(~{3,})(.*)$/.exec(trimmedLine);
  if (tilde && tilde[1]) {
    const info = (tilde[2] ?? '').trim();
    const lang = info ? (info.split(/\s+/, 1)[0] ?? '') : '';
    return { char: '~', length: tilde[1].length, lang };
  }
  return null;
}

function isCodeFenceClose(
  trimmedLine: string,
  fenceChar: '`' | '~',
  minLength: number
): boolean {
  const match = (fenceChar === '`' ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/).exec(trimmedLine);
  return Boolean(match && match[1] && match[1].length >= minLength);
}

/**
 * 从原始发言文本中提炼干净的 1 行主观点 + 2 行摘要，去除裸露的 Markdown 符号噪音，
 * 让侧栏列表保持轻量呼吸感而非 420 字纯文本墙。
 */
export function extractStatementDigest(raw: string): StatementDigestParts {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { headline: '（暂无正文内容）', excerpt: '' };
  }

  const cleanLines: string[] = [];
  let codeFenceChar: '`' | '~' | null = null;
  let codeFenceLen = 0;
  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim();
    if (codeFenceChar === null) {
      const openFence = parseCodeFenceOpen(trimmed);
      if (openFence) {
        codeFenceChar = openFence.char;
        codeFenceLen = openFence.length;
        continue;
      }
    } else {
      if (isCodeFenceClose(trimmed, codeFenceChar, codeFenceLen)) {
        codeFenceChar = null;
        codeFenceLen = 0;
      }
      continue;
    }
    if (!trimmed) continue;
    const cleaned = stripInlineMarkdown(trimmed);
    if (cleaned) {
      cleanLines.push(cleaned);
    }
  }

  if (cleanLines.length === 0) {
    const fallback = sliceUtf16Safe(normalized.replace(/\s+/g, ' '), 110);
    return {
      headline: fallback.truncated ? `${fallback.preview}…` : fallback.preview,
      excerpt: ''
    };
  }

  // 若首行是很短的通用标题（如“核心判断”“总结”），优先将下一句并入主句或作为主句
  let headlineSource = cleanLines[0]!;
  let restStart = 1;
  if (headlineSource.length <= 14 && cleanLines.length > 1) {
    headlineSource = `${headlineSource}：${cleanLines[1]!}`;
    restStart = 2;
  }

  const headSlice = sliceUtf16Safe(headlineSource, 56);
  const headline = headSlice.truncated ? `${headSlice.preview}…` : headSlice.preview;

  const restJoined =
    (headSlice.truncated ? headlineSource.slice(headSlice.preview.length).trim() : '') +
    (cleanLines.length > restStart
      ? `${headSlice.truncated ? ' ' : ''}${cleanLines.slice(restStart).join(' ')}`
      : '');

  const trimmedRest = restJoined.trim();
  if (!trimmedRest) {
    return { headline, excerpt: '' };
  }
  const excerptSlice = sliceUtf16Safe(trimmedRest, 108);
  return {
    headline,
    excerpt: excerptSlice.truncated ? `${excerptSlice.preview}…` : excerptSlice.preview
  };
}

function formatInlineMarkdown(rawText: string): string {
  const escaped = escapeHtml(rawText);
  // 先拆分行内代码片段，避免代码内部出现 ** 被误解析为加粗
  const segments = escaped.split(/(`[^`]+`)/g);
  return segments
    .map((segment) => {
      if (segment.length >= 2 && segment.startsWith('`') && segment.endsWith('`')) {
        return `<code>${segment.slice(1, -1)}</code>`;
      }
      return segment.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    })
    .join('');
}

/**
 * 安全轻量 Markdown 渲染：仅支持标题、无序/有序列表、引用块、围栏代码块、行内代码与粗体。
 * 所有输入先经 HTML 转义，绝不透传原始 HTML 标签或外链脚本。
 */
export function renderSafeMarkdown(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const parts: string[] = [];
  let codeFenceChar: '`' | '~' | null = null;
  let codeFenceLen = 0;
  let codeLang = '';
  let codeLines: string[] = [];
  let listTag: 'ul' | 'ol' | null = null;
  let paragraphLines: string[] = [];

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return;
    parts.push(`<p>${paragraphLines.map(formatInlineMarkdown).join('<br>')}</p>`);
    paragraphLines = [];
  };

  const closeList = (): void => {
    if (!listTag) return;
    parts.push(`</${listTag}>`);
    listTag = null;
  };

  const flushCodeBlock = (): void => {
    const langBar = codeLang
      ? `<div class="md-code-lang">${escapeHtml(codeLang)}</div>`
      : '';
    parts.push(
      `<div class="md-code-block">${langBar}<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
    );
    codeFenceChar = null;
    codeFenceLen = 0;
    codeLang = '';
    codeLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (codeFenceChar === null) {
      const openFence = parseCodeFenceOpen(trimmed);
      if (openFence) {
        flushParagraph();
        closeList();
        codeFenceChar = openFence.char;
        codeFenceLen = openFence.length;
        codeLang = openFence.lang;
        codeLines = [];
        continue;
      }
    } else {
      if (isCodeFenceClose(trimmed, codeFenceChar, codeFenceLen)) {
        flushCodeBlock();
        continue;
      }
      codeLines.push(line);
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      closeList();
      continue;
    }

    const headingMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (headingMatch && headingMatch[1]) {
      flushParagraph();
      closeList();
      parts.push(`<h3>${formatInlineMarkdown(headingMatch[1])}</h3>`);
      continue;
    }

    if (trimmed.startsWith('>')) {
      flushParagraph();
      closeList();
      const quoteBody = trimmed.replace(/^>\s?/, '');
      parts.push(`<blockquote>${formatInlineMarkdown(quoteBody)}</blockquote>`);
      continue;
    }

    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (ulMatch && ulMatch[1]) {
      flushParagraph();
      if (listTag !== 'ul') {
        closeList();
        parts.push('<ul>');
        listTag = 'ul';
      }
      parts.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch && olMatch[1]) {
      flushParagraph();
      if (listTag !== 'ol') {
        closeList();
        parts.push('<ol>');
        listTag = 'ol';
      }
      parts.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  closeList();
  if (codeFenceChar !== null) {
    flushCodeBlock();
  }

  return parts.join('');
}

export function renderStatementReaderView(item: StatementReaderViewItem): string {
  const roleSummary = formatSeatRoleSummary(item.role);
  const bodyText = item.loadedText !== null ? item.loadedText : item.preview;
  const hasMorePages = item.loadedText !== null && item.nextOffset !== null;

  let stanceBadgeHtml: string;
  let topPillClass = 'status-pill';
  if (item.kind === 'discussion' && item.stance) {
    const info = mapDiscussionStance(item.stance);
    topPillClass = `status-pill ${info.badgeClass}`;
    stanceBadgeHtml = `<span class="stance-pill ${info.badgeClass}">${escapeHtml(info.label)}</span>`;
  } else if (item.kind === 'followup_answer') {
    topPillClass = 'status-pill is-info';
    stanceBadgeHtml = '<span class="stance-pill is-info">定向回答</span>';
  } else {
    stanceBadgeHtml = '<span class="stance-pill">首轮提案</span>';
  }

  const compactRoundMatch = /^交叉讨论\s*·\s*第\s*(\d+)(?:\/\d+)?\s*轮/.exec(item.roundLabel);
  const topRoundText = compactRoundMatch
    ? `R${compactRoundMatch[1]}${item.candidateRevision !== undefined ? ` · 第 ${item.candidateRevision} 版` : ''}`
    : item.roundLabel === '首轮独立提案'
      ? '首轮提案'
      : item.roundLabel;

  const pagerHtml =
    item.pagerTotal > 1
      ? `<div class="reader-pager">
          <button type="button" class="orca-icon-btn" data-action="step-reader" data-delta="-1" title="上一位席位 (←)" aria-label="上一位席位" ${
            item.prevStatementId ? '' : 'disabled'
          }>${renderIcon('chevron-left')}</button>
          <span class="reader-pager-index">${item.pagerIndex + 1}/${item.pagerTotal}</span>
          <button type="button" class="orca-icon-btn" data-action="step-reader" data-delta="1" title="下一位席位 (→)" aria-label="下一位席位" ${
            item.nextStatementId ? '' : 'disabled'
          }>${renderIcon('chevron')}</button>
        </div>`
      : '';

  const suggestionHtml = item.suggestion
    ? `<section class="reader-suggestion-callout">
        <strong>${renderIcon('alert')}<span>修改建议</span></strong>
        <p>${escapeHtml(item.suggestion)}</p>
      </section>`
    : '';

  const loadingHtml =
    item.loadingFullText && item.loadedText === null
      ? '<p class="proposal-loading" role="status">正在读取完整发言…</p>'
      : '';

  const errorHtml = item.textLoadError
    ? `<div class="proposal-inline-error" role="alert">
        <span>${escapeHtml(item.textLoadError)}</span>
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(
          item.statementId
        )}">重试</button>
      </div>`
    : '';

  const morePagesHtml = hasMorePages
    ? `<div class="reader-more-row">
        <button type="button" class="orca-btn orca-btn-outline is-compact" data-action="load-statement-more" data-statement-id="${escapeHtml(
          item.statementId
        )}" ${item.loadingFullText ? 'disabled' : ''}>
          ${renderIcon('refresh')}<span>${item.loadingFullText ? '加载中…' : '加载后续正文'}</span>
        </button>
      </div>`
    : '';

  const askBtnHtml = item.canAskFollowup
    ? `<button type="button" class="orca-btn orca-btn-outline is-compact ${
        item.targetedForFollowup ? 'is-targeted' : ''
      }" data-action="ask-followup" data-statement-id="${escapeHtml(item.statementId)}">
        ${renderIcon('reply')}<span>${item.targetedForFollowup ? '正在引用此发言' : '请成员回应'}</span>
      </button>`
    : item.followupDisabledNote
      ? `<span class="proposal-disabled-note">${escapeHtml(item.followupDisabledNote)}</span>`
      : '';

  return `<section class="statement-reader ${item.highlighted ? 'is-highlighted' : ''}" id="stmt-${escapeHtml(
    item.statementId
  )}" data-statement-id="${escapeHtml(item.statementId)}" data-seat-id="${escapeHtml(
    item.seatId
  )}" data-statement-kind="${item.kind}" aria-label="发言全文阅读" tabindex="-1">
    <div class="reader-topbar">
      <button type="button" class="reader-back-btn" data-action="close-reader">
        ${renderIcon('chevron-left')}<span>返回列表</span>
      </button>
      <span class="${topPillClass} reader-round-pill">${escapeHtml(topRoundText)}</span>
      ${pagerHtml}
    </div>
    <article class="reader-body">
      <header class="reader-author-card">
        <div class="reader-author-left">
          ${renderAgentBadge(item.agentId, item.agentLabel)}
          <div class="reader-author-meta">
            <span class="reader-author-name">${escapeHtml(item.authorName || item.agentLabel)}</span>
            <span class="reader-author-sub">${escapeHtml(roleSummary.badgeLabel)} · ${escapeHtml(item.roundLabel)}</span>
          </div>
        </div>
        ${stanceBadgeHtml}
      </header>
      ${item.followupContextHtml ?? ''}
      ${suggestionHtml}
      ${loadingHtml}
      ${errorHtml}
      <div class="md-content">${renderSafeMarkdown(bodyText)}</div>
      ${morePagesHtml}
    </article>
    <div class="reader-footer">
      <span class="reader-hint">${item.pagerTotal > 1 ? '支持 ← / → 切换席位 · Esc 返回' : '按 Esc 返回列表'}</span>
      ${askBtnHtml}
    </div>
  </section>`;
}
