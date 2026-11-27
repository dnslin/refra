// 正式 Refra 插件面板的职责角色预设、动态 Agent 图标映射与稳定内部 seatId 生成辅助模块。
// 纯无 DOM、无 demo 数据依赖，便于严格单元测试。

export interface RolePreset {
  readonly id: 'general' | 'architect' | 'engineer' | 'reviewer' | 'ops';
  readonly label: string;
  readonly roleText: string;
}

export type RolePresetSelection = RolePreset['id'] | 'custom';

export const ROLE_PRESETS: readonly RolePreset[] = [
  {
    id: 'general',
    label: '综合分析',
    roleText: '综合分析：权衡整体方案、关键取舍与落地路径。'
  },
  {
    id: 'architect',
    label: '架构设计',
    roleText: '架构设计：关注系统边界、模块职责与长期可演进性。'
  },
  {
    id: 'engineer',
    label: '工程实现',
    roleText: '工程实现：评估实现复杂度、代码改动、测试与交付成本。'
  },
  {
    id: 'reviewer',
    label: '风险/反方评审',
    roleText: '风险与反方评审：主动质疑前提假设，找出边界漏洞与失败模式。'
  },
  {
    id: 'ops',
    label: '运维可靠性',
    roleText: '运维可靠性：关注故障恢复、并发一致性、可观测性与上线回滚。'
  }
];

export const DEFAULT_ROLE_PRESET: RolePreset = ROLE_PRESETS[0]!;

export function getRolePresetById(id: string): RolePreset | undefined {
  return ROLE_PRESETS.find((preset) => preset.id === id);
}

/**
 * 判断已有 role 文本属于哪个内置预设或自定义角色。
 * 绝不覆盖用户已有的自定义文本：仅当原文与预设完全一致（或恰好等于预设短标签）时才归入该预设。
 */
export function detectRolePreset(roleText: string): RolePresetSelection {
  if (!roleText) return 'custom';
  for (const preset of ROLE_PRESETS) {
    if (roleText === preset.roleText || roleText === preset.label) {
      return preset.id;
    }
  }
  return 'custom';
}

export function formatSeatRoleSummary(roleText: string): {
  readonly presetId: RolePresetSelection;
  readonly badgeLabel: string;
  readonly previewText: string;
} {
  const presetId = detectRolePreset(roleText);
  if (presetId !== 'custom') {
    const preset = getRolePresetById(presetId)!;
    return {
      presetId,
      badgeLabel: preset.label,
      previewText: ''
    };
  }
  const compact = roleText.replace(/\s+/g, ' ').trim();
  return {
    presetId: 'custom',
    badgeLabel: compact ? '自定义' : '未设角色',
    previewText: compact.length > 26 ? `${compact.slice(0, 26)}…` : compact
  };
}

const KNOWN_AGENT_ICON_IDS: Readonly<Record<string, string>> = {
  claude: 'i-agent-claude',
  codex: 'i-agent-codex',
  omp: 'i-agent-omp',
  antigravity: 'i-agent-antigravity'
};

/**
 * 解析动态 Agent 对应的本地内联 SVG symbol ID。
 * 未知 Agent 统一回退到本地通用图标，绝不请求外部图标服务，也绝不隐藏未知 Agent。
 */
export function resolveAgentIconId(agentId: string): string {
  const normalized = agentId.trim().toLowerCase();
  return KNOWN_AGENT_ICON_IDS[normalized] ?? 'i-agent-generic';
}

/**
 * 生成符合 ^[a-zA-Z0-9_-]{1,64}$ 且在当前席位列表中唯一的内部稳定 seatId。
 * 同一 Agent 允许创建多个席位，不以 Agent 种类作为席位主键。
 */
export function generateStableSeatId(
  agentId: string,
  existingSeatIds: Iterable<string>
): string {
  const used = new Set(existingSeatIds);
  const rawPrefix = agentId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const prefix = rawPrefix || 'seat';
  let seq = 1;
  while (used.has(`${prefix}-${seq}`)) {
    seq += 1;
  }
  return `${prefix}-${seq}`;
}

/**
 * 为新增席位生成可读的默认席位名称；同一 Agent 添加多席位时自动编号防重。
 */
export function generateDefaultSeatName(
  agentLabel: string,
  existingDisplayNames: Iterable<string>
): string {
  const base = agentLabel.trim() || '新席位';
  const used = new Set<string>();
  for (const name of existingDisplayNames) {
    used.add(name.trim());
  }
  if (!used.has(base)) {
    return base;
  }
  let seq = 2;
  while (used.has(`${base} ${seq}`)) {
    seq += 1;
  }
  return `${base} ${seq}`;
}
