import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Text } from '@/components/ui';
import { KeyValueGroup, ProgressBar, type KeyValueItem } from '@/components/shared';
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
  const refreshHotUpdate = useUpdateStore((s) => s.refreshHotUpdate);
  const applyUpdate = useUpdateStore((s) => s.applyUpdate);
  const downloadApkUpdate = useUpdateStore((s) => s.downloadApkUpdate);
  const installApkUpdate = useUpdateStore((s) => s.installApkUpdate);
  const openApkDownload = useUpdateStore((s) => s.openApkDownload);
  const [hotRefreshing, setHotRefreshing] = useState(false);
  const [hotNotice, setHotNotice] = useState<{ ok: boolean; message: string } | null>(null);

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

  const handleRefreshHot = async () => {
    if (hotRefreshing) return;
    setHotRefreshing(true);
    setHotNotice(null);
    try {
      setHotNotice(await refreshHotUpdate());
    } finally {
      setHotRefreshing(false);
    }
  };

  const versionItems: KeyValueItem[] = [
    { label: '应用名称', value: brand.brandName },
    {
      label: '当前版本',
      value:
        Platform.OS !== 'web' && runtime.androidVersionCode
          ? `v${runtime.appVersion}（${runtime.androidVersionCode}）`
          : `v${runtime.appVersion}`,
      tabular: true,
    },
  ];

  if (Platform.OS === 'web') {
    return <KeyValueGroup divided items={versionItems} />;
  }

  return (
    <View className="gap-3">
      <KeyValueGroup divided items={versionItems} />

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
        <Text variant="body-sm" tone="secondary" tabular>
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
        <View className="gap-1">
          <Text variant="body-sm" tabular>
            {`发现新版本 v${status.apk.version}${apkSize ? ` · ${apkSize}` : ''}`}
          </Text>
          {status.apk.notes ? (
            <Text variant="body-sm" tone="secondary">
              {status.apk.notes}
            </Text>
          ) : null}
        </View>
      ) : null}

      {status.phase === 'apk-downloading' ? (
        <View className="gap-2">
          <Text variant="body-sm" tone="secondary" tabular>
            正在下载更新 {Math.round(status.progress * 100)}%
          </Text>
          <ProgressBar ratio={status.progress} tone="brand" />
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

      {!hotRefreshing ? (
        status.phase === 'ready' ? (
          <Button className="rounded-full" label="立即重启更新" onPress={() => void applyUpdate()} />
        ) : status.phase === 'apk-ready' ? (
          <Button className="rounded-full" label="立即安装" onPress={() => void installApkUpdate()} />
        ) : status.phase === 'apk-available' ? (
          <Button
            className="rounded-full"
            label="立即更新"
            onPress={() => void downloadApkUpdate()}
          />
        ) : status.phase === 'apk-error' ? (
          <View className="gap-2">
            <Button
              className="rounded-full"
              label="重试下载"
              onPress={() => void downloadApkUpdate()}
            />
            <Button
              className="rounded-full"
              label="用浏览器下载"
              variant="tonal"
              size="sm"
              onPress={handleBrowserDownload}
            />
          </View>
        ) : status.phase === 'apk-downloading' ? (
          <Button
            className="rounded-full"
            label={`下载中 ${Math.round(status.progress * 100)}%`}
            loading
          />
        ) : status.phase === 'restarting' ? (
          <Button className="rounded-full" label="正在重启…" loading />
        ) : status.phase === 'checking' ? (
          <Button className="rounded-full" label="检查中…" loading />
        ) : status.phase === 'downloading' ? (
          <Button className="rounded-full" label="下载中…" loading />
        ) : status.phase !== 'unavailable' ? (
          <Button
            className="rounded-full"
            label="检查更新"
            disabled={isOffline || busy}
            onPress={() => void checkAndDownload()}
          />
        ) : null
      ) : null}

      <Button
        className="rounded-full"
        variant="secondary"
        label={hotRefreshing ? '刷新中…' : '刷新热更'}
        loading={hotRefreshing}
        disabled={isOffline || hotRefreshing}
        onPress={() => void handleRefreshHot()}
      />

      {hotNotice ? (
        <Text variant="body-sm" tone={hotNotice.ok ? 'secondary' : 'danger'}>
          {hotNotice.message}
        </Text>
      ) : null}
    </View>
  );
}
