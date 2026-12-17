import React from 'react';
import { Platform, View } from 'react-native';
import { Button, Text } from '@/components/ui';
import { toast } from '@/components/feedback';
import { brand } from '@/generated/branding/brand';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { formatApkSize } from '@/services/updates';
import { useUpdateStore } from '@/stores/updates';

export function AboutUpdateSection() {
  const { isOffline } = useNetworkStatus();
  const runtime = useUpdateStore((s) => s.runtime);
  const status = useUpdateStore((s) => s.status);
  const checkAndDownload = useUpdateStore((s) => s.checkAndDownload);
  const applyUpdate = useUpdateStore((s) => s.applyUpdate);
  const downloadApkUpdate = useUpdateStore((s) => s.downloadApkUpdate);
  const installApkUpdate = useUpdateStore((s) => s.installApkUpdate);
  const openApkDownload = useUpdateStore((s) => s.openApkDownload);

  const apkSize =
    status.phase === 'apk-available' ||
    status.phase === 'apk-downloading' ||
    status.phase === 'apk-ready' ||
    status.phase === 'apk-error'
      ? formatApkSize(status.apk.sizeBytes)
      : null;
  const busy =
    status.phase === 'checking' ||
    status.phase === 'downloading' ||
    status.phase === 'apk-downloading' ||
    status.phase === 'apk-ready' ||
    status.phase === 'restarting';

  const handleBrowserDownload = () => {
    void openApkDownload().then((ok) => {
      if (!ok) toast.error('无法打开下载链接');
    });
  };

  if (Platform.OS === 'web') {
    return (
      <Text>
        {brand.brandName} · v{runtime.appVersion}
      </Text>
    );
  }

  return (
    <>
      <Text>
        {brand.brandName} · v{runtime.appVersion}
        {runtime.androidVersionCode ? `（${runtime.androidVersionCode}）` : ''}
      </Text>

      {status.phase === 'unavailable' ? (
        <Text variant="body-sm" tone="secondary">
          当前安装包未启用在线更新
        </Text>
      ) : null}

      {status.phase === 'checking' ? (
        <Text variant="body-sm" tone="secondary">
          正在检查更新…
        </Text>
      ) : null}

      {status.phase === 'downloading' ? (
        <Text variant="body-sm" tone="secondary">
          {typeof status.progress === 'number'
            ? `正在下载更新 ${Math.round(status.progress * 100)}%`
            : '正在下载更新…'}
        </Text>
      ) : null}

      {status.phase === 'ready' ? <Text variant="body-sm">新版本已就绪，重启后生效</Text> : null}

      {status.phase === 'restarting' ? (
        <Text variant="body-sm" tone="secondary">
          正在重启更新…
        </Text>
      ) : null}

      {status.phase === 'apk-available' ? (
        <>
          <Text variant="body-sm">
            {`发现新版本 v${status.apk.version}${apkSize ? ` · ${apkSize}` : ''}`}
          </Text>
          {status.apk.notes ? (
            <Text variant="body-sm" tone="secondary">
              {status.apk.notes}
            </Text>
          ) : null}
        </>
      ) : null}

      {status.phase === 'apk-downloading' ? (
        <View className="gap-2">
          <Text variant="body-sm" tone="secondary" tabular>
            正在下载更新 {Math.round(status.progress * 100)}%
          </Text>
          <View className="h-2 overflow-hidden rounded-full bg-surface-secondary">
            <View
              className="h-2 rounded-full bg-brand"
              style={{ width: `${Math.max(2, Math.round(status.progress * 100))}%` }}
            />
          </View>
        </View>
      ) : null}

      {status.phase === 'apk-ready' ? (
        <Text variant="body-sm">新版本已下载，可以安装</Text>
      ) : null}

      {status.phase === 'apk-error' ? (
        <Text variant="body-sm" tone="danger">
          {status.message}
        </Text>
      ) : null}

      {status.phase === 'up-to-date' ? (
        <Text variant="body-sm" tone="secondary">
          已是最新版本
        </Text>
      ) : null}

      {status.phase === 'error' ? (
        <Text variant="body-sm" tone="danger">
          {status.message}
        </Text>
      ) : null}

      {status.phase === 'idle' && isOffline ? (
        <Text variant="body-sm" tone="secondary">
          离线，无法检查更新
        </Text>
      ) : null}

      {status.phase === 'ready' ? (
        <Button label="立即重启更新" onPress={() => void applyUpdate()} />
      ) : status.phase === 'apk-ready' ? (
        <Button label="立即安装" onPress={() => void installApkUpdate()} />
      ) : status.phase === 'apk-available' ? (
        <Button label="立即更新" onPress={() => void downloadApkUpdate()} />
      ) : status.phase === 'apk-error' ? (
        <>
          <Button label="重试下载" onPress={() => void downloadApkUpdate()} />
          <Button
            label="用浏览器下载"
            variant="outline"
            size="sm"
            onPress={handleBrowserDownload}
          />
        </>
      ) : status.phase === 'apk-downloading' ? (
        <Button label={`下载中 ${Math.round(status.progress * 100)}%`} loading />
      ) : status.phase === 'restarting' ? (
        <Button label="正在重启…" loading />
      ) : status.phase === 'checking' ? (
        <Button label="检查中…" loading />
      ) : status.phase === 'downloading' ? (
        <Button label="下载中…" loading />
      ) : status.phase !== 'unavailable' ? (
        <Button
          label="检查更新"
          disabled={isOffline || busy}
          onPress={() => void checkAndDownload()}
        />
      ) : null}
    </>
  );
}
