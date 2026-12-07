import React from 'react';
import { RefreshControl, ScrollView, View, type ViewProps } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useThemeColors } from '@/design-system';
import { cn } from '@/components/ui';
import { PageContainer, type PageMaxWidth } from './PageContainer';

export interface ScreenScaffoldProps extends ViewProps {
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: Edge[];
  maxWidth?: PageMaxWidth;
  banner?: React.ReactNode;
  footer?: React.ReactNode;
  contentClassName?: string;
}

export function ScreenScaffold({
  children,
  scroll = false,
  refreshing = false,
  onRefresh,
  edges = ['top'],
  maxWidth = 'content',
  banner,
  footer,
  className,
  contentClassName,
  ...rest
}: ScreenScaffoldProps) {
  const colors = useThemeColors();

  return (
    <SafeAreaView edges={edges} className={cn('flex-1 bg-background', className)} {...rest}>
      {scroll ? (
        <ScrollView
          className="flex-1"
          contentContainerClassName="py-4 pb-8 flex-grow"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.brand}
                colors={[colors.brand]}
              />
            ) : undefined
          }
        >
          <PageContainer maxWidth={maxWidth} className={cn('flex-1', contentClassName)}>
            {banner}
            {children}
          </PageContainer>
        </ScrollView>
      ) : (
        <PageContainer maxWidth={maxWidth} className={cn('flex-1 py-4', contentClassName)}>
          {banner}
          {children}
        </PageContainer>
      )}
      {footer ? (
        <View className="border-t border-border bg-surface py-3">
          <PageContainer maxWidth={maxWidth}>{footer}</PageContainer>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
