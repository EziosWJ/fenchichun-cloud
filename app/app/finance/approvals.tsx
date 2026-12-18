import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Stamp } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, SegmentedControl, type SegmentedOption, Text } from '@/components/ui';
import {
  BottomSheetModal,
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SectionCard,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { ApprovalRiskCard } from '@/components/business';
import {
  approveWorkflowTask,
  fetchDoneApprovals,
  fetchPendingApprovals,
  rejectWorkflowTask,
} from '@/features/finance/api';
import { fmtDateTime, fmtMoney, WORKFLOW_TASK_STATUS_META } from '@/features/finance/format';
import type { PendingTaskItem } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type ApprovalTab = 'pending' | 'done';

interface ApprovalSheetState {
  task: PendingTaskItem;
  mode: 'approve' | 'reject';
}

export default function FinanceApprovalsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const [tab, setTab] = useState<ApprovalTab>('pending');
  const [approvalSheet, setApprovalSheet] = useState<ApprovalSheetState | null>(null);
  const [comment, setComment] = useState('');

  const pendingQuery = useInfiniteQuery({
    queryKey: ['app-wf-pending'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchPendingApprovals(pageParam),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: tab === 'pending',
  });

  const doneQuery = useInfiniteQuery({
    queryKey: ['app-wf-done'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchDoneApprovals(pageParam),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: tab === 'done',
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-wf-pending'] });
    void qc.invalidateQueries({ queryKey: ['app-wf-done'] });
    void qc.invalidateQueries({ queryKey: ['app-fin-requests'] });
    void qc.invalidateQueries({ queryKey: ['app-cashier-queue'] });
    void qc.invalidateQueries({ queryKey: ['app-finance-dashboard'] });
  };

  const approveMutation = useMutation({
    mutationFn: ({ taskId, text }: { taskId: number; text: string }) =>
      approveWorkflowTask(taskId, text),
    onSuccess: () => {
      setApprovalSheet(null);
      setComment('');
      toast.success('已通过', '审批通过，已流转至下一步或出纳待付队列');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('审批失败', err.message),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ taskId, text }: { taskId: number; text: string }) =>
      rejectWorkflowTask(taskId, text),
    onSuccess: () => {
      setApprovalSheet(null);
      setComment('');
      toast.info('已驳回', '该申请已退回给业务员修改重提');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('驳回失败', err.message),
  });

  const pendingItems = useMemo(
    () => pendingQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [pendingQuery.data],
  );
  const pendingTotal = pendingQuery.data?.pages[0]?.total ?? 0;

  const doneItems = useMemo(
    () => doneQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [doneQuery.data],
  );
  const doneTotal = doneQuery.data?.pages[0]?.total ?? 0;

  const tabOptions = useMemo<SegmentedOption<ApprovalTab>[]>(
    () => [
      {
        value: 'pending',
        label: '待我审批',
        badge: pendingTotal > 0 ? pendingTotal : undefined,
      },
      { value: 'done', label: '我已审批' },
    ],
    [pendingTotal],
  );

  const openApprovalSheet = (task: PendingTaskItem, mode: 'approve' | 'reject') => {
    setComment('');
    setApprovalSheet({ task, mode });
  };

  const renderPendingCard = ({ item }: { item: PendingTaskItem }) => {
    const rc = item.riskContext;
    const detailHref = `/finance/requests/${item.bizId}?taskId=${item.taskId}` as Href;

    return (
      <View className="gap-2">
        <Pressable
          onPress={() => router.push(detailHref)}
          accessibilityRole="button"
          className="active:opacity-90"
        >
          {rc ? (
            <ApprovalRiskCard
              requestNo={rc.requestNo}
              companyName={rc.companyName}
              expenseTypeName={rc.expenseTypeName}
              partyName={rc.partyName}
              payeeBank={rc.payeeBank}
              payeeAccount={rc.payeeAccount}
              applicantName={rc.applicantName}
              deptName={rc.deptName}
              purpose={rc.purpose}
              requestAmount={rc.requestAmount}
              isOverBudget={rc.isOverBudget}
              overBudgetReason={rc.overBudgetReason}
              contract={rc.contract}
              partyGlobal={rc.partyGlobal}
            />
          ) : (
            <SectionCard contentPadding="none">
              <RecordRow
                icon={Stamp}
                iconColor={colors.moduleFinance}
                title={`单据 #${item.bizId}`}
                badge={{ label: item.nodeName, tone: 'info' }}
                meta={fmtDateTime(item.createdAt)}
                onPress={() => router.push(detailHref)}
              />
            </SectionCard>
          )}
        </Pressable>

        <View className="flex-row items-center justify-between gap-3 px-1">
          <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
            节点 · {item.nodeName}
          </Text>
          <View className="flex-row items-center gap-2">
            <Button
              size="sm"
              variant="tonal"
              className="min-h-[38px] rounded-full px-4"
              textClassName="text-danger-foreground"
              disabled={isOffline || rejectMutation.isPending || approveMutation.isPending}
              onPress={() => openApprovalSheet(item, 'reject')}
            >
              驳回
            </Button>
            <Button
              size="sm"
              variant="primary"
              className="min-h-[38px] rounded-full px-4"
              disabled={isOffline || rejectMutation.isPending || approveMutation.isPending}
              onPress={() => openApprovalSheet(item, 'approve')}
            >
              同意付款
            </Button>
          </View>
        </View>
      </View>
    );
  };

  const renderDoneRow = ({ item }: { item: PendingTaskItem }) => {
    const rc = item.riskContext;
    const statusMeta = WORKFLOW_TASK_STATUS_META[item.status] ?? {
      label: item.status,
      tone: 'neutral' as const,
    };
    const metaParts = [
      rc?.requestNo,
      rc?.expenseTypeName,
      item.nodeName,
      item.comment ? `意见：${item.comment}` : undefined,
    ].filter(Boolean);

    return (
      <RecordRow
        icon={Stamp}
        iconColor={colors.moduleFinance}
        title={rc ? rc.partyName : `单据 #${item.bizId}`}
        badge={statusMeta}
        primaryValue={rc ? `¥ ${fmtMoney(rc.requestAmount)}` : undefined}
        subtitle={rc?.purpose}
        meta={metaParts.join(' · ')}
        metaRight={fmtDateTime(item.actedAt || item.createdAt)}
        onPress={() => router.push(`/finance/requests/${item.bizId}` as Href)}
      />
    );
  };

  const sheetBusy = approveMutation.isPending || rejectMutation.isPending;

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="审批中心"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="pb-2.5">
          <SegmentedControl
            variant="navy"
            options={tabOptions}
            value={tab}
            onChange={setTab}
          />
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {tab === 'pending' ? (
        pendingQuery.isLoading ? (
          <ListSkeleton count={3} showIcon={false} showMetaBar className="pt-3" />
        ) : pendingQuery.isError ? (
          <View className="pt-3">
            <ErrorState
              title="加载失败"
              message={
                pendingQuery.error instanceof Error ? pendingQuery.error.message : '请检查网络后重试'
              }
              onRetry={() => void pendingQuery.refetch()}
            />
          </View>
        ) : (
          <FlatList
            data={pendingItems}
            keyExtractor={(item) => String(item.taskId)}
            renderItem={renderPendingCard}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, paddingTop: 12, paddingBottom: 32, gap: 14 }}
            refreshControl={
              <RefreshControl
                refreshing={pendingQuery.isRefetching && !pendingQuery.isFetchingNextPage}
                onRefresh={() => void pendingQuery.refetch()}
                tintColor={colors.brand}
                colors={[colors.brand]}
              />
            }
            onEndReachedThreshold={0.35}
            onEndReached={() => {
              if (pendingQuery.hasNextPage && !pendingQuery.isFetchingNextPage) {
                void pendingQuery.fetchNextPage();
              }
            }}
            ListHeaderComponent={
              pendingItems.length > 0 ? (
                <View className="flex-row items-center justify-between px-1">
                  <Text variant="caption" tone="secondary" tabular>
                    共 {pendingTotal} 笔待审批
                  </Text>
                  <Text variant="caption" tone="tertiary" tabular>
                    已加载 {pendingItems.length} 笔
                  </Text>
                </View>
              ) : undefined
            }
            ListEmptyComponent={<EmptyState title="暂无待审批任务" />}
            ListFooterComponent={
              pendingItems.length > 0 &&
              (pendingQuery.isFetchingNextPage || !pendingQuery.hasNextPage) ? (
                <View className="items-center py-3">
                  {pendingQuery.isFetchingNextPage ? (
                    <ActivityIndicator size="small" color={colors.brand} />
                  ) : (
                    <Text variant="caption" tone="tertiary" tabular>
                      已显示全部 {pendingTotal} 笔
                    </Text>
                  )}
                </View>
              ) : undefined
            }
          />
        )
      ) : (
        <GroupedList
          data={doneItems}
          keyExtractor={(item) => String(item.taskId)}
          renderItem={renderDoneRow}
          loading={doneQuery.isLoading}
          error={
            doneQuery.isError
              ? doneQuery.error instanceof Error
                ? doneQuery.error.message
                : '请检查网络后重试'
              : null
          }
          onRetry={() => void doneQuery.refetch()}
          refreshing={doneQuery.isRefetching && !doneQuery.isFetchingNextPage}
          onRefresh={() => void doneQuery.refetch()}
          hasNextPage={doneQuery.hasNextPage}
          fetchingNextPage={doneQuery.isFetchingNextPage}
          onEndReached={() => void doneQuery.fetchNextPage()}
          total={doneTotal}
          unit="笔"
          emptyTitle="暂无已审批记录"
        />
      )}

      <BottomSheetModal
        visible={approvalSheet !== null}
        title={approvalSheet?.mode === 'reject' ? '驳回付款申请' : '同意付款申请'}
        subtitle={
          approvalSheet
            ? `${approvalSheet.task.riskContext?.partyName ?? `单据 #${approvalSheet.task.bizId}`}${
                approvalSheet.task.riskContext
                  ? ` · ¥${fmtMoney(approvalSheet.task.riskContext.requestAmount)}`
                  : ''
              }`
            : undefined
        }
        onClose={() => {
          if (!sheetBusy) setApprovalSheet(null);
        }}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={sheetBusy}
              onPress={() => setApprovalSheet(null)}
            />
            <Button
              label={approvalSheet?.mode === 'reject' ? '确认驳回' : '确认同意'}
              variant={approvalSheet?.mode === 'reject' ? 'destructive' : 'primary'}
              size="sm"
              className="flex-[1.5] rounded-full"
              loading={sheetBusy}
              onPress={() => {
                if (!approvalSheet) return;
                if (approvalSheet.mode === 'reject') {
                  if (!comment.trim()) {
                    toast.warning('请填写原因', '驳回申请时请填写驳回原因');
                    return;
                  }
                  rejectMutation.mutate({
                    taskId: approvalSheet.task.taskId,
                    text: comment.trim(),
                  });
                } else {
                  approveMutation.mutate({
                    taskId: approvalSheet.task.taskId,
                    text: comment.trim() || '同意',
                  });
                }
              }}
            />
          </View>
        }
      >
        <View className="pb-2">
          <Input
            label={approvalSheet?.mode === 'reject' ? '驳回原因 *' : '审批意见（选填）'}
            value={comment}
            onChangeText={setComment}
            placeholder={approvalSheet?.mode === 'reject' ? '请填写驳回原因' : '默认“同意”'}
            multiline
            clearable
          />
        </View>
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
