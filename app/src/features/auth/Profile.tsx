import React, { useState } from 'react';
import { View, Pressable } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Wheat,
  Mountain,
  Flower,
  Sun,
  TreePine,
  UserRound,
  Files,
  Wallet,
  ShieldCheck,
  Palette,
  Info,
  Settings,
  ReceiptText,
} from 'lucide-react-native';
import { Button, Text } from '@/components/ui';
import { ScreenScaffold, BottomSheetModal } from '@/components/shared';
import { BrandHeader } from '@/components/shared/BrandHeader';
import { ActionRow } from '@/components/shared/ActionRow';
import { ConfirmDialog, OfflineBanner, toast } from '@/components/feedback';
import { useTheme } from '@/design-system';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { draftRepository } from '@/services/storage';
import { put } from '@/services/api';
import { env } from '@/config/env';
import { logger } from '@/services/logger';
import { formatRuntimeDiagnostic } from '@/services/updates';
import { useUpdateStore } from '@/stores/updates';
import { AboutUpdateSection } from '@/features/updates/AboutUpdateSection';
import { ChangePasswordSheet } from './ChangePasswordSheet';

const avatars = [
  ['wheat', Wheat, '麦穗'],
  ['mountain', Mountain, '山峰'],
  ['flower', Flower, '花朵'],
  ['sun', Sun, '太阳'],
  ['tree', TreePine, '松树'],
  ['user', UserRound, '人物'],
] as const;
const themes = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const;
const avatarPath = (id: string) => '/app-avatars/' + id + '.svg';

