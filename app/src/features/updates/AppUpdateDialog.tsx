import React from 'react';
import { Modal, View } from 'react-native';
import { Button, Card, Text } from '@/components/ui';
import { formatApkSize } from '@/services/updates';
import type { ApkAvailableInfo, ApkUpdatePhase } from '@/services/updates';

export interface AppUpdateDialogProps {
  visible: boolean;
  apk: ApkAvailableInfo;
  phase: ApkUpdatePhase;
  progress: number;
  error: string;
  currentVersionName: string;
  currentVersionCode: number | null;
  onUpdate: () => void;
  onInstall: () => void;
  onRetry: () => void;
  onDismiss: () => void;
  onBrowserDownload: () => void;
}

export function AppUpdateDialog({
  visible,
  apk,
  phase,
  progress,
  error,
  currentVersionName,
  currentVersionCode,
  onUpdate,
  onInstall,
  onRetry,
  onDismiss,
  onBrowserDownload,
}: AppUpdateDialogProps) {
  const remoteVersion = apk.versionCode ? `v${apk.version}（${apk.versionCode}）` : `v${apk.version}`;
  const currentVersion = `当前版本 v${currentVersionName}${
    currentVersionCode ? `（${currentVersionCode}）` : ''
  }`;
  const sizeText = formatApkSize(apk.sizeBytes);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View className="flex-1 items-center justify-center bg-black/50 px-5">
        <Card className="w-full gap-4 p-5">
          <View className="gap-1">
            <Text variant="title-sm" className="font-semibold">
              {`发现新版本 ${remoteVersion}`}
            </Text>
            <Text variant="caption" tone="secondary">
              {currentVersion}
            </Text>
          </View>

          {apk.notes ? (
            <Text variant="body-sm" tone="secondary">
              {apk.notes}
            </Text>
          ) : null}

          <View className="gap-2 rounded-xl bg-surface-secondary p-3">
            <Text variant="caption" tone="tertiary" tabular>
              安装包 {sizeText ?? '—'}
              {apk.publishedAt ? ` · 发布 ${apk.publishedAt}` : ''}
            </Text>
          </View>

          {phase === 'downloading' ? (
            <View className="gap-2">
              <View className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                <View
                  className="h-2 rounded-full bg-brand"
                  style={{ width: `${Math.max(2, Math.round(progress * 100))}%` }}
                />
              </View>
              <Text variant="caption" tone="secondary" tabular>
                正在下载更新 {Math.round(progress * 100)}%
              </Text>
            </View>
          ) : null}

          {error ? (
            <View className="gap-2">
              <Text variant="body-sm" tone="danger">
                {error}
              </Text>
              <Button label="用浏览器下载" variant="outline" size="sm" onPress={onBrowserDownload} />
            </View>
          ) : null}

          <View className="flex-row gap-3">
            {phase !== 'downloading' ? (
              <View className="flex-1">
                <Button label="稍后" variant="secondary" onPress={onDismiss} />
              </View>
            ) : null}

            <View className="flex-1">
              {phase === 'ready' ? (
                <Button label="立即安装" onPress={onInstall} />
              ) : phase === 'error' ? (
                <Button label="重试下载" onPress={onRetry} />
              ) : (
                <Button
                  label={
                    phase === 'downloading'
                      ? `下载中 ${Math.round(progress * 100)}%`
                      : '立即更新'
                  }
                  onPress={onUpdate}
                  loading={phase === 'downloading'}
                  disabled={phase === 'downloading'}
                />
              )}
            </View>
          </View>
        </Card>
      </View>
    </Modal>
  );
}
