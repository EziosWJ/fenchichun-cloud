import React from 'react';
import { View, type ViewProps } from 'react-native';
import { useBreakpoint } from '@/design-system';
import { cn } from '@/components/ui';

export type PageMaxWidth = 'form' | 'content' | 'workspace' | 'full';

const MAX_WIDTH_CLASS: Record<PageMaxWidth, string> = {
  form: 'max-w-form',
  content: 'max-w-content',
  workspace: 'max-w-workspace',
  full: '',
};

export interface PageContainerProps extends ViewProps {
  maxWidth?: PageMaxWidth;
}

export function PageContainer({
  maxWidth = 'content',
  className,
  children,
  ...rest
}: PageContainerProps) {
  const { horizontalPaddingClass } = useBreakpoint();

  return (
    <View
      className={cn(
        'mx-auto w-full',
        horizontalPaddingClass,
        MAX_WIDTH_CLASS[maxWidth],
        className,
      )}
      {...rest}
    >
      {children}
    </View>
  );
}
