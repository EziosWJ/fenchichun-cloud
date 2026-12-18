import React from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import { Check } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface FormChoiceOption<T extends string | number = string> {
  value: T;
  label: string;
  tone?: 'brand' | 'success' | 'danger';
  disabled?: boolean;
}

export interface FormChoiceRowProps<T extends string | number = string> {
  label: string;
  required?: boolean;
  options: readonly FormChoiceOption<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
  /** inline: 2 项时默认左右排布；stacked: 3~4 项或长文案时换行排布 */
  layout?: 'inline' | 'stacked';
  error?: string;
  disabled?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  className?: string;
}

/**
 * 方向 2 无灰框纯白表单行内轻选（2~4 项）：
 * 放入 SectionCard 内，用无边框柔和胶囊替代生硬方框按钮，适合检验结论、收支方向等短选项。
 */
export function FormChoiceRow<T extends string | number = string>({
  label,
  required = false,
  options,
  value,
  onChange,
  layout,
  error,
  disabled = false,
  onLayout,
  className,
}: FormChoiceRowProps<T>) {
  const resolvedLayout = layout ?? (options.length <= 2 ? 'inline' : 'stacked');

  const renderOptions = () => (
    <View
      className={cn(
        'flex-row flex-wrap items-center gap-2',
        resolvedLayout === 'inline' && 'justify-end',
      )}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        const optDisabled = disabled || Boolean(opt.disabled);
        const activeBg =
          opt.tone === 'danger'
            ? 'bg-danger-subtle'
            : opt.tone === 'success'
              ? 'bg-success-subtle'
              : 'bg-brand-subtle';
        const activeTextTone =
          opt.tone === 'danger' ? 'danger' : opt.tone === 'success' ? 'success' : 'brand';

        return (
          <Pressable
            key={String(opt.value)}
            disabled={optDisabled}
            onPress={() => onChange(opt.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: optDisabled }}
            className={cn(
              'min-h-[36px] items-center justify-center rounded-full px-3.5 py-1.5',
              selected ? activeBg : 'bg-surface-secondary',
              optDisabled ? 'opacity-40' : 'active:opacity-75',
            )}
          >
            <Text
              variant="body-sm"
              tone={selected ? activeTextTone : 'secondary'}
              className={cn(selected ? 'font-semibold' : 'font-normal')}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View onLayout={onLayout} className={cn('gap-2 px-4 py-3.5', className)}>
      {resolvedLayout === 'inline' ? (
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-row items-center gap-0.5">
            <Text variant="body-sm" tone="secondary">
              {label}
            </Text>
            {required ? (
              <Text variant="body-sm" tone="danger" accessibilityLabel="必填">
                *
              </Text>
            ) : null}
          </View>
          <View className="flex-1">{renderOptions()}</View>
        </View>
      ) : (
        <>
          <View className="flex-row items-center gap-0.5">
            <Text variant="body-sm" tone="secondary">
              {label}
            </Text>
            {required ? (
              <Text variant="body-sm" tone="danger" accessibilityLabel="必填">
                *
              </Text>
            ) : null}
          </View>
          {renderOptions()}
        </>
      )}

      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export interface FormSwitchRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** switch(默认滑块开关) / checkbox(圆形勾选) */
  control?: 'switch' | 'checkbox';
  /** default(标准行内或白卡) / info(柔和信息提醒卡) / brand(品牌轻底卡) */
  tone?: 'default' | 'info' | 'brand';
  /** true 时自带圆角卡片容器，可直接独立放于表单卡组之间 */
  standalone?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * 方向 2 统一样式开关 / 勾选行：
 * 既可作为 SectionCard 内标准行使用，也可通过 standalone 呈现柔和圆角提醒勾选卡。
 */
export function FormSwitchRow({
  label,
  description,
  checked,
  onChange,
  control = 'switch',
  tone = 'default',
  standalone = false,
  disabled = false,
  className,
}: FormSwitchRowProps) {
  const colors = useThemeColors();

  const standaloneBg =
    tone === 'info'
      ? 'rounded-2xl bg-info-subtle'
      : tone === 'brand'
        ? 'rounded-2xl bg-brand-subtle'
        : 'rounded-2xl bg-surface shadow-sm dark:border dark:border-border/60 dark:shadow-none';

  const labelTone =
    disabled ? 'disabled' : tone === 'info' ? 'info' : tone === 'brand' ? 'brand' : 'default';

  const indicator =
    control === 'checkbox' ? (
      <View
        className={cn(
          'h-5 w-5 items-center justify-center rounded-full',
          checked
            ? tone === 'info'
              ? 'bg-success'
              : 'bg-brand'
            : 'border border-border-strong bg-surface',
        )}
      >
        {checked ? <Check size={13} color={colors.brandForeground} /> : null}
      </View>
    ) : (
      <View
        className={cn(
          'h-7 w-12 justify-center rounded-full p-0.5',
          checked ? 'bg-brand' : 'bg-border-strong/40',
        )}
      >
        <View
          className={cn(
            'h-6 w-6 rounded-full bg-surface shadow-sm',
            checked ? 'self-end' : 'self-start',
          )}
        />
      </View>
    );

  return (
    <Pressable
      disabled={disabled}
      onPress={() => onChange(!checked)}
      accessibilityRole={control === 'switch' ? 'switch' : 'checkbox'}
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      className={cn(
        'min-h-[52px] flex-row items-center gap-3 px-4 py-3.5',
        standalone && standaloneBg,
        disabled ? 'opacity-50' : standalone ? 'active:opacity-80' : 'active:bg-surface-secondary',
        className,
      )}
    >
      {control === 'checkbox' ? indicator : null}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          variant="body-sm"
          tone={labelTone}
          className={cn(tone !== 'default' || control === 'checkbox' ? 'font-semibold' : 'font-medium')}
        >
          {label}
        </Text>
        {description ? (
          <Text variant="caption" tone="secondary" tabular>
            {description}
          </Text>
        ) : null}
      </View>
      {control === 'switch' ? indicator : null}
    </Pressable>
  );
}
