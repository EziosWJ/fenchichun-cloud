import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, ChevronUp, RefreshCw, Search } from 'lucide-react-native';
import { buildApiPrefixUrl } from '@/config/env';
import { useThemeColors } from '@/design-system';
import { Button, Card, Input, SegmentedControl, type SegmentedOption, Text } from '@/components/ui';
import { EmptyState, ErrorState, LoadingState, toast } from '@/components/feedback';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import { getApiBaseUrl } from '@/services/api';
import {
  csApprove,
  csPay,
  csPrices,
  csReject,
  csRequest,
  csRequests,
  csResubmit,
  csTickets,
  csWithdraw,
  pickVoucherFiles,
  uploadVoucher,
  type CSRequest,
  type CSRequestItem,
  type CSRequestStatus,
  type CSTicket,
  type VoucherFile,
} from '@/features/customer-settlement/api';
import { fmtDateTime, fmtMoney } from '@/features/finance/format';
import { ProofPreviewModal, type ProofPreviewItem } from '@/features/settlement/ProofPreviewModal';
import { useAuthStore } from '@/stores/auth';

const STATUS_META: Record<CSRequestStatus, { label: string; className: string }> = {
  PENDING: { label: '待审核', className: 'text-info-foreground' },
  REJECTED: { label: '已驳回', className: 'text-danger-foreground' },
  APPROVED: { label: '待支付', className: 'text-warning-foreground' },
  PAID: { label: '已支付', className: 'text-success-foreground' },
  WITHDRAWN: { label: '已撤销', className: 'text-foreground-tertiary' },
};

const EVENT_META: Record<string, { label: string; pill: string; text: string }> = {
  CREATE: { label: '提交', pill: 'bg-info-subtle', text: 'text-info-foreground' },
  WITHDRAW: { label: '撤销', pill: 'bg-surface-secondary', text: 'text-foreground-tertiary' },
  APPROVE: { label: '同意', pill: 'bg-success-subtle', text: 'text-success-foreground' },
  REJECT: { label: '驳回', pill: 'bg-danger-subtle', text: 'text-danger-foreground' },
  RESUBMIT: { label: '重提', pill: 'bg-warning-subtle', text: 'text-warning-foreground' },
  PAY: { label: '支付', pill: 'bg-success-subtle', text: 'text-success-foreground' },
  NOTIFY: { label: '通知', pill: 'bg-surface-secondary', text: 'text-foreground-secondary' },
};

type StatusTab = 'ALL' | CSRequestStatus;

const TAB_OPTIONS: SegmentedOption<StatusTab>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'PENDING', label: '待审' },
  { value: 'APPROVED', label: '待付' },
  { value: 'PAID', label: '已付' },
  { value: 'REJECTED', label: '驳回' },
  { value: 'WITHDRAWN', label: '撤销' },
];

const PAGE_SIZE_OPTIONS: SegmentedOption<string>[] = [
  { value: '10', label: '10' },
  { value: '20', label: '20' },
  { value: '50', label: '50' },
];

const PAYMENT_METHOD_OPTIONS: SegmentedOption<string>[] = [
  { value: '银行转账', label: '银行转账' },
  { value: '现金', label: '现金' },
  { value: '其他', label: '其他' },
];

function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [delay, value]);
  return debounced;
}

