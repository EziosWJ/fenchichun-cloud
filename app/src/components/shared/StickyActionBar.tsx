import React from 'react';
import { View } from 'react-native';
import { Button, cn } from '@/components/ui';

export interface StickyAction {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  destructive?: boolean;
}

export interface StickyActionBarProps {
  /** 主操作（必选，位于右侧或全宽） */
  primary: StickyAction;
  /** 次操作（可选，位于左侧，按 1:2 权重排布） */
  secondary?: StickyAction;
  /** 可选顶部轻量摘要或状态提示 */
  hint?: React.ReactNode;
  className?: string;
}

/**
 * 底部固定操作栏：严格限制最多 2 个按钮（左次右主），
 * 超出 2 个的低频动作必须收口至 PageHeader 的 OverflowMenu。
 */
export function StickyActionBar({ primary, secondary, hint, className }: StickyActionBarProps) {
  return (
    <View className={cn('gap-2.5', className)}>
      {hint}
      <View className="flex-row items-center gap-3">
        {secondary ? (
          <Button
            variant="tonal"
            label={secondary.label}
            loading={secondary.loading}
            disabled={secondary.disabled}
            onPress={secondary.onPress}
            textClassName={secondary.destructive ? 'text-danger-foreground' : undefined}
            className="flex-1"
          />
        ) : null}
        <Button
          variant={primary.destructive ? 'destructive' : 'primary'}
          label={primary.label}
          loading={primary.loading}
          disabled={primary.disabled}
          onPress={primary.onPress}
          className={secondary ? 'flex-[2]' : 'flex-1'}
        />
      </View>
    </View>
  );
}
