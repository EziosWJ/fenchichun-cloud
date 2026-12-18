import React, { useState } from 'react';
import { View, Pressable } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import {
  ChevronRight,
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
import { ScreenScaffold } from '@/components/shared';
import { BrandHeader } from '@/components/shared/BrandHeader';
import { ActionRow } from '@/components/shared/ActionRow';
import { ConfirmDialog, OfflineBanner } from '@/components/feedback';
import { useTheme } from '@/design-system';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { findPresetAvatar } from './avatar';

const themes = [
  ['system', '跟随系统'],
  ['light', '浅色'],
  ['dark', '深色'],
] as const;

export default function Profile() {
  const { user, signOut } = useAuthStore();
  const { colors: c, preference } = useTheme();
  const { isOffline } = useNetworkStatus();
  const router = useRouter();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const customer = user?.appIdentity === 'customer';
  const requests = !customer && user?.moduleIds?.includes('finance-requests');
  if (!user) return null;
  const name = customer ? user.customerName || user.username : user.nickname || user.username;
  const Avatar = findPresetAvatar(user.avatar)?.Icon;
  const open = (path: string) => router.push(path as Href);

  return (
    <ScreenScaffold branded scroll maxWidth="content">
      <BrandHeader title="我的">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="个人资料"
          onPress={() => open('/account/profile')}
          className="mt-5 flex-row items-center gap-4 rounded-2xl bg-brand-foreground/10 px-4 py-3.5 active:opacity-80"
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
          <Text variant="title" className="flex-1" style={{ color: c.onNavy }}>
            {name}
          </Text>
          <ChevronRight size={20} color={c.onNavySecondary} />
        </Pressable>
      </BrandHeader>
      <View className="-mt-3 gap-3">
        {isOffline ? <OfflineBanner message="离线，账号修改需联网" /> : null}
        {customer || requests ? (
          <View className="bg-surface rounded-2xl px-4">
            {customer ? (
              <ActionRow
                icon={ReceiptText}
                title="结算记录"
                onPress={() => open('/(customer)/records?visit=' + Date.now())}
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
                  onPress={() => open('/account/drafts')}
                />
              </>
            )}
          </View>
        ) : null}
        <View className="bg-surface rounded-2xl px-4">
          <ActionRow icon={UserRound} title="个人资料" onPress={() => open('/account/profile')} />
          <ActionRow
            icon={ShieldCheck}
            color={c.moduleSite}
            title="账号安全"
            onPress={() => open('/account/change-password')}
          />
          <ActionRow
            icon={Palette}
            color={c.moduleStats}
            title="外观"
            value={themes.find(([v]) => v === preference)?.[1]}
            onPress={() => open('/account/appearance')}
          />
          <ActionRow icon={Info} title="关于" onPress={() => open('/account/about')} />
          {!customer ? (
            <ActionRow
              icon={Settings}
              title="运行与诊断"
              onPress={() => open('/account/diagnostics')}
            />
          ) : null}
        </View>
        <Button
          variant="secondary"
          textClassName="text-danger-foreground"
          label="退出登录"
          onPress={() => setLogoutOpen(true)}
        />
      </View>
      <ConfirmDialog
        visible={logoutOpen}
        title="退出登录"
        description={requests ? '本机草稿将按账号保留，确认退出？' : '确定退出当前账号？'}
        destructive
        confirmLabel="退出登录"
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => void signOut()}
      />
    </ScreenScaffold>
  );
}