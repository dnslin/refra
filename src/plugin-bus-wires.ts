// 正式 Refra 插件「左→右扇入充能总线 SVG 导线与悬停聚焦」浏览器端轻量绘制模块。
// 根据实际 DOM 端口位置计算三次贝塞尔曲线，自动适配 2–12 席位与任意 Orca 侧栏宽度；
// 悬停聚焦仅切换类名，不重建 SVG，确保充能光束平滑不断裂。

import type { VisualNodeStateKey } from './plugin-visual-graph.ts';

interface Point2D {
  readonly x: number;
  readonly y: number;
}

function cubicPoint(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number): Point2D {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y
  };
}

function resolveBeamColors(stateKey: VisualNodeStateKey): readonly [string, string] {
  switch (stateKey) {
    case 'endorse':
      return ['var(--status-ok)', 'var(--status-ok-bright)'];
    case 'submitted':
      return ['var(--status-info)', 'var(--status-info-bright)'];
    case 'waiting':
      return ['var(--status-working)', 'var(--status-working-bright)'];
    case 'object':
    case 'attention':
      return ['var(--status-error)', 'var(--status-error-bright)'];
    default:
      return ['var(--muted-foreground)', 'var(--muted-foreground)'];
  }
}

function normalizeWireState(raw: string | null): VisualNodeStateKey {
  switch (raw) {
    case 'endorse':
    case 'object':
    case 'abstain':
    case 'submitted':
    case 'waiting':
    case 'attention':
    case 'pending':
      return raw;
    default:
      return 'empty';
  }
}

