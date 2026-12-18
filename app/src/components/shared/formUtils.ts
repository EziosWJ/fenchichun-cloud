export interface SectionExpandedOptions {
  collapsible?: boolean;
  defaultExpanded?: boolean;
  hasValue?: boolean;
  hasError?: boolean;
}

/**
 * 表单分组默认展开推导：
 * - 不可折叠：恒展开
 * - 有错误或已有填值：强制初始展开，避免隐藏用户数据或报错
 * - 否则遵循 defaultExpanded（默认 false）
 */
export function resolveInitialSectionExpanded({
  collapsible = false,
  defaultExpanded = false,
  hasValue = false,
  hasError = false,
}: SectionExpandedOptions): boolean {
  if (!collapsible) return true;
  if (hasError || hasValue) return true;
  return defaultExpanded;
}

/**
 * 在已记录的字段 y 坐标中，按给定错误字段列表找出最靠上的滚动偏移量（带顶部留白）。
 */
export function findFirstErrorOffset(
  offsets: Readonly<Record<string, number>>,
  errorKeys: readonly string[],
  topPadding = 16,
): number | null {
  let minY: number | null = null;
  for (const key of errorKeys) {
    const y = offsets[key];
    if (typeof y === 'number' && Number.isFinite(y)) {
      if (minY === null || y < minY) {
        minY = y;
      }
    }
  }
  if (minY === null) return null;
  return Math.max(0, minY - topPadding);
}

export type BackGuardDecision = 'leave' | 'confirm';

/**
 * 未保存离开守卫决策：有脏数据且未在提交中时拦截并弹确认框，否则直接离开。
 */
export function resolveBackGuardAction(dirty: boolean, busy = false): BackGuardDecision {
  if (busy) return 'confirm';
  return dirty ? 'confirm' : 'leave';
}
