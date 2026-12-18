import React from 'react';
import { View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface StepProgressBarProps {
  steps: string[];
  currentStep: number;
  completed?: boolean;
  rejected?: boolean;
  className?: string;
}

export function StepProgressBar({
  steps,
  currentStep,
  completed = false,
  rejected = false,
  className,
}: StepProgressBarProps) {
  const c = useThemeColors();

  if (!steps.length) return null;

  return (
    <View
      className={cn(
        'w-full flex-row items-start border-y border-border bg-surface px-2 py-3',
        className,
      )}
    >
      {steps.map((label, idx) => {
        const isDone = completed || idx < currentStep;
        const isCurrent = !completed && idx === currentStep;
        const isRejected = isCurrent && rejected;
        const leftConnected = idx > 0 && (completed || idx <= currentStep);
        const rightConnected = idx < steps.length - 1 && (completed || idx < currentStep);

        return (
          <View key={label} className="flex-1 items-center gap-1.5">
            <View className="w-full flex-row items-center">
              <View
                className={cn(
                  'h-[2px] flex-1',
                  idx === 0
                    ? 'bg-transparent'
                    : isRejected && idx === currentStep
                      ? 'bg-danger'
                      : leftConnected
                        ? 'bg-success'
                        : 'bg-border',
                )}
              />
              <View
                className={cn(
                  'h-7 w-7 items-center justify-center rounded-full',
                  isRejected
                    ? 'bg-danger'
                    : isDone
                      ? 'bg-success'
                      : isCurrent
                        ? 'bg-brand'
                        : 'border border-border-strong bg-surface-secondary',
                )}
              >
                {isRejected ? (
                  <X size={14} color={c.brandForeground} />
                ) : isDone ? (
                  <Check size={14} color={c.brandForeground} />
                ) : (
                  <Text
                    variant="caption"
                    tone={isCurrent ? 'brand-foreground' : 'secondary'}
                    tabular
                    maxFontSizeMultiplier={1.2}
                    className="font-semibold"
                  >
                    {idx + 1}
                  </Text>
                )}
              </View>
              <View
                className={cn(
                  'h-[2px] flex-1',
                  idx === steps.length - 1
                    ? 'bg-transparent'
                    : rightConnected
                      ? 'bg-success'
                      : 'bg-border',
                )}
              />
            </View>
            <Text
              variant="caption"
              tone={isRejected ? 'danger' : isCurrent ? 'brand' : isDone ? 'default' : 'secondary'}
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              className={cn('px-1 text-center', (isCurrent || isDone) && 'font-semibold')}
            >
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
