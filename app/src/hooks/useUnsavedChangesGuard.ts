import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import { resolveBackGuardAction } from '@/components/shared/formUtils';
import type { ConfirmDialogProps } from '@/components/feedback';

export interface UseUnsavedChangesGuardOptions {
  /** 表单存在未保存修改 */
  dirty: boolean;
  /** 是否处于激活态（例如同一路由切换表单/列表态时，仅在表单态启用） */
  enabled?: boolean;
  /** 确认离开后执行的真正退出动作 */
  onLeave: () => void;
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface UseUnsavedChangesGuardResult {
  /** 传给 PageHeader 的 onBack */
  requestLeave: () => void;
  /** 直接展开传给 <ConfirmDialog {...confirmDialogProps} /> */
  confirmDialogProps: ConfirmDialogProps;
}

/**
 * 统一表单未保存离开拦截（接管左上角返回与 Android 物理返回键）。
 */
export function useUnsavedChangesGuard({
  dirty,
  enabled = true,
  onLeave,
  title = '放弃未保存的修改？',
  description = '当前填写的内容尚未保存，离开后将丢失。',
  confirmLabel = '放弃修改',
  cancelLabel = '继续填写',
}: UseUnsavedChangesGuardOptions): UseUnsavedChangesGuardResult {
  const [visible, setVisible] = useState(false);

  const requestLeave = useCallback(() => {
    if (!enabled) {
      onLeave();
      return;
    }
    if (resolveBackGuardAction(dirty) === 'confirm') {
      setVisible(true);
      return;
    }
    onLeave();
  }, [dirty, enabled, onLeave]);

  useEffect(() => {
    if (!enabled || !dirty || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setVisible(true);
      return true;
    });
    return () => sub.remove();
  }, [dirty, enabled]);

  const confirmDialogProps: ConfirmDialogProps = {
    visible,
    title,
    description,
    confirmLabel,
    cancelLabel,
    destructive: true,
    onCancel: () => setVisible(false),
    onConfirm: () => {
      setVisible(false);
      onLeave();
    },
  };

  return { requestLeave, confirmDialogProps };
}
