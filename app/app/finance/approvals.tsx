import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, SegmentedControl, type SegmentedOption, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner, toast } from '@/components/feedback';
import { ApprovalRiskCard } from '@/components/business';
import {
  approveWorkflowTask,
  fetchDoneApprovals,
  fetchPendingApprovals,
  rejectWorkflowTask,
} from '@/features/finance/api';
import { fmtDateTime, fmtMoney, WORKFLOW_TASK_STATUS_META } from '@/features/finance/format';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type ApprovalTab = 'pending' | 'done';

const TAB_OPTIONS: SegmentedOption<ApprovalTab>[] = [
  { value: 'pending', label: '待我审批' },
  { value: 'done', label: '我已审批' },
];

export default function FinanceApprovalsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const [tab, setTab] = useState<ApprovalTab>('pending');
  const [pendingPage, setPendingPage] = useState(1);
  const [donePage, setDonePage] = useState(1);
  const [comments, setComments] = useState<Record<number, string>>({});

  const pendingQuery = useQuery({
    queryKey: ['app-wf-pending', pendingPage],
    queryFn: () => fetchPendingApprovals(pendingPage),
    enabled: tab === 'pending',
  });

  const doneQuery = useQuery({
    queryKey: ['app-wf-done', donePage],
    queryFn: () => fetchDoneApprovals(donePage),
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
    mutationFn: ({ taskId, comment }: { taskId: number; comment: string }) =>
      approveWorkflowTask(taskId, comment),
    onSuccess: () => {
      toast.success('已通过', '审批通过，已流转至下一步或出纳待付队列');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('审批失败', err.message),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ taskId, comment }: { taskId: number; comment: string }) =>
      rejectWorkflowTask(taskId, comment),
    onSuccess: () => {
      toast.info('已驳回', '该申请已退回给业务员修改重提');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('驳回失败', err.message),
  });

  const activeQuery = tab === 'pending' ? pendingQuery : doneQuery;
  const items = activeQuery.data?.items ?? [];
  const total = activeQuery.data?.total ?? 0;
  const page = tab === 'pending' ? pendingPage : donePage;
  const setPage = tab === 'pending' ? setPendingPage : setDonePage;

  return (
    <ScreenScaffold
      scroll
      refreshing={activeQuery.isRefetching}
      onRefresh={() => void activeQuery.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="审批中心"
        subtitle="支持快捷风控审批，点击任意单据可下钻查看完整详情"
        onBack={() => safeBack(router)}
      />

      <SegmentedControl
        variant="brand"
        options={TAB_OPTIONS}
        value={tab}
        onChange={setTab}
        className="mb-4"
      />

      {activeQuery.isLoading ? (
        <LoadingState message={tab === 'pending' ? '正在加载待审批任务...' : '正在加载已审批记录...'} />
      ) : activeQuery.isError ? (
        <ErrorState
          title="加载失败"
          message={activeQuery.error instanceof Error ? activeQuery.error.message : '请检查网络后重试'}
          onRetry={() => void activeQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={tab === 'pending' ? '暂无待审批任务' : '暂无已审批记录'}
          description={
            tab === 'pending'
              ? '当前没有需要您处理的付款申请。'
              : '您审批通过或驳回的申请单将显示在这里，方便随时回看详情。'
          }
        />
      ) : (
        <View className="gap-4 pb-6">
          {tab === 'pending' ? (
            items.map((item) => {
              const rc = item.riskContext;
              const comment = comments[item.taskId] ?? '';
              return (
                <View key={item.taskId} className="gap-2.5">
                  <Pressable
                    onPress={() =>
                      router.push(`/finance/requests/${item.bizId}?taskId=${item.taskId}` as Href)
                    }
                    accessibilityRole="button"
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
                      <View className="rounded-2xl border border-border bg-surface p-4 flex-row items-center justify-between">
                        <Text variant="body-strong">{item.nodeName} · 单据 #{item.bizId}</Text>
                        <ChevronRight size={16} color={colors.foregroundTertiary} />
                      </View>
                    )}
                  </Pressable>

                  <View className="flex-row items-center justify-between px-1">
                    <Text variant="caption" tone="secondary">
                      节点：{item.nodeName} · 点击上方卡片查看审批轨迹与完整详情
                    </Text>
                    <Pressable
                      onPress={() =>
                        router.push(`/finance/requests/${item.bizId}?taskId=${item.taskId}` as Href)
                      }
                    >
                      <Text variant="caption" tone="brand" className="font-medium">
                        查看详情
                      </Text>
                    </Pressable>
                  </View>

                  <Input
                    value={comment}
                    onChangeText={(text) => setComments((prev) => ({ ...prev, [item.taskId]: text }))}
                    placeholder="审批意见（驳回必填）"
                  />

                  <View className="flex-row gap-3">
                    <Button
                      variant="outline"
                      className="flex-1"
                      disabled={isOffline || rejectMutation.isPending || approveMutation.isPending}
                      onPress={() => {
                        if (!comment.trim()) {
                          toast.warning('请填写原因', '驳回申请时请填写驳回原因');
                          return;
                        }
                        rejectMutation.mutate({ taskId: item.taskId, comment: comment.trim() });
                      }}
                    >
                      驳回
                    </Button>
                    <Button
                      className="flex-1"
                      disabled={isOffline || rejectMutation.isPending || approveMutation.isPending}
                      loading={approveMutation.isPending}
                      onPress={() =>
                        approveMutation.mutate({
                          taskId: item.taskId,
                          comment: comment.trim() || '同意',
                        })
                      }
                    >
                      同意付款
                    </Button>
                  </View>
                </View>
              );
            })
          ) : (
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {items.map((item, idx) => {
                const rc = item.riskContext;
                const statusMeta = WORKFLOW_TASK_STATUS_META[item.status] ?? {
                  label: item.status,
                  tone: 'neutral' as const,
                };
                return (
                  <React.Fragment key={item.taskId}>
                    {idx > 0 ? <Separator /> : null}
                    <Pressable
                      onPress={() => router.push(`/finance/requests/${item.bizId}` as Href)}
                      accessibilityRole="button"
                      className="p-4 gap-2 active:bg-surface-secondary"
                    >
                      <View className="flex-row items-start justify-between gap-2">
                        <View className="flex-1">
                          <Text variant="body-strong" numberOfLines={1}>
                            {rc ? rc.partyName : `单据 #${item.bizId}`}
                          </Text>
                          <Text variant="caption" tone="secondary" className="mt-0.5">
                            {rc ? `${rc.requestNo} · ${rc.expenseTypeName}` : item.nodeName}
                          </Text>
                        </View>
                        <View className="flex-row items-center gap-2">
                          {rc ? (
                            <Text variant="title-sm" tabular>
                              ¥ {fmtMoney(rc.requestAmount)}
                            </Text>
                          ) : null}
                          <ChevronRight size={16} color={colors.foregroundTertiary} />
                        </View>
                      </View>

                      {rc?.purpose ? (
                        <Text variant="body-sm" tone="secondary" numberOfLines={2}>
                          事由：{rc.purpose}
                        </Text>
                      ) : null}

                      <View className="flex-row items-center justify-between gap-2">
                        <View className="flex-row items-center gap-2">
                          <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                          <Text variant="caption" tone="secondary">
                            {item.nodeName}
                          </Text>
                        </View>
                        <Text variant="caption" tone="tertiary" tabular>
                          {fmtDateTime(item.actedAt || item.createdAt)}
                        </Text>
                      </View>

                      {item.comment ? (
                        <Text variant="caption" tone="secondary">
                          审批意见：{item.comment}
                        </Text>
                      ) : null}
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          )}

          {total > 20 ? (
            <View className="flex-row items-center justify-between pt-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </Button>
              <Text variant="caption" tone="secondary" tabular>
                第 {page} 页 · 共 {Math.max(1, Math.ceil(total / 20))} 页
              </Text>
              <Button
                size="sm"
                variant="outline"
                disabled={page * 20 >= total}
                onPress={() => setPage((p) => p + 1)}
              >
                下一页
              </Button>
            </View>
          ) : null}
        </View>
      )}
    </ScreenScaffold>
  );
}
