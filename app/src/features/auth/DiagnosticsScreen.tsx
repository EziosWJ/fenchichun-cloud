import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Settings } from 'lucide-react-native';
import { Button, Text } from '@/components/ui';
import {
  KeyValueGroup,
  PageHeader,
  ScreenScaffold,
  SectionCard,
  type KeyValueItem,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { OfflineBanner, toast } from '@/components/feedback';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { env } from '@/config/env';
import { logger } from '@/services/logger';
import { formatRuntimeDiagnostic } from '@/services/updates';
import { useUpdateStore } from '@/stores/updates';

export default function DiagnosticsScreen() {
  const router = useRouter();
  const { serverUrl, refreshContext, permissions } = useAuthStore();
  const { isOffline } = useNetworkStatus();
  const runtime = useUpdateStore((s) => s.runtime);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshContext();
    } finally {
      setRefreshing(false);
    }
  };

  const diagnosticItems = useMemo<KeyValueItem[]>(
    () => [
      { label: '运行环境', value: env.appEnv },
      { label: '应用版本', value: `v${env.appVersion}`, tabular: true },
      {
        label: '服务器',
        value: (
          <Text variant="body-sm" className="text-right font-medium" selectable>
            {serverUrl}
          </Text>
        ),
      },
      { label: '已授权权限', value: `${permissions.length} 项`, tabular: true },
      { label: '运行状态', value: formatRuntimeDiagnostic(runtime) },
    ],
    [serverUrl, permissions.length, runtime],
  );

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      contentClassName="gap-3 pt-3"
      header={
        <PageHeader variant="sticky" bordered title="运行与诊断" onBack={() => safeBack(router)} />
      }
      banner={isOffline ? <OfflineBanner message="离线，无法刷新账号与权限" /> : null}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      <SectionCard title="运行信息" icon={Settings}>
        <KeyValueGroup divided items={diagnosticItems} />
        {runtime.isEmergencyLaunch && runtime.emergencyLaunchReason ? (
          <View className="mt-3 rounded-xl bg-danger-subtle px-3.5 py-2.5">
            <Text variant="body-sm" tone="danger">
              {runtime.emergencyLaunchReason}
            </Text>
          </View>
        ) : null}
      </SectionCard>

      <View className="gap-2.5">
        <Button
          className="rounded-full"
          disabled={isOffline}
          loading={refreshing}
          label="刷新账号与权限"
          onPress={() => void refresh()}
        />
        <Button
          variant="tonal"
          className="rounded-full"
          label="清理诊断日志"
          onPress={() =>
            void logger
              .clearAll()
              .then(() => toast.success('已清理诊断日志'))
              .catch(() => toast.error('清理失败'))
          }
        />
      </View>
    </ScreenScaffold>
  );
}
