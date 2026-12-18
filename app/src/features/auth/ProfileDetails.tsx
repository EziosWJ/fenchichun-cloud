import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { Smile, UserRound } from 'lucide-react-native';
import { Button, cn, Text } from '@/components/ui';
import {
  KeyValueGroup,
  PageHeader,
  ScreenScaffold,
  SectionCard,
  type KeyValueItem,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { OfflineBanner, toast } from '@/components/feedback';
import { useThemeColors } from '@/design-system';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { put } from '@/services/api';
import { avatarPath, findPresetAvatar, PRESET_AVATARS } from './avatar';

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function SelectableValue({ value, tabular = false }: { value: string; tabular?: boolean }) {
  return (
    <Text variant="body-sm" tabular={tabular} className="text-right font-medium" selectable>
      {value}
    </Text>
  );
}

export default function ProfileDetails() {
  const router = useRouter();
  const c = useThemeColors();
  const { user, refreshContext, sessionVersion } = useAuthStore();
  const { isOffline } = useNetworkStatus();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshContext();
    } finally {
      setRefreshing(false);
    }
  };

  const avatar = useMutation({
    mutationFn: (id: string) =>
      put('/system/user/me/avatar', { avatar: avatarPath(id) }, { idempotencyKey: true }),
    onSuccess: () => {
      if (useAuthStore.getState().sessionVersion === sessionVersion) {
        toast.success('头像已更新');
        void refreshContext();
      }
    },
    onError: (e) => toast.error(e.message),
  });

  const infoItems = useMemo<KeyValueItem[]>(() => {
    if (!user) return [];
    const customer = user.appIdentity === 'customer';
    const roles = user.roles.map((role) => role.roleName).filter(Boolean);
    return [
      { label: '账号', value: <SelectableValue value={user.username} /> },
      ...(customer
        ? [{ label: '绑定客户', value: user.customerName || '—' }]
        : [
            { label: '部门', value: user.dept?.deptName || '未分配' },
            { label: '角色', value: roles.length ? roles.join('、') : '未分配' },
          ]),
      { label: '手机号', value: <SelectableValue value={user.phone || '—'} tabular /> },
      { label: '邮箱', value: <SelectableValue value={user.email || '—'} /> },
      { label: '最近登录时间', value: formatDateTime(user.lastLoginTime), tabular: true },
      { label: '最近登录 IP', value: <SelectableValue value={user.lastLoginIp || '—'} tabular /> },
    ];
  }, [user]);

  if (!user) return null;
  const customer = user.appIdentity === 'customer';
  const name = customer ? user.customerName || user.username : user.nickname || user.username;
  const Avatar = findPresetAvatar(user.avatar)?.Icon;
  const avatarBusy = avatar.isPending || isOffline;

  return (
    <ScreenScaffold
      scroll
      maxWidth="content"
      contentClassName="gap-3 pt-3"
      header={<PageHeader variant="sticky" bordered title="个人资料" onBack={() => safeBack(router)} />}
      banner={isOffline ? <OfflineBanner message="离线，头像修改需联网" /> : null}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      <SectionCard>
        <View className="items-center gap-2 py-2">
          <View className="rounded-full bg-brand-subtle p-1.5">
            <View
              className="h-20 w-20 items-center justify-center rounded-full"
              style={{ backgroundColor: c.champagne }}
            >
              {Avatar ? (
                <Avatar color={c.navy} size={38} />
              ) : (
                <Text variant="title-lg" style={{ color: c.navy }}>
                  {[...name][0]}
                </Text>
              )}
            </View>
          </View>
          <Text variant="title">{name}</Text>
          <Text variant="body-sm" tone="secondary">
            {user.username}
          </Text>
        </View>
      </SectionCard>

      <SectionCard title="头像" icon={Smile}>
        <View className="flex-row flex-wrap">
          {PRESET_AVATARS.map(({ id, label, Icon }) => {
            const selected = user.avatar === avatarPath(id);
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected, disabled: avatarBusy }}
                disabled={avatarBusy}
                onPress={() => avatar.mutate(id)}
                className={cn(
                  'w-1/3 items-center gap-2 py-2.5 active:opacity-70',
                  avatarBusy && !selected && 'opacity-50',
                )}
              >
                <View
                  className={cn(
                    'h-14 w-14 items-center justify-center rounded-full border-2',
                    selected
                      ? 'border-brand bg-brand-subtle'
                      : 'border-transparent bg-surface-secondary',
                  )}
                >
                  <Icon size={26} color={selected ? c.brandText : c.foregroundSecondary} />
                </View>
                <Text
                  variant="caption"
                  tone={selected ? 'brand' : 'secondary'}
                  className={selected ? 'font-semibold' : undefined}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </SectionCard>

      <SectionCard title="账号信息" icon={UserRound}>
        <KeyValueGroup divided items={infoItems} />
      </SectionCard>

      <Button
        variant="tonal"
        className="rounded-full"
        disabled={isOffline}
        loading={refreshing}
        label="刷新资料"
        onPress={() => void refresh()}
      />
    </ScreenScaffold>
  );
}
