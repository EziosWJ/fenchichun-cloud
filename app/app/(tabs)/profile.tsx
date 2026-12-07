import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, RefreshCw, Trash2 } from 'lucide-react-native';
import { useTheme, useThemeColors, type ThemePreference } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { ConfirmDialog } from '@/components/feedback';
import { env } from '@/config/env';
import { logger } from '@/services/logger';
import { draftRepository } from '@/services/storage';
import { useAuthStore } from '@/stores/auth';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

export default function ProfileScreen() {
  const colors = useThemeColors();
  const user = useAuthStore((state) => state.user);
  const permissions = useAuthStore((state) => state.permissions);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const refreshContext = useAuthStore((state) => state.refreshContext);
  const signOut = useAuthStore((state) => state.signOut);
  const { preference, setPreference } = useTheme();

  const [refreshing, setRefreshing] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);

  const { data: draftCount = 0, refetch: refetchDraftCount } = useQuery({
    queryKey: ['local', 'draftCount', serverUrl, user?.id ?? 0],
    enabled: Boolean(user),
    queryFn: () =>
      draftRepository.countByScope({
        serverUrl,
        userId: user?.id ?? 0,
      }),
  });

  const handleRefreshPermissions = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshContext();
      await refetchDraftCount();
      Alert.alert('已刷新', '最新用户信息与权限已同步');
    } catch {
      Alert.alert('刷新失败', '请检查网络连接后重试');
    } finally {
      setRefreshing(false);
    }
  };

  const handleClearLogs = async () => {
    await logger.clearAll();
    Alert.alert('已清理', '本地诊断日志文件已清空');
  };

  const draftHint =
    draftCount > 0
      ? `当前还有 ${draftCount} 份本地未提交草稿（退出后仍会按账号保留在本地），确定要退出登录吗？`
      : '确定要退出当前账号吗？';

  return (
    <ScreenScaffold scroll maxWidth="form">
      <PageHeader title="我的" />

      <View className="mb-6 rounded-xl border border-border bg-surface p-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">
            <Text variant="title-sm">{user?.nickname || user?.username || '-'}</Text>
            <Text variant="body-sm" tone="secondary" className="mt-0.5">
              账号：{user?.username ?? '-'}
            </Text>
          </View>
          <StatusBadge label={`权限 ${permissions.length} 项`} tone="brand" />
        </View>

        <Separator className="my-3.5" />

        <View className="flex-row items-center justify-between">
          <Text variant="body-sm" tone="secondary">
            所属部门
          </Text>
          <Text variant="body-sm" className="font-medium">
            {user?.dept?.deptName ?? '未分配'}
          </Text>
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

      <SectionHeader title="外观主题" description="默认跟随系统浅色/深色模式" />
      <View className="mb-6 flex-row rounded-xl border border-border bg-surface-secondary p-1">
        {THEME_OPTIONS.map((option) => {
          const selected = preference === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => setPreference(option.value)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className={cn(
                'min-h-[44px] flex-1 items-center justify-center rounded-lg px-2 py-2',
                selected ? 'border border-border bg-surface' : 'bg-transparent',
              )}
            >
              <Text
                variant="body-sm"
                maxFontSizeMultiplier={1.3}
                tone={selected ? 'brand' : 'secondary'}
                className={selected ? 'font-semibold' : 'font-normal'}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <SectionHeader title="运行与诊断信息" />
      <View className="mb-6 overflow-hidden rounded-xl border border-border bg-surface">
        <View className="flex-row items-center justify-between px-4 py-3">
          <Text variant="body-sm" tone="secondary">
            运行环境
          </Text>
          <Text variant="body-sm" className="font-medium">
            {env.appEnv}
          </Text>
        </View>
        <Separator />
        <View className="flex-row items-center justify-between px-4 py-3">
          <Text variant="body-sm" tone="secondary">
            应用版本
          </Text>
          <Text variant="body-sm" tabular className="font-medium">
            v{env.appVersion}
          </Text>
        </View>
        <Separator />
        <View className="flex-row items-center justify-between gap-3 px-4 py-3">
          <Text variant="body-sm" tone="secondary">
            当前服务器
          </Text>
          <Text variant="body-sm" className="max-w-[220px] text-right">
            {serverUrl}
          </Text>
        </View>
        <Separator />
        <View className="flex-row items-center justify-between px-4 py-3">
          <Text variant="body-sm" tone="secondary">
            本地未提交草稿
          </Text>
          <Text variant="body-sm" tabular className="font-medium">
            {draftCount} 份
          </Text>
        </View>
      </View>

      <SectionHeader title="账户与维护" />
      <View className="mb-6 overflow-hidden rounded-xl border border-border bg-surface">
        <Pressable
          onPress={handleRefreshPermissions}
          disabled={refreshing}
          accessibilityRole="button"
          accessibilityLabel="刷新账号与权限"
          accessibilityState={{ busy: refreshing, disabled: refreshing }}
          className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
        >
          <View className="flex-row items-center gap-3">
            <RefreshCw size={18} color={colors.foregroundSecondary} />
            <Text variant="body-sm" className="font-medium">
              刷新账号与权限
            </Text>
          </View>
          {refreshing ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : (
            <ChevronRight size={18} color={colors.foregroundTertiary} />
          )}
        </Pressable>
        <Separator />
        <Pressable
          onPress={handleClearLogs}
          accessibilityRole="button"
          accessibilityLabel="清理本地诊断日志"
          className="min-h-[52px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
        >
          <View className="flex-row items-center gap-3">
            <Trash2 size={18} color={colors.foregroundSecondary} />
            <Text variant="body-sm" className="font-medium">
              清理本地诊断日志
            </Text>
          </View>
          <ChevronRight size={18} color={colors.foregroundTertiary} />
        </Pressable>
      </View>

      <Button
        label="退出登录"
        variant="destructive"
        onPress={() => setLogoutDialogOpen(true)}
      />

      <ConfirmDialog
        visible={logoutDialogOpen}
        title="退出登录"
        description={draftHint}
        confirmLabel="退出登录"
        destructive
        onCancel={() => setLogoutDialogOpen(false)}
        onConfirm={() => {
          setLogoutDialogOpen(false);
          void signOut();
        }}
      />
    </ScreenScaffold>
  );
}