export default function Profile() {
  const { user, serverUrl, refreshContext, signOut, permissions, sessionVersion } = useAuthStore();
  const { colors: c, preference, setPreference } = useTheme();
  const { isOffline } = useNetworkStatus();
  const router = useRouter();
  const updateRuntime = useUpdateStore((s) => s.runtime);
  const updateStatus = useUpdateStore((s) => s.status);
  const hasUpdate =
    updateStatus.phase === 'ready' ||
    updateStatus.phase === 'apk-available' ||
    updateStatus.phase === 'apk-downloading' ||
    updateStatus.phase === 'apk-ready';
  const [panel, set] = useState('');
  const close = () => set('');
  const customer = user?.appIdentity === 'customer';
  const requests = !customer && user?.moduleIds?.includes('finance-requests');
  const drafts = useQuery({
    queryKey: ['local', serverUrl, user?.id],
    enabled: !!requests,
    networkMode: 'always',
    staleTime: 0,
    queryFn: () => draftRepository.listByDomain({ serverUrl, userId: user!.id }, 'payment'),
  });
  const avatar = useMutation({
    mutationFn: (id: string) =>
      put('/system/user/me/avatar', { avatar: avatarPath(id) }, { idempotencyKey: true }),
    onSuccess: () => {
      if (useAuthStore.getState().sessionVersion === sessionVersion) {
        close();
        void refreshContext();
      }
    },
    onError: (e) => toast.error(e.message),
  });
  if (!user) return null;
  const name = customer ? user.customerName! : user.nickname || user.username;
  const Avatar = avatars.find(([id]) => avatarPath(id) === user.avatar)?.[1];
  const open = (path: string) => {
    close();
    router.push(path as Href);
  };
  return (
    <ScreenScaffold branded scroll maxWidth="content">
      <BrandHeader title="我的">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="个人资料"
          onPress={() => set('个人资料')}
          className="mt-5 flex-row items-center gap-4 active:opacity-75"
        >
          <View
            className="rounded-full w-16 h-16 items-center justify-center"
            style={{ backgroundColor: c.champagne }}
          >
            {Avatar ? (
              <Avatar color={c.navy} size={32} />
            ) : (
              <Text variant="title-lg" style={{ color: c.navy }}>
                {[...name][0]}
              </Text>
            )}
          </View>
          <View className="flex-1 gap-1">
            <Text variant="title" style={{ color: c.onNavy }}>
              {name}
            </Text>
            <Text variant="body-sm" style={{ color: c.onNavySecondary }}>
              {customer
                ? '酒糟客户 · ' + user.username
                : [user.roles.map((r) => r.roleName).join('、'), user.dept?.deptName]
                    .filter(Boolean)
                    .join(' · ')}
            </Text>
          </View>
        </Pressable>
      </BrandHeader>
      <View className="-mt-3 gap-3">
        {isOffline ? <OfflineBanner message="离线，账号修改需联网" /> : null}
        {customer || requests ? (
          <View className="bg-surface rounded-2xl px-4">
            {customer ? (
              <ActionRow
                icon={ReceiptText}
                title="付款记录"
                onPress={() => open('/(customer)/bills?view=payments&visit=' + Date.now())}
              />
            ) : (
              <>
                <ActionRow
                  icon={Wallet}
                  title="我的申请"
                  onPress={() => open('/finance/requests?mine=1')}
                />
                <ActionRow
                  icon={Files}
                  color={c.moduleSite}
                  title="草稿箱"
                  onPress={() => {
                    void drafts.refetch();
                    set('草稿箱');
                  }}
                />
              </>
            )}
          </View>
        ) : null}
        <View className="bg-surface rounded-2xl px-4">
          <ActionRow icon={UserRound} title="个人资料" onPress={() => set('个人资料')} />
          <ActionRow
            icon={ShieldCheck}
            color={c.moduleSite}
            title="账号安全"
            onPress={() => set('修改密码')}
          />
          <ActionRow
            icon={Palette}
            color={c.moduleStats}
            title="外观"
            value={themes.find(([v]) => v === preference)?.[1]}
            onPress={() => set('外观')}
          />
          <ActionRow
            icon={Info}
            title="关于"
            unread={hasUpdate}
            value={hasUpdate ? '有新版本' : undefined}
            onPress={() => set('关于')}
          />
          {!customer ? (
            <ActionRow icon={Settings} title="运行与诊断" onPress={() => set('运行与诊断')} />
          ) : null}
        </View>
        <Button
          variant="secondary"
          textClassName="text-danger-foreground"
          label="退出登录"
          onPress={() => set('退出登录')}
        />
      </View>
      <ChangePasswordSheet visible={panel === '修改密码'} onClose={close} />
      <ConfirmDialog
        visible={panel === '退出登录'}
        title="退出登录"
        description={requests ? '本机草稿将按账号保留，确认退出？' : '确定退出当前账号？'}
        destructive
        confirmLabel="退出登录"
        onCancel={close}
        onConfirm={() => void signOut()}
      />
      <BottomSheetModal
        title={panel}
        visible={!!panel && !['退出登录', '修改密码'].includes(panel)}
        onClose={close}
      >
        <View className="gap-3 pb-6">
          {panel === '个人资料' ? (
            <>
              <Text>账号　{user.username}</Text>
              <Text>姓名　{user.nickname || user.username}</Text>
              {customer ? (
                <Text>绑定客户　{user.customerName}</Text>
              ) : (
                <Text>部门　{user.dept?.deptName || '未分配'}</Text>
              )}
              <Text variant="body-strong">选择头像</Text>
              <View className="flex-row flex-wrap gap-3">
                {avatars.map(([id, Icon, label]) => (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected: user.avatar === avatarPath(id) }}
                    disabled={avatar.isPending || isOffline}
                    className="rounded-full w-14 h-14 bg-brand-subtle items-center justify-center active:opacity-60"
                    onPress={() => avatar.mutate(id)}
                  >
                    <Icon size={26} color={c.brandText} />
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          {panel === '外观'
            ? themes.map(([value, label]) => (
                <Button
                  key={value}
                  variant={preference === value ? 'primary' : 'secondary'}
                  label={label}
                  onPress={() => setPreference(value)}
                />
              ))
            : null}
          {panel === '关于' ? <AboutUpdateSection /> : null}
          {panel === '运行与诊断' && !customer ? (
            <>
              <Text>
                {env.appEnv} · v{env.appVersion}
              </Text>
              <Text selectable>{formatRuntimeDiagnostic(updateRuntime)}</Text>
              {updateRuntime.isEmergencyLaunch && updateRuntime.emergencyLaunchReason ? (
                <Text variant="body-sm" tone="danger">
                  {updateRuntime.emergencyLaunchReason}
                </Text>
              ) : null}
              <Text selectable>{serverUrl}</Text>
              <Text>权限 {permissions.length} 项</Text>
              <Button
                disabled={isOffline}
                label="刷新账号与权限"
                onPress={() => void refreshContext()}
              />
              <Button
                variant="secondary"
                label="清理诊断日志"
                onPress={() =>
                  void logger
                    .clearAll()
                    .then(() => toast.success('已清理诊断日志'))
                    .catch(() => toast.error('清理失败'))
                }
              />
            </>
          ) : null}
          {panel === '草稿箱' && requests ? (
            <>
              <ActionRow
                title="服务端付款草稿"
                onPress={() => open('/finance/requests?mine=1&draft=1')}
              />
              <Text variant="body-strong">本机草稿</Text>
              {drafts.error ? (
                <Text tone="danger">{drafts.error.message}</Text>
              ) : drafts.data?.length ? (
                drafts.data.map((d) => (
                  <ActionRow
                    key={d.id}
                    title={d.title}
                    subtitle={new Date(d.updatedAt).toLocaleString()}
                    onPress={() => open('/finance/requests?new=1&local=' + encodeURIComponent(d.id))}
                  />
                ))
              ) : (
                <Text>{drafts.isLoading ? '加载中…' : '暂无本机草稿'}</Text>
              )}
            </>
          ) : null}
        </View>
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
