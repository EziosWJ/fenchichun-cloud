/**
 * 筛选抽屉与多维筛选选项组纯逻辑工具（无 RN 依赖，可直接 Vitest 单测）
 */

/** 多选切换：已存在则移除，不存在则追加 */
export function toggleMultiFilterValue<T>(values: readonly T[], target: T): T[] {
  return values.includes(target)
    ? values.filter((item) => item !== target)
    : [...values, target];
}

/** 统计已生效的筛选维度数量（忽略空字符串、null、undefined、false、空数组或等于默认值的项） */
export function countActiveFilters(
  entries: readonly {
    value: unknown;
    defaultValue?: unknown;
  }[],
): number {
  let count = 0;
  for (const entry of entries) {
    const { value, defaultValue } = entry;
    if (value === undefined || value === null || value === '' || value === false) {
      continue;
    }
    if (Array.isArray(value)) {
      if (value.length > 0) count += 1;
      continue;
    }
    if (defaultValue !== undefined && value === defaultValue) {
      continue;
    }
    count += 1;
  }
  return count;
}

/** 当选中了不在顶栏主 Tab 内的细分状态时，返回其显示标签供「筛选 ▾」按钮高亮 */
export function resolveDrawerFilterLabel<T extends string | number>(
  value: T,
  primaryValues: ReadonlySet<T>,
  allOptions: readonly { value: T; label: string }[],
): string | undefined {
  if (primaryValues.has(value)) return undefined;
  return allOptions.find((opt) => opt.value === value)?.label;
}
