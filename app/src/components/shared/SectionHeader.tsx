import React from 'react';
import { View } from 'react-native';
import { cn, Text } from '@/components/ui';

export interface SectionHeaderProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  description,
  action,
  className,
}: SectionHeaderProps) {
  return (
    <View className={cn('mb-2.5 flex-row items-end justify-between gap-3', className)}>
      <View className="flex-1">
        <Text variant="body-strong" className="font-semibold">
          {title}
        </Text>
        {description ? (
          <Text variant="caption" tone="secondary" className="mt-0.5">
            {description}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}
