import React from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from './cn';

export interface CardProps extends ViewProps {
  muted?: boolean;
}

export function Card({ children, muted = false, className, ...rest }: CardProps) {
  return (
    <View
      className={cn(
        'rounded-xl border border-border p-4',
        muted ? 'bg-surface-secondary' : 'bg-surface',
        className,
      )}
      {...rest}
    >
      {children}
    </View>
  );
}
