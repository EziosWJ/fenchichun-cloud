import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { ChevronRight, KeyRound } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import { SectionHeader, StatusBadge } from '@/components/shared';
import { ConfirmDialog } from '@/components/feedback';
import { ChangePasswordSheet } from '@/features/auth/ChangePasswordSheet';
import { env } from '@/config/env';
import { useAuthStore } from '@/stores/auth';
import type { OutboundProfile } from './types';

export interface ProfileTabProps {
  profile: OutboundProfile | null;
  hasActiveWeighing: boolean;
  hasPendingQr: boolean;
}

interface InfoRowProps {
  label: string;
  value: string;
  className?: string;
}

function InfoRow({ label, value, className }: InfoRowProps) {
  return (
    <View className={cn('flex-row items-center justify-between gap-3', className)}>
      <Text variant="body-sm" tone="secondary" className="shrink-0">
        {label}
      </Text>
      <Text variant="body-sm" className="flex-1 text-right font-medium" numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function ProfileTab({ profile, hasActiveWeighing, hasPendingQr }: ProfileTabProps) {
  const colors = useThemeColors();
  const user = useAuthStore((state) => state.user);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const signOut = useAuthStore((state) => state.signOut);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);

  const logoutDescription = hasPendingQr
    ? '当前有未扫描的二维码，退出后二维码将失效，确定退出当前账号？'
    : hasActiveWeighing
      ? '当前有过磅任务未完成，退出后需重新登录继续处理，确定退出当前账号？'
      : '退出后需要重新登录才能继续过磅，确定退出当前账号？';

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-4 pb-6"
      showsVerticalScrollIndicator={false}
    >
      <View className="rounded-xl border border-border bg-surface p-4">
        <Text variant="title-sm">{user?.nickname || user?.username || '—'}</Text>
        <Text variant="body-sm" tone="secondary" className="mt-0.5">
          账号：{user?.username ?? '—'}
        </Text>

        <Separator className="my-3.5" />

        <View className="gap-2">
          <InfoRow label="默认车牌" value={profile?.plate || '每次过磅选择'} className="py-1" />
          <InfoRow
            label="厂区 / 地磅"
            value={
              profile
                ? `${profile.siteName || profile.siteCode} · ${profile.scaleCode}`
                : '—'
            }
            className="py-1"
          />
          <InfoRow label="客户" value={profile?.partyName || '—'} className="py-1" />
        </View>

        <View className="mt-3 flex-row flex-wrap gap-1.5">
          {user?.roles.length ? (
            user.roles.map((role) => (
              <StatusBadge key={role.id} label={role.roleName} tone="neutral" />
            ))
          ) : (
            <StatusBadge label="暂无角色" tone="neutral" />
          )}
        </View>
      </View>

      <View>
        <SectionHeader title="账户安全" />
        <View className="overflow-hidden rounded-xl border border-border bg-surface">
          <Pressable
            onPress={() => setPasswordSheetOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="修改密码"
            className="min-h-[52px] flex-row items-center justify-between gap-3 px-4 py-3 active:bg-surface-secondary"
          >
            <View className="flex-row items-center gap-3">
              <KeyRound size={18} color={colors.foregroundSecondary} />
              <View className="flex-1">
                <Text variant="body-sm" className="font-medium">
                  修改密码
                </Text>
                <Text variant="caption" tone="secondary" className="mt-0.5">
                  定期更新密码，保护账号安全
                </Text>
              </View>
            </View>
            <ChevronRight size={18} color={colors.foregroundTertiary} />
          </Pressable>
        </View>
      </View>

      <View>
        <SectionHeader title="运行信息" />
        <View className="overflow-hidden rounded-xl border border-border bg-surface">
          <InfoRow label="应用版本" value={`v${env.appVersion}`} className="px-4 py-3" />
          <Separator />
          <InfoRow label="运行环境" value={env.appEnv} className="px-4 py-3" />
          <Separator />
          <InfoRow label="当前服务器" value={serverUrl} className="px-4 py-3" />
        </View>
      </View>

      <Button
        label="退出登录"
        variant="destructive"
        onPress={() => setLogoutDialogOpen(true)}
      />
      <Text variant="caption" tone="tertiary" className="text-center">
        退出后需要重新登录才能继续过磅
      </Text>

      <ChangePasswordSheet
        visible={passwordSheetOpen}
        onClose={() => setPasswordSheetOpen(false)}
      />

      <ConfirmDialog
        visible={logoutDialogOpen}
        title="退出登录"
        description={logoutDescription}
        confirmLabel="退出登录"
        destructive
        onCancel={() => setLogoutDialogOpen(false)}
        onConfirm={() => {
          setLogoutDialogOpen(false);
          void signOut();
        }}
      />
    </ScrollView>
  );
}