export function layoutBusWiresInContainer(
  root: ParentNode,
  focusedSeatId: string | null = null
): void {
  const canvas = root.querySelector('#refra-bus-canvas');
  const svg = root.querySelector('#refra-bus-wires');
  const core = root.querySelector('#refra-hub-core');
  if (!(canvas instanceof HTMLElement) || !(svg instanceof SVGSVGElement) || !(core instanceof HTMLElement)) {
    return;
  }

  const cRect = canvas.getBoundingClientRect();
  if (cRect.width === 0 || cRect.height === 0) return;

  svg.setAttribute('viewBox', `0 0 ${cRect.width.toFixed(1)} ${cRect.height.toFixed(1)}`);

  const nodes = Array.from(canvas.querySelectorAll<HTMLElement>('.bus-seat-node[data-seat-id]'));
  if (nodes.length === 0) {
    svg.innerHTML = '';
    return;
  }

  const coreRect = core.getBoundingClientRect();
  const coreLeft = coreRect.left - cRect.left;
  const coreCy = coreRect.top - cRect.top + coreRect.height / 2;
  const maxSpread = Math.min(20, Math.max(4, (coreRect.height - 26) / 2));

  const selectedNode = canvas.querySelector<HTMLElement>('.bus-seat-node.is-selected');
  const activeFocusId = focusedSeatId ?? selectedNode?.dataset.seatId ?? null;

  const defs: string[] = [
    `<filter id="refra-beam-glow" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="1.8" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>`
  ];
  const paths: string[] = [];

  nodes.forEach((node, idx) => {
    const seatId = node.dataset.seatId ?? `seat-${idx}`;
    const stateKey = normalizeWireState(node.getAttribute('data-wire-state'));
    const nRect = node.getBoundingClientRect();

    const ratio = nodes.length === 1 ? 0 : (idx / (nodes.length - 1)) * 2 - 1;
    const p0: Point2D = {
      x: nRect.right - cRect.left,
      y: nRect.top - cRect.top + nRect.height / 2
    };
    const p3: Point2D = {
      x: coreLeft,
      y: coreCy + ratio * maxSpread
    };

    const span = Math.max(24, p3.x - p0.x);
    const p1: Point2D = { x: p0.x + span * 0.54, y: p0.y };
    const p2: Point2D = { x: p3.x - span * 0.48, y: p3.y };
    const d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${p1.x.toFixed(1)} ${p1.y.toFixed(
      1
    )}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;

    const isActive = activeFocusId === seatId;
    const isDim = Boolean(activeFocusId && !isActive);
    const gradId = `refra-beam-grad-${idx}`;
    const [cMain, cBright] = resolveBeamColors(stateKey);
    const safeSeatAttr = seatId.replace(/"/g, '&quot;');

    defs.push(`<linearGradient id="${gradId}" gradientUnits="userSpaceOnUse"
      x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}"
      x2="${p3.x.toFixed(1)}" y2="${p3.y.toFixed(1)}">
      <stop offset="0%" stop-color="${cMain}" stop-opacity="0"/>
      <stop offset="55%" stop-color="${cMain}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${cBright}" stop-opacity="1"/>
    </linearGradient>`);

    paths.push(
      `<path class="wire-rail is-${stateKey} ${isDim ? 'is-dim' : ''}" data-wire-seat="${safeSeatAttr}" d="${d}" />`
    );

    if (stateKey === 'endorse' || stateKey === 'submitted' || stateKey === 'waiting') {
      const dur = stateKey === 'waiting' ? '1.25s' : '2.15s';
      const delay = `${(idx * 220) % 1600}ms`;
      paths.push(
        `<path class="wire-charge-base is-${stateKey} ${isActive ? 'is-active' : ''} ${
          isDim ? 'is-dim' : ''
        }" data-wire-seat="${safeSeatAttr}" d="${d}" pathLength="100" style="animation-delay:${
          idx * 40
        }ms" />`,
        `<path class="wire-beam ${isActive ? 'is-active' : ''} ${
          isDim ? 'is-dim' : ''
        }" data-wire-seat="${safeSeatAttr}" d="${d}" pathLength="100" stroke="url(#${gradId})" filter="url(#refra-beam-glow)" style="--beam-dur:${dur};--beam-delay:${delay}" />`
      );
    } else if (stateKey === 'object' || stateKey === 'attention') {
      const midPt = cubicPoint(p0, p1, p2, p3, 0.52);
      paths.push(
        `<path class="wire-charge-base is-object ${isActive ? 'is-active' : ''} ${
          isDim ? 'is-dim' : ''
        }" data-wire-seat="${safeSeatAttr}" d="${d}" pathLength="100" />`,
        `<path class="wire-beam-blocked ${
          isDim ? 'is-dim' : ''
        }" data-wire-seat="${safeSeatAttr}" d="${d}" pathLength="100" stroke="url(#${gradId})" filter="url(#refra-beam-glow)" style="--beam-delay:${
          (idx * 180) % 1200
        }ms" />`,
        `<g class="wire-block-badge ${
          isDim ? 'is-dim' : ''
        }" data-wire-seat="${safeSeatAttr}" transform="translate(${midPt.x.toFixed(
          1
        )}, ${midPt.y.toFixed(1)})">
          <circle class="wire-block-ring" r="4.2" />
          <circle class="wire-block-dot" r="3" />
        </g>`
      );
    }
  });

  svg.innerHTML = `<defs>${defs.join('')}</defs>${paths.join('')}`;
}

export function syncBusFocusInContainer(
  root: ParentNode,
  hoveredSeatId: string | null
): void {
  const canvas = root.querySelector('#refra-bus-canvas');
  if (!(canvas instanceof HTMLElement)) return;
  const selectedNode = canvas.querySelector<HTMLElement>('.bus-seat-node.is-selected');
  const focusSeatId = hoveredSeatId ?? selectedNode?.dataset.seatId ?? null;

  for (const el of canvas.querySelectorAll<HTMLElement>('.bus-seat-node[data-seat-id]')) {
    const id = el.dataset.seatId ?? null;
    el.classList.toggle('is-dim', Boolean(focusSeatId && focusSeatId !== id));
  }
  for (const el of canvas.querySelectorAll<SVGElement>('[data-wire-seat]')) {
    const id = el.getAttribute('data-wire-seat');
    const active = Boolean(focusSeatId && focusSeatId === id);
    const dim = Boolean(focusSeatId && !active);
    el.classList.toggle('is-dim', dim);
    if (!el.classList.contains('wire-rail') && !el.classList.contains('wire-block-badge')) {
      el.classList.toggle('is-active', active);
    }
  }
}
