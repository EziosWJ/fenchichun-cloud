import { useCallback, useRef } from 'react';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';
import { findFirstErrorOffset } from '@/components/shared/formUtils';

interface FieldPlacement {
  y: number;
  sectionKey?: string;
}

/**
 * 记录分组卡与字段的纵坐标，提交校验失败时自动滚动定位到首个报错字段。
 */
export function useFormErrorScroll(scrollRef: React.RefObject<ScrollViewInstance | null>) {
  const sectionOffsetsRef = useRef<Record<string, number>>({});
  const fieldPlacementsRef = useRef<Record<string, FieldPlacement>>({});

  const registerSection = useCallback(
    (sectionKey: string) => (event: LayoutChangeEvent) => {
      sectionOffsetsRef.current[sectionKey] = event.nativeEvent.layout.y;
    },
    [],
  );

  const registerField = useCallback(
    (fieldKey: string, sectionKey?: string) => (event: LayoutChangeEvent) => {
      fieldPlacementsRef.current[fieldKey] = {
        y: event.nativeEvent.layout.y,
        sectionKey,
      };
    },
    [],
  );

  const scrollToFirstError = useCallback(
    (errorKeys: readonly string[]) => {
      const resolved: Record<string, number> = {};
      for (const [key, placement] of Object.entries(fieldPlacementsRef.current)) {
        const base = placement.sectionKey ? (sectionOffsetsRef.current[placement.sectionKey] ?? 0) : 0;
        resolved[key] = base + placement.y;
      }
      const y = findFirstErrorOffset(resolved, errorKeys);
      if (y !== null) {
        scrollRef.current?.scrollTo({ y, animated: true });
      }
    },
    [scrollRef],
  );

  return { registerSection, registerField, scrollToFirstError };
}
