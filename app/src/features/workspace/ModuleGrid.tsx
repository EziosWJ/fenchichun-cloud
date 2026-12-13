import React, { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Text } from '@/components/ui';
import { ModuleIcon } from './ModuleIcon';
import type { AppModuleDefinition } from './modules';

export function ModuleGrid({ modules }: { modules: AppModuleDefinition[] }) {
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  // 根据实际分栏宽度和系统字体给最长的五字应用名留足位置。
  const columns = width ? Math.max(1, Math.min(4, Math.floor(width / (72 * fontScale)))) : 4;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className="-mx-2 flex-row flex-wrap gap-y-4 pb-3 pt-2"
    >
      {modules.map((mod) => (
        <Pressable
          key={mod.id}
          accessibilityRole="button"
          accessibilityLabel={mod.title}
          onPress={() => router.push(mod.route as Href)}
          style={{ width: `${100 / columns}%` }}
          className="items-center gap-2 rounded-xl active:bg-surface-secondary"
        >
          <ModuleIcon module={mod} />
          <Text variant="caption" className="text-center">
            {mod.title}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function WorkspaceGroup({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View className="rounded-2xl bg-surface px-4 py-2">
      <View className="min-h-12 flex-row items-center justify-between gap-2">
        <Text variant="title-sm" className="flex-1 font-semibold">
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}
