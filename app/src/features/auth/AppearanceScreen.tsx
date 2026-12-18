import React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react-native';
import { cn, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SectionCard } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { useTheme, type ThemePreference } from '@/design-system';

const THEME_OPTIONS: readonly {
  value: ThemePreference;
  label: string;
  Icon: typeof Sun;
}[] = [
  { value: 'system', label: '跟随系统', Icon: Monitor },
  { value: 'light', label: '浅色', Icon: Sun },
  { value: 'dark', label: '深色', Icon: Moon },
];

export default function AppearanceScreen() {
  const router = useRouter();
  const { colors: c, preference, setPreference } = useTheme();

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      contentClassName="gap-3 pt-3"
      header={<PageHeader variant="sticky" bordered title="外观" onBack={() => safeBack(router)} />}
    >
      <SectionCard title="主题模式" icon={Palette} contentPadding="none">
        {THEME_OPTIONS.map(({ value, label, Icon }, index) => {
          const selected = preference === value;
          return (
            <React.Fragment key={value}>
              {index > 0 ? <Separator /> : null}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setPreference(value)}
                className="min-h-[60px] flex-row items-center gap-3 px-4 py-3.5 active:bg-surface-secondary"
              >
                <View
                  className={cn(
                    'h-10 w-10 items-center justify-center rounded-xl',
                    selected ? 'bg-brand-subtle' : 'bg-surface-secondary',
                  )}
                >
                  <Icon size={20} color={selected ? c.brandText : c.foregroundSecondary} />
                </View>
                <Text variant="body-strong" className="flex-1 font-medium">
                  {label}
                </Text>
                <View
                  className={cn(
                    'h-6 w-6 items-center justify-center rounded-full',
                    selected ? 'bg-brand' : 'border border-border-strong bg-surface',
                  )}
                >
                  {selected ? <Check size={14} color={c.brandForeground} /> : null}
                </View>
              </Pressable>
            </React.Fragment>
          );
        })}
      </SectionCard>
    </ScreenScaffold>
  );
}
