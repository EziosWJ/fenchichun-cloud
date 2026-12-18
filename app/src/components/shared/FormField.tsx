import React from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { cn, Text } from '@/components/ui';

export interface FormFieldProps {
  label: string;
  required?: boolean;
  description?: string;
  error?: string;
  onLayout?: (event: LayoutChangeEvent) => void;
  children: React.ReactNode;
  className?: string;
}

export function FormField({
  label,
  required = false,
  description,
  error,
  onLayout,
  children,
  className,
}: FormFieldProps) {
  return (
    <View onLayout={onLayout} className={cn('gap-1.5', className)}>
      <View className="flex-row items-center gap-1">
        <Text variant="body-sm" className="font-medium">
          {label}
        </Text>
        {required ? (
          <Text variant="body-sm" tone="danger" accessibilityLabel="必填">
            *
          </Text>
        ) : null}
      </View>
      {children}
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : description ? (
        <Text variant="caption" tone="secondary">
          {description}
        </Text>
      ) : null}
    </View>
  );
}
