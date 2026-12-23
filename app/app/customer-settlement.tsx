import React, { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, RefreshCw } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Card, Input, SegmentedControl, type SegmentedOption, Text } from '@/components/ui';
import { EmptyState, ErrorState, LoadingState, toast } from '@/components/feedback';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import {
  csApprove,
  csPay,
  csReject,
  csRequest,
  csRequests,
  csResubmit,
  csWithdraw,
  uploadVoucher,
  type CSRequest,
  type CSRequestStatus,
} from '@/features/customer-settlement/api';
import { fmtDateTime, fmtMoney } from '@/features/finance/format';
import { useAuthStore } from '@/stores/auth';

const STATUS_META: Record<CSRequestStatus, { label: string; className: string }> = {
  PENDING: { label: '待审核', className: 'text-info-foreground' },
  REJECTED: { label: '已驳回', className: 'text-danger-foreground' },
  APPROVED: { label: '待支付', className: 'text-warning-foreground' },
  PAID: { label: '已支付', className: 'text-success-foreground' },
  WITHDRAWN: { label: '已撤销', className: 'text-foreground-tertiary' },
};

type StatusTab = 'ALL' | CSRequestStatus;

const TAB_OPTIONS: SegmentedOption<StatusTab>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'PENDING', label: '待审核' },
  { value: 'APPROVED', label: '待支付' },
  { value: 'PAID', label: '已支付' },
];

function weightText(milliTonne: number): string {
  return `${(milliTonne / 1000).toFixed(3)} 吨`;
}

