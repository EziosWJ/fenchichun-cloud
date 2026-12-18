import React, { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { cn, Separator } from '@/components/ui';

export interface ListSkeletonProps {
  /** 骨架行数，默认 5 */
  count?: number;
  /** 是否模拟 RecordRow 左侧业务色块图标，默认 true */
  showIcon?: boolean;
  /** 是否在顶部展示计数条占位，默认 true */
  showMetaBar?: boolean;
  className?: string;
}

/**
 * 匹配 RecordRow 轮廓的柔和骨架占位卡片：
 * 自动遵循系统减少动效设置（useReducedMotion），避免生硬转圈加载闪烁。
 */
export function ListSkeleton({
  count = 5,
  showIcon = true,
  showMetaBar = true,
  className,
}: ListSkeletonProps) {
  const reduceMotion = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.55,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  const rows = Array.from({ length: Math.max(1, count) }, (_, idx) => idx);

  return (
    <Animated.View style={{ opacity: pulse }} className={cn('gap-2', className)}>
      {showMetaBar ? (
        <View className="flex-row items-center justify-between px-1">
          <View className="h-3.5 w-16 rounded-full bg-surface-secondary" />
          <View className="h-3.5 w-20 rounded-full bg-surface-secondary" />
        </View>
      ) : null}

      <View className="overflow-hidden rounded-2xl bg-surface shadow-sm dark:border dark:border-border/60 dark:shadow-none">
        {rows.map((idx) => (
          <React.Fragment key={idx}>
            {idx > 0 ? <Separator /> : null}
            <View className="flex-row items-start gap-3 px-4 py-3.5">
              {showIcon ? <View className="mt-0.5 h-10 w-10 rounded-xl bg-surface-secondary" /> : null}
              <View className="min-w-0 flex-1 gap-2">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="h-4 w-32 rounded-md bg-surface-secondary" />
                  <View className="h-4 w-16 rounded-md bg-surface-secondary" />
                </View>
                <View className="h-3.5 w-4/5 rounded-md bg-surface-secondary" />
                <View className="flex-row items-center justify-between gap-2 pt-0.5">
                  <View className="h-3 w-1/2 rounded-md bg-surface-secondary" />
                  <View className="h-3 w-14 rounded-md bg-surface-secondary" />
                </View>
              </View>
            </View>
          </React.Fragment>
        ))}
      </View>
    </Animated.View>
  );
}
