import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cloud, Files, Trash2 } from 'lucide-react-native';
import { Button } from '@/components/ui';
import {
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SectionCard,
  SectionHeader,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ConfirmDialog, toast } from '@/components/feedback';
import { useThemeColors } from '@/design-system';
import { useAuthStore } from '@/stores/auth';
import { draftRepository } from '@/services/storage';
import type { DraftRow } from '@/db/schema';

function formatUpdatedAt(value: number | string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function DraftsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { serverUrl, user } = useAuthStore();
  const [deleteTarget, setDeleteTarget] = useState<DraftRow | null>(null);

  const drafts = useQuery({
    queryKey: ['local', serverUrl, user?.id],
    enabled: !!user,
    networkMode: 'always',
    staleTime: 0,
    queryFn: () => draftRepository.listByDomain({ serverUrl, userId: user!.id }, 'payment'),
  });

  const removeMutation = useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => draftRepository.remove({ serverUrl, userId: user!.id }, id),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success('已删除本机草稿');
      void qc.invalidateQueries({ queryKey: ['local', serverUrl, user?.id] });
    },
    onError: (err: Error) => toast.error('删除失败', err.message),
  });

  const open = (path: string) => router.push(path as Href);
  const items = drafts.data ?? [];

  return (
    <ScreenScaffold
      scroll={false}
      maxWidth="form"
      header={<PageHeader variant="sticky" bordered title="草稿箱" onBack={() => safeBack(router)} />}
    >
      <View className="pt-3">
        <SectionCard contentPadding="none">
          <RecordRow
            icon={Cloud}
            iconColor={colors.moduleFinance}
            title="服务端付款草稿"
            onPress={() => open('/finance/requests?mine=1&draft=1')}
          />
        </SectionCard>
      </View>

      <View className="mt-4 flex-1">
        <SectionHeader title="本机草稿" className="mb-0 px-1" />
        <GroupedList
          data={items}
          keyExtractor={(item) => item.id}
          loading={drafts.isLoading}
          error={
            drafts.isError
              ? drafts.error instanceof Error
                ? drafts.error.message
                : '加载本机草稿失败'
              : null
          }
          onRetry={() => void drafts.refetch()}
          refreshing={drafts.isRefetching}
          onRefresh={() => void drafts.refetch()}
          total={items.length}
          unit="份"
          emptyTitle="暂无本机草稿"
          contentPaddingTop={8}
          renderItem={({ item: draft }) => (
            <RecordRow
              icon={Files}
              iconColor={colors.moduleSite}
              title={draft.title || '未命名草稿'}
              badge={{ label: '付款申请', tone: 'neutral' }}
              meta={formatUpdatedAt(draft.updatedAt)}
              onPress={() => open('/finance/requests?new=1&local=' + encodeURIComponent(draft.id))}
              footer={
                <View className="flex-row pt-0.5">
                  <Button
                    size="sm"
                    variant="tonal"
                    className="rounded-full"
                    leftIcon={<Trash2 size={14} color={colors.dangerForeground} />}
                    textClassName="text-danger-foreground"
                    disabled={removeMutation.isPending}
                    onPress={() => setDeleteTarget(draft)}
                  >
                    删除
                  </Button>
                </View>
              }
            />
          )}
        />
      </View>

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="删除本机草稿"
        description={`确认删除「${deleteTarget?.title || '未命名草稿'}」？删除后无法恢复。`}
        destructive
        confirmLabel="删除"
        loading={removeMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) removeMutation.mutate(deleteTarget.id);
        }}
      />
    </ScreenScaffold>
  );
}