function VoucherCameraModal({
  visible,
  onCaptured,
  onClose,
}: {
  visible: boolean;
  onCaptured: (uri: string) => void;
  onClose: () => void;
}) {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [capturing, setCapturing] = useState(false);

  const takePhoto = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.7 });
      if (photo?.uri) onCaptured(photo.uri);
    } catch {
      toast.error('拍照失败', '请重试');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-black">
        {!permission ? (
          <View className="flex-1 items-center justify-center">
            <Text className="text-white">正在检查相机权限…</Text>
          </View>
        ) : !permission.granted ? (
          <View className="flex-1 items-center justify-center gap-4 px-6">
            <Text className="text-center text-white">支付凭证拍照需要相机权限</Text>
            {permission.canAskAgain ? (
              <Button label="授权相机" onPress={() => void requestPermission()} />
            ) : (
              <Button label="返回" variant="secondary" onPress={onClose} />
            )}
          </View>
        ) : (
          <>
            <CameraView ref={cameraRef} style={{ flex: 1 }} facing="back" />
            <View className="flex-row items-center justify-between gap-4 bg-black/80 px-6 pb-10 pt-4">
              <Button label="取消" variant="secondary" onPress={onClose} />
              <Button label={capturing ? '上传中…' : '拍摄凭证'} loading={capturing} onPress={() => void takePhoto()} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

export default function CustomerSettlementScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const permissions = useAuthStore((state) => state.permissions);
  const can = (code: string) => permissions.includes(code);
  const [statusTab, setStatusTab] = useState<StatusTab>('ALL');
  const [page, setPage] = useState(1);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [voucherIds, setVoucherIds] = useState<number[]>([]);
  const [paying, setPaying] = useState(false);

  const listQuery = useQuery({
    queryKey: ['app-cs-requests', statusTab, page],
    queryFn: () =>
      csRequests({ page, pageSize: 20, status: statusTab === 'ALL' ? undefined : statusTab }),
  });
  const detailQuery = useQuery({
    queryKey: ['app-cs-request', activeId],
    queryFn: () => csRequest(activeId as number),
    enabled: activeId != null,
  });
  const detail = detailQuery.data;
  const records = useMemo(() => listQuery.data?.records ?? [], [listQuery.data]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['app-cs-requests'] });
    await qc.invalidateQueries({ queryKey: ['app-cs-request'] });
  };

  const closeDetail = () => {
    setActiveId(null);
    setRejectMode(false);
    setRejectReason('');
    setVoucherIds([]);
    setCameraOpen(false);
  };

  const openDetail = (item: CSRequest) => {
    setVoucherIds([]);
    setRejectMode(false);
    setRejectReason('');
    setActiveId(item.id);
  };

  const runAction = async (action: () => Promise<unknown>, title: string, msg: string) => {
    try {
      await action();
      toast.success(title, msg);
      await refresh();
    } catch (error) {
      toast.error('操作失败', error instanceof Error ? error.message : '请稍后重试');
    }
  };

  const captureVoucher = async (uri: string) => {
    setCameraOpen(false);
    if (voucherIds.length >= 5) {
      toast.error('凭证数量超限', '最多上传 5 张支付凭证');
      return;
    }
    try {
      const id = await uploadVoucher(uri);
      setVoucherIds((prev) => [...prev, id].slice(0, 5));
      toast.success('凭证已上传', `已添加 ${Math.min(voucherIds.length + 1, 5)}/5 张`);
    } catch (error) {
      toast.error('上传失败', error instanceof Error ? error.message : '请重试');
    }
  };

  const submitPay = async () => {
    if (!detail || voucherIds.length === 0) {
      toast.error('请先拍摄上传支付凭证');
      return;
    }
    setPaying(true);
    try {
      await csPay(detail.id, voucherIds);
      toast.success('支付已完成', `${fmtMoney(detail.totalAmount)} 元`);
      await refresh();
    } catch (error) {
      toast.error('支付失败', error instanceof Error ? error.message : '请稍后重试');
    } finally {
      setPaying(false);
    }
  };

  const activeActions = detail ? (
    <View className="flex-row flex-wrap gap-2">
      {detail.status === 'PENDING' && can('customer-settlement:approve') ? (
        <>
          <Button
            label="同意"
            onPress={() => void runAction(() => csApprove(detail.id), '审批通过', '已流转至出纳待支付')}
          />
          <Button label="驳回" variant="secondary" onPress={() => setRejectMode(true)} />
        </>
      ) : null}
      {detail.status === 'PENDING' && can('customer-settlement:request') ? (
        <Button
          label="撤销"
          variant="secondary"
          onPress={() => void runAction(() => csWithdraw(detail.id), '已撤销', '过磅单已释放为未结算')}
        />
      ) : null}
      {detail.status === 'REJECTED' && can('customer-settlement:request') ? (
        <>
          <Button label="重新提交" onPress={() => void runAction(() => csResubmit(detail.id), '已重新提交', '等待总经理审批')} />
          <Button
            label="作废"
            variant="secondary"
            onPress={() => void runAction(() => csWithdraw(detail.id), '已作废', '过磅单已释放为未结算')}
          />
        </>
      ) : null}
    </View>
  ) : null;

  return (
    <ScreenScaffold scroll refreshing={listQuery.isFetching} onRefresh={() => void refresh()}>
      <PageHeader
        title="客户结算"
        subtitle="付款申请审批与支付"
        onBack={() => router.back()}
        rightSlot={
          <Pressable
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="刷新"
            hitSlop={8}
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-xl active:bg-surface-secondary"
          >
            <RefreshCw size={18} color={colors.foregroundSecondary} />
          </Pressable>
        }
      />

      <SegmentedControl
        className="mb-4"
        size="sm"
        options={TAB_OPTIONS}
        value={statusTab}
        onChange={(next) => {
          setStatusTab(next);
          setPage(1);
        }}
      />

      {detail ? (
        <Card className="mb-4 gap-3 rounded-2xl p-4">
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="body-strong" className="flex-1 font-semibold">
              {detail.requestNo}
            </Text>
            <View className="flex-row items-center gap-2">
              <Text variant="caption" className={STATUS_META[detail.status]?.className}>
                {STATUS_META[detail.status]?.label ?? detail.status}
              </Text>
              <Pressable onPress={closeDetail} accessibilityRole="button" accessibilityLabel="收起详情">
                <Text variant="caption" tone="brand">收起</Text>
              </Pressable>
            </View>
          </View>
          <Text variant="caption" tone="secondary">
            {detail.partyName} · {detail.direction === 'inbound' ? '入厂' : '出厂'} · {detail.totalCount} 笔 ·{' '}
            {weightText(detail.totalWeightMilliTonne)} · {fmtMoney(detail.totalAmount)} 元
          </Text>
          {detail.rejectReason ? (
            <Text variant="caption" tone="danger">驳回原因：{detail.rejectReason}</Text>
          ) : null}
          {detail.items?.map((item) => (
            <View key={item.id} className="rounded-xl bg-surface-secondary px-3 py-2">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="caption" className="font-medium">{item.ticketNo}</Text>
                <Text variant="caption" tone="secondary">{item.businessDate}</Text>
              </View>
              <View className="mt-1 flex-row items-center justify-between gap-2">
                <Text variant="caption" tone="secondary">
                  {item.materialName} · 毛重 {weightText(item.grossMilliTonne ?? 0)} · 皮重 {weightText(item.tareMilliTonne ?? 0)} · 扣除 {weightText(item.deductionMilliTonne ?? 0)} · 入库数量 {weightText(item.weightMilliTonne)}
                </Text>
                <Text variant="caption" tone="secondary">单价 {item.unitPrice} · {item.amount} 元</Text>
              </View>
            </View>
          ))}
          {activeActions}
          {detail.status === 'APPROVED' && can('customer-settlement:cashier') ? (
            <View className="gap-2 rounded-xl border border-border p-3">
              <Text variant="body-sm" className="font-medium">支付凭证（最多 5 张，PNG/JPG）</Text>
              <Text variant="caption" tone="secondary">已上传 {voucherIds.length}/5 张</Text>
              <View className="flex-row gap-2">
                <Button
                  label="拍摄凭证"
                  variant="secondary"
                  disabled={voucherIds.length >= 5 || paying}
                  onPress={() => setCameraOpen(true)}
                />
                <Button
                  label={paying ? '支付中…' : '完成支付'}
                  loading={paying}
                  disabled={voucherIds.length === 0}
                  onPress={() => void submitPay()}
                />
              </View>
            </View>
          ) : null}
          {detail.voucherFileIds?.length > 0 ? (
            <Text variant="caption" tone="secondary">已上传凭证 {detail.voucherFileIds.length} 张</Text>
          ) : null}
          {detail.events?.map((event) => (
            <Text key={event.id} variant="caption" tone="tertiary">
              {fmtDateTime(event.createdAt)} · {event.actorName || '系统'} · {event.message || event.action}
            </Text>
          ))}
        </Card>
      ) : null}

      {listQuery.isLoading ? (
        <LoadingState message="正在读取结算申请…" />
      ) : listQuery.isError ? (
        <ErrorState message="读取客户结算申请失败" onRetry={() => void listQuery.refetch()} />
      ) : records.length === 0 ? (
        <EmptyState title="暂无付款申请" />
      ) : (
        <View className="gap-3">
          {records.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => openDetail(item)}
              accessibilityRole="button"
              accessibilityLabel={`付款申请 ${item.requestNo}`}
              className={`rounded-2xl border border-border bg-surface p-4 active:bg-surface-secondary ${
                activeId === item.id ? 'border-brand' : ''
              }`}
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="body-sm" className="flex-1 font-medium">{item.requestNo}</Text>
                <View className="flex-row items-center gap-1">
                  <Text variant="caption" className={STATUS_META[item.status]?.className}>
                    {STATUS_META[item.status]?.label ?? item.status}
                  </Text>
                  <ChevronRight size={14} color={colors.foregroundTertiary} />
                </View>
              </View>
              <Text variant="body-strong" className="mt-1 font-semibold">{item.partyName}</Text>
              <Text variant="caption" tone="secondary" className="mt-1">
                {item.direction === 'inbound' ? '入厂' : '出厂'} · {item.totalCount} 笔 · {weightText(item.totalWeightMilliTonne)} · {fmtMoney(item.totalAmount)} 元
              </Text>
              <Text variant="caption" tone="tertiary" className="mt-1">
                {item.createdByName} · {fmtDateTime(item.createdAt)}
              </Text>
            </Pressable>
          ))}
          <View className="flex-row justify-between gap-3">
            <Button label="上一页" variant="secondary" disabled={page <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))} className="flex-1" />
            <Button
              label="下一页"
              variant="secondary"
              disabled={page * 20 >= (listQuery.data?.total ?? 0)}
              onPress={() => setPage((p) => p + 1)}
              className="flex-1"
            />
          </View>
        </View>
      )}

      <Modal visible={rejectMode} transparent animationType="fade" onRequestClose={() => setRejectMode(false)}>
        <View className="flex-1 justify-center bg-black/50 px-5">
          <View className="gap-3 rounded-2xl bg-surface p-4">
            <Text variant="body-strong" className="font-semibold">驳回付款申请</Text>
            <Input
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="请填写驳回原因"
              multiline
            />
            <View className="flex-row gap-2">
              <Button label="取消" variant="secondary" className="flex-1" onPress={() => setRejectMode(false)} />
              <Button
                label="确认驳回"
                variant="destructive"
                className="flex-1"
                disabled={!rejectReason.trim()}
                onPress={() => {
                  if (!detail) return;
                  const id = detail.id;
                  const reason = rejectReason.trim();
                  setRejectMode(false);
                  void runAction(() => csReject(id, reason), '已驳回', '财务可修改后重新提交');
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      <VoucherCameraModal
        visible={cameraOpen}
        onCaptured={(uri) => void captureVoucher(uri)}
        onClose={() => setCameraOpen(false)}
      />
    </ScreenScaffold>
  );
}
