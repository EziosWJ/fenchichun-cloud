import type { StatusBadgeProps } from './StatusBadge';

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: StatusBadgeProps['tone'];
  keywords?: string[];
  disabled?: boolean;
}

export interface CascaderOption<T extends string | number = string> {
  value: T;
  label: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: StatusBadgeProps['tone'];
  keywords?: string[];
  disabled?: boolean;
  children?: readonly CascaderOption<T>[];
}

function matchesQuery(
  item: { label: string; subtitle?: string; badge?: string; keywords?: string[] },
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  if (item.label.toLowerCase().includes(normalizedQuery)) return true;
  if (item.subtitle && item.subtitle.toLowerCase().includes(normalizedQuery)) return true;
  if (item.badge && item.badge.toLowerCase().includes(normalizedQuery)) return true;
  if (item.keywords?.some((kw) => kw.toLowerCase().includes(normalizedQuery))) return true;
  return false;
}

export function filterSelectOptions<T extends string | number = string>(
  options: readonly SelectOption<T>[],
  query: string,
): SelectOption<T>[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((opt) => matchesQuery(opt, q));
}

export function findCascaderPath<T extends string | number = string>(
  options: readonly CascaderOption<T>[],
  pathValues: readonly T[],
): CascaderOption<T>[] {
  const nodes: CascaderOption<T>[] = [];
  let currentLevel = options;

  for (const val of pathValues) {
    const found = currentLevel.find((node) => node.value === val);
    if (!found) break;
    nodes.push(found);
    currentLevel = found.children ?? [];
  }

  return nodes;
}

export function getCascaderLevelOptions<T extends string | number = string>(
  options: readonly CascaderOption<T>[],
  activePath: readonly T[],
  levelIndex: number,
): CascaderOption<T>[] {
  if (levelIndex <= 0) return [...options];
  let currentLevel = options;
  for (let i = 0; i < levelIndex; i++) {
    const val = activePath[i];
    if (val === undefined) return [];
    const found = currentLevel.find((node) => node.value === val);
    if (!found || !found.children?.length) return [];
    currentLevel = found.children;
  }
  return [...currentLevel];
}

export function filterCascaderOptions<T extends string | number = string>(
  options: readonly CascaderOption<T>[],
  query: string,
): CascaderOption<T>[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((opt) => matchesQuery(opt, q));
}

export function formatCascaderDisplay<T extends string | number = string>(
  nodes: readonly CascaderOption<T>[],
  separator = ' / ',
): string {
  return nodes.map((n) => n.label).join(separator);
}
