import { cn } from './cn';

export type FieldAppearance = 'filled' | 'outlined';

export interface FieldBoxClassOptions {
  appearance?: FieldAppearance;
  disabled?: boolean;
  error?: boolean;
  focused?: boolean;
  minHeight?: 'md' | 'hero';
}

/**
 * 表单输入槽与选择器触发框的唯一视觉源（方案 A）：
 * - filled（默认）：浅暖灰填充槽、默认透明边框，聚焦显现品牌细框、报错显现红框
 * - outlined：白底细框（保留给登录页等特殊容器）
 */
export function getFieldBoxClass({
  appearance = 'filled',
  disabled = false,
  error = false,
  focused = false,
  minHeight = 'md',
}: FieldBoxClassOptions = {}): string {
  return cn(
    'flex-row items-center rounded-xl border px-3.5',
    minHeight === 'hero' ? 'min-h-[58px]' : 'min-h-[48px]',
    disabled
      ? appearance === 'filled'
        ? 'border-transparent bg-disabled'
        : 'border-disabled-border bg-disabled'
      : error
        ? 'border-danger bg-surface'
        : focused
          ? 'border-brand bg-surface'
          : appearance === 'filled'
            ? 'border-transparent bg-surface-secondary'
            : 'border-border bg-surface',
  );
}
