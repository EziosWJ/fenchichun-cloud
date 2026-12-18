import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Text } from '@/components/ui';
import { ScreenScaffold, PageHeader, SearchableSelect } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { LoadingState, ErrorState } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { preferencesKey, usePreferences, savePreferences } from '@/features/workspace/api';
import { ModuleIcon } from '@/features/workspace/ModuleIcon';
import {
  getAccessibleModules,
  defaultFavorites,
  resolvePreferences,
  type Preferences,
} from '@/features/workspace/modules';

export default function Favorites() {
  const q = usePreferences();
  const router = useRouter();
  return (
    <ScreenScaffold scroll maxWidth="form">
      {q.data ? (
        <Editor initial={q.data} />
      ) : (
        <>
          <PageHeader title="管理常用应用" onBack={() => safeBack(router)} />
          {q.error ? (
            <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
          ) : (
            <LoadingState />
          )}
        </>
      )}
    </ScreenScaffold>
  );
}
function Editor({ initial }: { initial: Preferences }) {
  const user = useAuthStore((s) => s.user)!;
  const version = useAuthStore((s) => s.sessionVersion);
  const router = useRouter();
  const client = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const allowed = getAccessibleModules(user);
  const [ids, set] = useState<string[]>(() =>
    resolvePreferences(user, initial).favorites.map((m) => m.id),
  );
  const [primary, choose] = useState<string | null>(
    resolvePreferences(user, initial).primary?.id ?? null,
  );
  const save = useMutation({
    mutationFn: savePreferences,
    onSuccess: (data) => {
      if (useAuthStore.getState().sessionVersion !== version) return;
      client.setQueryData(preferencesKey(version), data);
      safeBack(router);
    },
  });
  return (
    <>
      <PageHeader
        title="管理常用应用"
        onBack={() => safeBack(router)}
        rightSlot={
          <Button
            label="保存"
            disabled={isOffline}
            loading={save.isPending}
            onPress={() => save.mutate({ moduleIds: ids, primaryAction: primary })}
          />
        }
      />
      {isOffline ? <Text tone="offline">离线，联网后可保存</Text> : null}
      {save.error ? <Text tone="danger">{save.error.message}</Text> : null}
      <View className="gap-3">
        <Text variant="body-strong">已选 {ids.length} / 8</Text>
        {ids.map((id, i) => {
          const m = allowed.find((a) => a.id === id)!;
          return (
            <View key={id} className="flex-row flex-wrap gap-2 items-center">
              <ModuleIcon module={m} />
              <Text className="flex-1">{m.title}</Text>
              <Button
                variant="ghost"
                accessibilityLabel={'上移' + m.title}
                disabled={!i}
                label="上移"
                onPress={() => {
                  const next = [...ids];
                  next.splice(i, 1);
                  next.splice(i - 1, 0, id);
                  set(next);
                }}
              />
              <Button
                variant="ghost"
                accessibilityLabel={'移除' + m.title}
                label="移除"
                onPress={() => set(ids.filter((v) => v !== id))}
              />
            </View>
          );
        })}
        <Button
          variant="secondary"
          label="恢复默认"
          onPress={() => {
            set(defaultFavorites(user).map((m) => m.id));
            choose(null);
          }}
        />
        <Text variant="body-strong">首选操作</Text>
        <SearchableSelect
          clearable
          value={primary ?? undefined}
          placeholder="按岗位自动选择"
          options={allowed.map((m) => ({ value: m.id, label: m.title }))}
          onChange={(v) => choose(v ?? null)}
        />
        <Text variant="body-strong">可添加</Text>
        {allowed
          .filter((m) => !ids.includes(m.id))
          .map((m) => (
            <View key={m.id} className="flex-row gap-3 items-center">
              <ModuleIcon module={m} />
              <Text className="flex-1">{m.title}</Text>
              <Button
                variant="ghost"
                disabled={ids.length >= 8}
                label="添加"
                accessibilityLabel={'添加' + m.title}
                onPress={() => set([...ids, m.id])}
              />
            </View>
          ))}
      </View>
    </>
  );
}