function MiniPager({
  page,
  total,
  pageSize,
  onPageChange,
  disabled = false,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const currentPage = Math.min(page, totalPages);
  return (
    <View className="flex-row items-center justify-between gap-2">
      <Button
        label="上一页"
        variant="secondary"
        size="sm"
        disabled={disabled || currentPage <= 1}
        onPress={() => onPageChange(Math.max(1, currentPage - 1))}
        className="flex-1"
      />
      <Text variant="caption" tone="secondary" tabular>
        第 {currentPage} / {totalPages} 页
      </Text>
      <Button
        label="下一页"
        variant="secondary"
        size="sm"
        disabled={disabled || currentPage >= totalPages}
        onPress={() => onPageChange(Math.min(totalPages, currentPage + 1))}
        className="flex-1"
      />
    </View>
  );
}

function weightText(milliTonne: number): string {
  return `${(milliTonne / 1000).toFixed(3)} 吨`;
}

function priceKeyOf(date: string, materialCode: string): string {
  return `${date}\u0000${materialCode}`;
}

function lineAmountCents(weightMilliTonne: number, priceCents: number): number {
  if (weightMilliTonne <= 0 || priceCents <= 0) return 0;
  return Math.floor((weightMilliTonne * priceCents + 500) / 1000);
}

function amountText(cents: number): string {
  return (cents / 100).toFixed(2);
}

function ticketFromRequestItem(request: CSRequest, item: CSRequestItem): CSTicket {
  return {
    id: item.ticketId,
    ticketNo: item.ticketNo,
    plate: item.plate ?? '',
    siteCode: item.siteCode ?? '',
    siteName: '',
    partyCode: request.partyCode,
    partyName: request.partyName,
    materialCode: item.materialCode ?? '',
    materialName: item.materialName,
    materialSpec: item.materialSpec ?? '',
    direction: item.direction ?? request.direction,
    businessDate: item.businessDate,
    grossMilliTonne: item.grossMilliTonne ?? 0,
    tareMilliTonne: item.tareMilliTonne ?? 0,
    deductionMilliTonne: item.deductionMilliTonne ?? 0,
    weightMilliTonne: item.weightMilliTonne,
    settled: true,
    settledRequestId: request.id,
    settledRequestNo: request.requestNo,
  };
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
  const { requestId: requestIdParam } = useLocalSearchParams<{ requestId?: string }>();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const permissions = useAuthStore((state) => state.permissions);
  const session = useAuthStore((state) => state.session);
  const can = (code: string) => permissions.includes(code);
  const [statusTab, setStatusTab] = useState<StatusTab>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keywordInput, setKeywordInput] = useState('');
  const keyword = useDebouncedValue(keywordInput.trim(), 250);
  const effectiveParam = requestIdParam ?? null;
  const paramIdValue = Number(effectiveParam);
  const paramId = effectiveParam && Number.isSafeInteger(paramIdValue) && paramIdValue > 0 ? paramIdValue : null;
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dismissedParam, setDismissedParam] = useState<string | null>(null);
  const activeId = selectedId ?? (dismissedParam === effectiveParam ? null : paramId);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [voucherDrafts, setVoucherDrafts] = useState<{ id: number; localUri: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);
  const [paymentMethod, setPaymentMethod] = useState('银行转账');
  const [paying, setPaying] = useState(false);
  const payingRef = useRef(false);
  const [acting, setActing] = useState(false);
  const actingRef = useRef(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [showItems, setShowItems] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const [itemPage, setItemPage] = useState(1);
  const [eventPage, setEventPage] = useState(1);
  const [remoteVoucherUris, setRemoteVoucherUris] = useState<Record<number, string>>({});
  const [editOpen, setEditOpen] = useState(false);
  const [editPage, setEditPage] = useState(1);
  const [editPageSize, setEditPageSize] = useState(10);
  const [editKeywordInput, setEditKeywordInput] = useState('');
  const [editKeyword, setEditKeyword] = useState('');
  const [editSelected, setEditSelected] = useState<number[]>([]);
  const [editSelectedExpanded, setEditSelectedExpanded] = useState(false);
  const [editSelectedPage, setEditSelectedPage] = useState(1);
  const [editTickets, setEditTickets] = useState<Record<number, CSTicket>>({});
  const [editPriceCents, setEditPriceCents] = useState<Record<string, number>>({});
  const [editPriceInputs, setEditPriceInputs] = useState<Record<string, string>>({});
  const [editSubmitting, setEditSubmitting] = useState(false);
  const editSubmittingRef = useRef(false);

  const listQuery = useQuery({
    queryKey: ['app-cs-requests', statusTab, keyword, page, pageSize],
    queryFn: () =>
      csRequests({
        page,
        pageSize,
        status: statusTab === 'ALL' ? undefined : statusTab,
        keyword: keyword || undefined,
      }),
  });
  const detailQuery = useQuery({
    queryKey: ['app-cs-request', activeId],
    queryFn: () => csRequest(activeId as number),
    enabled: activeId != null,
  });
  const detail = detailQuery.data;
  const editListQuery = useQuery({
    queryKey: ['app-cs-edit-tickets', detail?.id, editPage, editPageSize, editKeyword],
    queryFn: () =>
      csTickets({
        partyCode: detail!.partyCode,
        direction: detail!.direction,
        status: 'ALL',
        keyword: editKeyword || undefined,
        page: editPage,
        pageSize: editPageSize,
        sort: 'desc',
      }),
    enabled: editOpen && detail != null,
    retry: false,
  });
  const records = useMemo(() => listQuery.data?.records ?? [], [listQuery.data]);
  const listTotal = listQuery.data?.total ?? 0;
  const editTotal = editListQuery.data?.total ?? 0;

  useEffect(() => {
    if (!editOpen) return;
    const timer = setTimeout(() => setEditKeyword(editKeywordInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [editKeywordInput, editOpen]);

  const refresh = async () => {
    setPage(1);
    await qc.invalidateQueries({ queryKey: ['app-cs-requests'] });
    await qc.invalidateQueries({ queryKey: ['app-cs-request'] });
    await qc.invalidateQueries({ queryKey: ['workspace'] });
  };

  const closeDetail = () => {
    setSelectedId(null);
    setDismissedParam(effectiveParam);
    setRejectMode(false);
    setRejectReason('');
    setVoucherDrafts([]);
    setCameraOpen(false);
    setPreviewIndex(null);
    setShowItems(false);
    setShowEvents(false);
    setItemPage(1);
    setEventPage(1);
    setEditOpen(false);
  };

  const openDetail = (item: CSRequest) => {
    setVoucherDrafts([]);
    setRejectMode(false);
    setRejectReason('');
    setPaymentMethod('银行转账');
    setPreviewIndex(null);
    setShowItems(false);
    setShowEvents(false);
    setItemPage(1);
    setEventPage(1);
    setEditOpen(false);
    setSelectedId(item.id);
  };

  const authHeaders = useMemo<Record<string, string> | undefined>(() => {
    if (!session) return undefined;
    const headerName = session.tokenName || 'Authorization';
    const value = /^Bearer\s/i.test(session.tokenValue) ? session.tokenValue : `Bearer ${session.tokenValue}`;
    return { [headerName]: value };
  }, [session]);

  const remoteVoucherIdsKey = (detail?.voucherFileIds ?? []).join(',');

  useEffect(() => {
    if (Platform.OS !== 'web' || !session || !remoteVoucherIdsKey || voucherDrafts.length > 0) return;
    let cancelled = false;
    const createdUrls: string[] = [];
    const base = buildApiPrefixUrl(getApiBaseUrl());
    void (async () => {
      const entries: [number, string][] = [];
      for (const id of remoteVoucherIdsKey.split(',').map(Number)) {
        try {
          const response = await fetch(`${base}/system/file/${id}/view`, { headers: authHeaders });
          if (!response.ok) continue;
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          entries.push([id, url]);
        } catch {
          // Keep other vouchers available if one file fails to load.
        }
      }
      if (!cancelled && entries.length > 0) {
        setRemoteVoucherUris((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
      }
    })();
    return () => {
      cancelled = true;
      for (const url of createdUrls) URL.revokeObjectURL(url);
    };
  }, [authHeaders, remoteVoucherIdsKey, session, voucherDrafts.length]);

  const voucherPreviewItems = useMemo<ProofPreviewItem[]>(() => {
    if (voucherDrafts.length > 0) {
      return voucherDrafts.map((item, index) => ({
        uri: item.localUri,
        title: `支付凭证 ${index + 1}`,
      }));
    }
    const ids = detail?.voucherFileIds ?? [];
    const base = buildApiPrefixUrl(getApiBaseUrl());
    const items: ProofPreviewItem[] = [];
    ids.forEach((id, index) => {
      if (Platform.OS === 'web') {
        const uri = remoteVoucherUris[id];
        if (uri) items.push({ uri, title: `支付凭证 ${index + 1}` });
        return;
      }
      items.push({
        uri: `${base}/system/file/${id}/view`,
        title: `支付凭证 ${index + 1}`,
        headers: authHeaders,
      });
    });
    return items;
  }, [authHeaders, detail?.voucherFileIds, remoteVoucherUris, voucherDrafts]);

  const runAction = async (action: () => Promise<unknown>, title: string, msg: string) => {
    if (actingRef.current) return;
    actingRef.current = true;
    setActing(true);
    try {
      await action();
      toast.success(title, msg);
      await refresh();
    } catch (error) {
      toast.error('操作失败', error instanceof Error ? error.message : '请稍后重试');
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  };

  const appendVoucher = async (file: VoucherFile) => {
    const id = await uploadVoucher(file);
    setVoucherDrafts((prev) => [...prev, { id, localUri: file.uri, name: file.name }].slice(0, 5));
  };

  const captureVoucher = async (uri: string) => {
    setCameraOpen(false);
    if (uploadingRef.current) return;
    if (voucherDrafts.length >= 5) {
      toast.error('凭证数量超限', '最多上传 5 张支付凭证');
      return;
    }
    uploadingRef.current = true;
    setUploading(true);
    try {
      await appendVoucher({ uri, name: `voucher-${Date.now()}.jpg`, type: 'image/jpeg' });
      toast.success('凭证已上传', `已添加 ${Math.min(voucherDrafts.length + 1, 5)}/5 张`);
    } catch (error) {
      toast.error('上传失败', error instanceof Error ? error.message : '请重试');
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  const pickAlbum = async () => {
    if (uploadingRef.current) return;
    const remaining = 5 - voucherDrafts.length;
    if (remaining <= 0) {
      toast.error('凭证数量超限', '最多上传 5 张支付凭证');
      return;
    }
    uploadingRef.current = true;
    setUploading(true);
    try {
      const picked = await pickVoucherFiles(remaining);
      if (picked.canceled) return;
      if (picked.files.length === 0) {
        toast.error('未选择有效图片', '仅支持 PNG/JPG 支付凭证');
        return;
      }
      let uploaded = 0;
      let failed = 0;
      for (const file of picked.files) {
        try {
          await appendVoucher(file);
          uploaded += 1;
        } catch {
          failed += 1;
        }
      }
      if (uploaded > 0) {
        toast.success('凭证已上传', `已添加 ${uploaded} 张`);
      }
      if (failed > 0) {
        toast.error('部分凭证上传失败', `${failed} 张凭证未上传`);
      } else if (picked.skipped > 0) {
        toast.warning('已跳过部分文件', '仅支持 PNG/JPG，且最多 5 张');
      }
    } catch (error) {
      toast.error('选择凭证失败', error instanceof Error ? error.message : '请重试');
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  const submitPay = async () => {
    if (payingRef.current) return;
    if (!detail || voucherDrafts.length === 0) {
      toast.error('请先上传支付凭证');
      return;
    }
    payingRef.current = true;
    setPaying(true);
    try {
      await csPay(
        detail.id,
        voucherDrafts.map((item) => item.id),
        paymentMethod,
      );
      toast.success('支付已完成', `${fmtMoney(detail.totalAmount)} 元`);
      setVoucherDrafts([]);
      setPreviewIndex(null);
      await refresh();
    } catch (error) {
      toast.error('支付失败', error instanceof Error ? error.message : '请稍后重试');
    } finally {
      payingRef.current = false;
      setPaying(false);
    }
  };

  const openEdit = () => {
    if (!detail) return;
    const tickets: Record<number, CSTicket> = {};
    const prices: Record<string, number> = {};
    for (const item of detail.items ?? []) {
      const ticket = ticketFromRequestItem(detail, item);
      tickets[ticket.id] = ticket;
      if (typeof item.unitPriceCents === 'number') {
        prices[priceKeyOf(ticket.businessDate, ticket.materialCode)] = item.unitPriceCents;
      }
    }
    setEditTickets(tickets);
    setEditSelected((detail.items ?? []).map((item) => item.ticketId));
    setEditSelectedExpanded(false);
    setEditSelectedPage(1);
    setEditPriceCents(prices);
    setEditPriceInputs({});
    setEditPage(1);
    setEditPageSize(10);
    setEditKeywordInput('');
    setEditKeyword('');
    setEditOpen(true);
  };

  const toggleEditTicket = async (ticket: CSTicket) => {
    if (ticket.settled && ticket.settledRequestId !== detail?.id) return;
    setEditSelected((prev) =>
      prev.includes(ticket.id) ? prev.filter((id) => id !== ticket.id) : [...prev, ticket.id],
    );
    setEditTickets((prev) => ({ ...prev, [ticket.id]: ticket }));
    const key = priceKeyOf(ticket.businessDate, ticket.materialCode);
    if (!(key in editPriceCents)) {
      try {
        const page = await csPrices({
          from: ticket.businessDate,
          to: ticket.businessDate,
          materialCode: ticket.materialCode,
          page: 1,
          pageSize: 5,
        });
        const match = page.records.find(
          (price) =>
            price.priceDate === ticket.businessDate && price.materialCode === ticket.materialCode,
        );
        if (match) {
          setEditPriceCents((prev) => ({ ...prev, [key]: match.unitPriceCents }));
        }
      } catch {
        // Missing price is entered manually below.
      }
    }
  };

  const editSelectedTickets = useMemo(
    () =>
      editSelected
        .map((id) => editTickets[id])
        .filter((ticket): ticket is CSTicket => Boolean(ticket)),
    [editSelected, editTickets],
  );

  const editGroups = useMemo(() => {
    const groups = new Map<string, { key: string; date: string; materialCode: string; materialName: string }>();
    for (const ticket of editSelectedTickets) {
      const key = priceKeyOf(ticket.businessDate, ticket.materialCode);
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          date: ticket.businessDate,
          materialCode: ticket.materialCode,
          materialName: ticket.materialName,
        });
      }
    }
    return Array.from(groups.values());
  }, [editSelectedTickets]);

  const inputPriceCents = (key: string): number | null => {
    const raw = (editPriceInputs[key] ?? '').trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
  };

  const editTotalWeight = editSelectedTickets.reduce((sum, ticket) => sum + ticket.weightMilliTonne, 0);
  const editTotalAmountCents = editSelectedTickets.reduce((sum, ticket) => {
    const key = priceKeyOf(ticket.businessDate, ticket.materialCode);
    const cents = editPriceCents[key] ?? inputPriceCents(key) ?? 0;
    return sum + lineAmountCents(ticket.weightMilliTonne, cents);
  }, 0);
  const editSelectedTotalPages = Math.max(1, Math.ceil(editSelectedTickets.length / 10));
  const editSelectedPageSafe = Math.min(editSelectedPage, editSelectedTotalPages);
  const editSelectedVisible = editSelectedTickets.slice(
    (editSelectedPageSafe - 1) * 10,
    editSelectedPageSafe * 10,
  );
  const detailItems = detail?.items ?? [];
  const detailEvents = detail?.events ?? [];
  const itemTotalPages = Math.max(1, Math.ceil(detailItems.length / 10));
  const itemPageSafe = Math.min(itemPage, itemTotalPages);
  const visibleItems = detailItems.slice((itemPageSafe - 1) * 10, itemPageSafe * 10);
  const eventTotalPages = Math.max(1, Math.ceil(detailEvents.length / 10));
  const eventPageSafe = Math.min(eventPage, eventTotalPages);
  const visibleEvents = detailEvents.slice((eventPageSafe - 1) * 10, eventPageSafe * 10);

  const submitEdit = async () => {
    if (editSubmittingRef.current) return;
    if (!detail) return;
    if (editSelectedTickets.length === 0) {
      toast.error('请选择过磅单', '至少保留或新增一张过磅单');
      return;
    }
    const prices: { priceDate: string; materialCode: string; unitPrice: number }[] = [];
    for (const group of editGroups) {
      const known = editPriceCents[group.key];
      const cents = known !== undefined ? known : inputPriceCents(group.key);
      if (cents === null || (known === undefined && cents <= 0)) {
        toast.error('请填写单价', `${group.date} ${group.materialName}`);
        return;
      }
      prices.push({ priceDate: group.date, materialCode: group.materialCode, unitPrice: cents / 100 });
    }
    editSubmittingRef.current = true;
    setEditSubmitting(true);
    try {
      await csResubmit(detail.id, {
        ticketIds: editSelectedTickets.map((ticket) => ticket.id),
        prices,
      });
      toast.success('已修改并重新提交', '等待总经理审批');
      setEditOpen(false);
      await refresh();
    } catch (error) {
      toast.error('重新提交失败', error instanceof Error ? error.message : '请稍后重试');
    } finally {
      editSubmittingRef.current = false;
      setEditSubmitting(false);
    }
  };

  const activeActions = detail ? (
    <View className="flex-row flex-wrap gap-2">
      {detail.status === 'PENDING' && can('customer-settlement:approve') ? (
        <>
          <Button
            label="同意"
            disabled={acting}
            onPress={() => void runAction(() => csApprove(detail.id), '审批通过', '已流转至出纳待支付')}
          />
          <Button label="驳回" variant="secondary" disabled={acting} onPress={() => setRejectMode(true)} />
        </>
      ) : null}
      {detail.status === 'PENDING' && can('customer-settlement:request') ? (
        <Button
          label="撤销"
          variant="secondary"
          disabled={acting}
          onPress={() => void runAction(() => csWithdraw(detail.id), '已撤销', '过磅单已释放为未结算')}
        />
      ) : null}
      {detail.status === 'REJECTED' && can('customer-settlement:request') ? (
        <>
          <Button label="修改重提" disabled={acting} onPress={openEdit} />
          <Button
            label="作废"
            variant="secondary"
            disabled={acting}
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
        className="mb-3"
        size="sm"
        options={TAB_OPTIONS}
        value={statusTab}
        onChange={(next) => {
          setStatusTab(next);
          setPage(1);
          closeDetail();
        }}
      />
      <Input
        containerClassName="mb-3"
        value={keywordInput}
        onChangeText={(value) => {
          setKeywordInput(value);
          setPage(1);
          if (activeId != null) closeDetail();
        }}
        placeholder="搜索申请单号或客户"
        leftSlot={<Search size={16} color={colors.foregroundTertiary} />}
        clearable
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
          {detail.paidAt ? (
            <Text variant="caption" tone="secondary">
              支付：{detail.paidByName || '-'} · {fmtDateTime(detail.paidAt)} · {detail.paymentMethod || '银行转账'}
            </Text>
          ) : null}
          {activeActions}
          {detail.status === 'APPROVED' && can('customer-settlement:cashier') ? (
            <View className="gap-2 rounded-xl border border-border p-3">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="body-sm" className="font-medium">支付凭证</Text>
                <Text variant="caption" tone="secondary">
                  {voucherDrafts.length}/5 · PNG/JPG{uploading ? ' · 上传中' : ''}
                </Text>
              </View>
              <Text variant="caption" tone="secondary">付款方式</Text>
              <SegmentedControl
                size="sm"
                options={PAYMENT_METHOD_OPTIONS}
                value={paymentMethod}
                onChange={setPaymentMethod}
              />
              <View className="flex-row gap-2">
                <Button
                  label="拍摄凭证"
                  variant="secondary"
                  size="sm"
                  className="flex-1 px-1"
                  disabled={voucherDrafts.length >= 5 || paying || uploading}
                  onPress={() => setCameraOpen(true)}
                />
                <Button
                  label="选择图片"
                  variant="secondary"
                  size="sm"
                  className="flex-1 px-1"
                  disabled={voucherDrafts.length >= 5 || paying || uploading}
                  onPress={() => void pickAlbum()}
                />
                <Button
                  label={paying ? '支付中…' : '完成支付'}
                  size="sm"
                  className="flex-1 px-1"
                  loading={paying}
                  disabled={voucherDrafts.length === 0 || uploading}
                  onPress={() => void submitPay()}
                />
              </View>
            </View>
          ) : null}
          {voucherPreviewItems.length > 0 ? (
            <View className="gap-2">
              <Text variant="body-sm" className="font-medium">
                {detail.status === 'APPROVED' && voucherDrafts.length > 0 ? '已选凭证' : '支付凭证'}
                {voucherPreviewItems.length > 0 ? `（${voucherPreviewItems.length} 张）` : ''}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {voucherPreviewItems.map((item, index) => (
                  <Pressable
                    key={`${item.uri}-${index}`}
                    accessibilityRole="button"
                    accessibilityLabel={`查看第 ${index + 1} 张支付凭证`}
                    onPress={() => setPreviewIndex(index)}
                    className="h-20 w-20 overflow-hidden rounded-xl border border-border bg-surface-secondary active:opacity-80"
                  >
                    <Image
                      source={{ uri: item.uri, headers: item.headers }}
                      className="h-full w-full"
                      resizeMode="cover"
                    />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <View className="flex-row gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showItems ? '收起明细' : '展开明细'}
              onPress={() => setShowItems((prev) => !prev)}
              className="flex-1 flex-row items-center justify-between rounded-xl border border-border px-3 py-2 active:bg-surface-secondary"
            >
              <Text variant="caption" className="font-medium">
                明细 {detail.totalCount} 笔
              </Text>
              {showItems ? (
                <ChevronUp size={16} color={colors.foregroundSecondary} />
              ) : (
                <ChevronDown size={16} color={colors.foregroundSecondary} />
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showEvents ? '收起流转记录' : '展开流转记录'}
              onPress={() => setShowEvents((prev) => !prev)}
              className="flex-1 flex-row items-center justify-between rounded-xl border border-border px-3 py-2 active:bg-surface-secondary"
            >
              <Text variant="caption" className="font-medium">
                流转记录 {(detail.events ?? []).length} 条
              </Text>
              {showEvents ? (
                <ChevronUp size={16} color={colors.foregroundSecondary} />
              ) : (
                <ChevronDown size={16} color={colors.foregroundSecondary} />
              )}
            </Pressable>
          </View>
          {showItems
            ? visibleItems.map((item) => (
                <View key={item.id} className="rounded-xl bg-surface-secondary px-3 py-2">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text variant="caption" className="font-medium">{item.ticketNo}</Text>
                    <Text variant="caption" tone="secondary">{item.businessDate}</Text>
                  </View>
                  <View className="mt-1 flex-row items-center justify-between gap-2">
                    <Text variant="caption" tone="secondary">
                      {item.materialName} · 结算重量 {weightText(item.weightMilliTonne)}
                    </Text>
                    <Text variant="caption" tone="secondary">单价 {item.unitPrice} · {item.amount} 元</Text>
                  </View>
                </View>
              ))
            : null}
          {showItems ? (
            <MiniPager
              page={itemPageSafe}
              total={detailItems.length}
              pageSize={10}
              onPageChange={setItemPage}
            />
          ) : null}
          {showEvents
            ? visibleEvents.map((event) => {
                const meta = EVENT_META[event.action] ?? {
                  label: event.action,
                  pill: 'bg-surface-secondary',
                  text: 'text-foreground-secondary',
                };
                return (
                  <View
                    key={event.id}
                    className="flex-row items-start gap-2 rounded-xl bg-surface-secondary px-3 py-2"
                  >
                    <View className={`rounded-md px-2 py-0.5 ${meta.pill}`}>
                      <Text variant="caption" className={`font-medium ${meta.text}`}>
                        {meta.label}
                      </Text>
                    </View>
                    <View className="flex-1">
                      <Text variant="caption" tone="secondary">
                        {fmtDateTime(event.createdAt)} · {event.actorName || '系统'}
                      </Text>
                      <Text variant="caption">{event.message || event.action}</Text>
                    </View>
                  </View>
                );
              })
            : null}
          {showEvents ? (
            <MiniPager
              page={eventPageSafe}
              total={detailEvents.length}
              pageSize={10}
              onPageChange={setEventPage}
            />
          ) : null}
        </Card>
      ) : null}

      {listQuery.isLoading ? (
        <LoadingState message="正在读取结算申请…" />
      ) : listQuery.isError ? (
        <ErrorState message="读取客户结算申请失败" onRetry={() => void listQuery.refetch()} />
      ) : (
        <View className="gap-3">
          {listTotal > 0 ? (
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="caption" tone="secondary" tabular>共 {listTotal} 条</Text>
              {listTotal > 10 ? (
                <SegmentedControl
                  className="w-36"
                  size="sm"
                  options={PAGE_SIZE_OPTIONS}
                  value={String(pageSize)}
                  onChange={(next) => {
                    setPageSize(Number(next));
                    setPage(1);
                    if (activeId != null) closeDetail();
                  }}
                />
              ) : null}
            </View>
          ) : null}
          {records.length === 0 ? (
            <EmptyState title={keyword || statusTab !== 'ALL' ? '未找到匹配的付款申请' : '暂无付款申请'} />
          ) : (
            <>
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
              <MiniPager
                page={page}
                total={listTotal}
                pageSize={pageSize}
                onPageChange={(next) => {
                  setPage(next);
                  if (activeId != null) closeDetail();
                }}
                disabled={listQuery.isFetching}
              />
            </>
          )}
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

      <ProofPreviewModal
        visible={previewIndex !== null && voucherPreviewItems.length > 0}
        items={voucherPreviewItems}
        initialIndex={previewIndex ?? 0}
        onClose={() => setPreviewIndex(null)}
      />

      <Modal visible={editOpen} animationType="slide" onRequestClose={() => setEditOpen(false)}>
        <View className="flex-1 bg-surface pt-10">
          <View className="flex-row items-center justify-between border-b border-border px-4 pb-3">
            <Text variant="title-sm" className="flex-1 font-semibold" numberOfLines={1}>
              修改重提 · {detail?.requestNo}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭修改"
              onPress={() => setEditOpen(false)}
              className="min-h-[44px] min-w-[44px] items-center justify-center"
            >
              <Text variant="body-sm" tone="brand">关闭</Text>
            </Pressable>
          </View>
          <ScrollView className="flex-1" contentContainerClassName="gap-3 p-4">
            <Text variant="caption" tone="secondary">
              已选 {editSelectedTickets.length} 笔 · 结算重量 {weightText(editTotalWeight)} · 金额 {amountText(editTotalAmountCents)} 元
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editSelectedExpanded ? '收起已选明细' : '展开已选明细'}
              onPress={() => setEditSelectedExpanded((prev) => !prev)}
              className="flex-row items-center justify-between rounded-xl border border-border px-3 py-2 active:bg-surface-secondary"
            >
              <Text variant="caption" className="font-medium">
                已选明细 {editSelectedTickets.length} 笔
              </Text>
              {editSelectedExpanded ? (
                <ChevronUp size={16} color={colors.foregroundSecondary} />
              ) : (
                <ChevronDown size={16} color={colors.foregroundSecondary} />
              )}
            </Pressable>
            {editSelectedExpanded ? (
              <View className="gap-2">
                {editSelectedVisible.map((ticket) => (
                  <View
                    key={ticket.id}
                    className="flex-row items-center justify-between gap-2 rounded-xl bg-surface-secondary px-3 py-2"
                  >
                    <View className="flex-1">
                      <Text variant="caption" className="font-medium">
                        {ticket.ticketNo} · {ticket.businessDate}
                      </Text>
                      <Text variant="caption" tone="secondary">
                        {ticket.materialName} · {weightText(ticket.weightMilliTonne)}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`移除 ${ticket.ticketNo}`}
                      onPress={() => void toggleEditTicket(ticket)}
                      className="min-h-[40px] min-w-[52px] items-center justify-center"
                    >
                      <Text variant="caption" tone="danger">移除</Text>
                    </Pressable>
                  </View>
                ))}
                <MiniPager
                  page={editSelectedPageSafe}
                  total={editSelectedTickets.length}
                  pageSize={10}
                  onPageChange={setEditSelectedPage}
                />
              </View>
            ) : null}
            {editGroups.map((group) => {
              if (group.key in editPriceCents) {
                return (
                  <Text key={group.key} variant="caption" tone="secondary">
                    {group.date} {group.materialName} 单价 {amountText(editPriceCents[group.key] ?? 0)} 元/吨
                  </Text>
                );
              }
              return (
                <View key={group.key} className="gap-1">
                  <Text variant="caption" tone="secondary">
                    {group.date} {group.materialName} 未维护单价（元/吨）
                  </Text>
                  <Input
                    value={editPriceInputs[group.key] ?? ''}
                    onChangeText={(value) =>
                      setEditPriceInputs((prev) => ({ ...prev, [group.key]: value }))
                    }
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                </View>
              );
            })}
            <Text variant="body-sm" className="mt-2 font-medium">可添加的过磅单</Text>
            <Input
              value={editKeywordInput}
              onChangeText={(value) => {
                setEditKeywordInput(value);
                setEditPage(1);
              }}
              placeholder="搜索单号 / 物料 / 车牌"
              leftSlot={<Search size={16} color={colors.foregroundTertiary} />}
              clearable
            />
            {editListQuery.isLoading ? (
              <Text variant="caption" tone="secondary">正在读取过磅单…</Text>
            ) : editListQuery.isError ? (
              <Button label="重新加载过磅单" variant="secondary" onPress={() => void editListQuery.refetch()} />
            ) : (editListQuery.data?.records ?? []).length === 0 ? (
              <Text variant="caption" tone="secondary">
                {editKeyword || editKeywordInput.trim() ? '未找到匹配的过磅单' : '当前客户暂无过磅单'}
              </Text>
            ) : (
              <>
                {(editListQuery.data?.records ?? []).map((ticket) => {
                  const selected = editSelected.includes(ticket.id);
                  const blocked = ticket.settled && ticket.settledRequestId !== detail?.id;
                  return (
                    <Pressable
                      key={ticket.id}
                      disabled={blocked}
                      accessibilityRole="button"
                      accessibilityLabel={`${selected ? '取消选择' : '选择'}过磅单 ${ticket.ticketNo}`}
                      onPress={() => void toggleEditTicket(ticket)}
                      className={`gap-1 rounded-xl border px-3 py-2 active:bg-surface-secondary ${
                        selected ? 'border-brand bg-brand-subtle' : 'border-border bg-surface'
                      } ${blocked ? 'opacity-40' : ''}`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="caption" className="font-medium">{ticket.ticketNo}</Text>
                        <Text variant="caption" tone="secondary">{ticket.businessDate}</Text>
                      </View>
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="caption" tone="secondary" className="flex-1">
                          {ticket.materialName} · {ticket.plate || '-'} · {weightText(ticket.weightMilliTonne)}
                        </Text>
                        <Text variant="caption" tone={selected ? 'brand' : undefined}>
                          {selected
                            ? '已选'
                            : blocked
                              ? `已结算 ${ticket.settledRequestNo ?? ''}`
                              : '未结算'}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
                <View className="flex-row items-center justify-between gap-2">
                  <Text variant="caption" tone="secondary" tabular>共 {editTotal} 条</Text>
                  {editTotal > 10 ? (
                    <SegmentedControl
                      className="w-36"
                      size="sm"
                      options={PAGE_SIZE_OPTIONS}
                      value={String(editPageSize)}
                      onChange={(next) => {
                        setEditPageSize(Number(next));
                        setEditPage(1);
                      }}
                    />
                  ) : null}
                </View>
                <MiniPager
                  page={editPage}
                  total={editTotal}
                  pageSize={editPageSize}
                  onPageChange={setEditPage}
                  disabled={editListQuery.isFetching}
                />
              </>
            )}
          </ScrollView>
          <View className="flex-row gap-2 border-t border-border p-4">
            <Button
              label="取消"
              variant="secondary"
              className="flex-1"
              onPress={() => setEditOpen(false)}
            />
            <Button
              label={editSubmitting ? '提交中…' : '保存并重新提交'}
              loading={editSubmitting}
              disabled={editSubmitting}
              className="flex-1"
              onPress={() => void submitEdit()}
            />
          </View>
        </View>
      </Modal>
    </ScreenScaffold>
  );
}
