import { useEffect, useMemo, useRef, useState } from 'react';
import {
  App,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Drawer,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { UploadFile } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { downloadBlob } from '../../features/analytics/download';
import { downloadFile, uploadFiles } from '../../features/files/api';
import { materials, type Material } from '../../features/weighbridge/api';
import {
  csApprove,
  csCreateRequest,
  csLedger,
  csLedgerExport,
  csParties,
  csPay,
  csPrices,
  csReject,
  csRequest,
  csRequests,
  csRankings,
  csTickets,
  csUpdatePrice,
  csWithdraw,
  type CSDatePriceRankingRow,
  type CSDirection,
  type CSLedgerRow,
  type CSPrice,
  type CSRankingRow,
  type CSRequest,
  type CSRequestItem,
  type CSRequestStatus,
  type CSTicket,
} from '../../features/customer-settlement/api';
import {
  ALL_PARTY_OPTION,
  buildCSPartySearchOption,
  filterCSPartyOption,
} from '../../features/customer-settlement/partySearch';
import { useAuthStore } from '../../stores/useAuthStore';
import { useDebouncedValue } from '../../features/customer-settlement/useDebouncedValue';
import { CustomerSettlementResubmitDrawer } from './CustomerSettlementResubmitDrawer';
import { LocalPagedTable } from './LocalPagedTable';
import styles from './CustomerSettlementPage.module.css';

const { RangePicker } = DatePicker;

type CSDirectionFilter = CSDirection | 'ALL';

const STATUS_LABEL: Record<CSRequestStatus, { text: string; color: string }> = {
  PENDING: { text: '待审核', color: 'processing' },
  REJECTED: { text: '已驳回', color: 'error' },
  APPROVED: { text: '待支付', color: 'warning' },
  PAID: { text: '已支付', color: 'success' },
  WITHDRAWN: { text: '已撤销', color: 'default' },
};

function weightText(milliTonne: number): string {
  return (milliTonne / 1000).toFixed(3);
}

function keyOf(date: string, materialCode: string): string {
  return `${date}\u0000${materialCode}`;
}

/** 与后端一致：结算重量（千分之一吨）× 单价（分/吨）折算为分，四舍五入。 */
function lineAmountCents(weightMilliTonne: number, priceCents: number): number {
  if (weightMilliTonne <= 0 || priceCents <= 0) return 0;
  return Math.floor((weightMilliTonne * priceCents + 500) / 1000);
}

function amountText(cents: number): string {
  return (cents / 100).toFixed(2);
}

const LEDGER_STATUS_LABEL: Record<string, { text: string; color: string }> = {
  UNSETTLED: { text: '未结算', color: 'default' },
  ...STATUS_LABEL,
};

const PAYMENT_METHOD_OPTIONS = ['银行转账', '现金', '承兑汇票', '其他'].map((value) => ({
  label: value,
  value,
}));

const EVENT_META: Record<string, { label: string; color: string }> = {
  CREATE: { label: '提交', color: 'blue' },
  WITHDRAW: { label: '撤销', color: 'default' },
  APPROVE: { label: '同意', color: 'success' },
  REJECT: { label: '驳回', color: 'error' },
  RESUBMIT: { label: '重提', color: 'processing' },
  PAY: { label: '支付', color: 'gold' },
  NOTIFY: { label: '通知', color: 'cyan' },
};

export default function CustomerSettlementPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const queryParty = searchParams.get('partyCode') ?? undefined;
  const queryDirectionParam = searchParams.get('direction');
  const queryDirection: CSDirectionFilter =
    queryDirectionParam === 'outbound' || queryDirectionParam === 'inbound'
      ? queryDirectionParam
      : 'ALL';
  const queryTab = searchParams.get('tab') ?? '';
  const permissions = useAuthStore((state) => state.permissions);
  const can = (code: string) => permissions.includes(code);
  const invalidateSettlementQueries = async () => {
    await qc.invalidateQueries({
      predicate: (query) =>
        Array.isArray(query.queryKey) &&
        typeof query.queryKey[0] === 'string' &&
        query.queryKey[0].startsWith('cs-'),
    });
    await qc.invalidateQueries({ queryKey: ['weighbridge', 'statements'] });
    await qc.invalidateQueries({ queryKey: ['weighbridge', 'statement-detail'] });
    await qc.invalidateQueries({ queryKey: ['weighbridge', 'statement-tickets'] });
  };
  const [tab, setTab] = useState(
    ['settle', 'prices', 'requests', 'rankings', 'ledger'].includes(queryTab) ? queryTab : 'settle',
  );

  // 客户结算
  const [direction, setDirection] = useState<CSDirectionFilter>(queryDirection);
  const [partyCode, setPartyCode] = useState<string>(queryParty || 'ALL');
  const [ticketStatus, setTicketStatus] = useState('UNSETTLED');
  const [ticketRange, setTicketRange] = useState<[Dayjs, Dayjs]>([
    dayjs().startOf('month'),
    dayjs().endOf('month'),
  ]);
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketPageSize, setTicketPageSize] = useState(10);
  const [ticketKeywordInput, setTicketKeywordInput] = useState('');
  const ticketKeyword = useDebouncedValue(ticketKeywordInput.trim(), 250);
  const [selectedTicketIds, setSelectedTicketIds] = useState<number[]>([]);
  const [pickedTickets, setPickedTickets] = useState<Record<number, CSTicket>>({});
  const [prices, setPrices] = useState<Record<string, CSPrice>>({});
  const [priceInputs, setPriceInputs] = useState<Record<string, number | null>>({});
  const [submitting, setSubmitting] = useState(false);
  const submitRequestRef = useRef(false);

  const partiesQuery = useQuery({ queryKey: ['cs-parties'], queryFn: csParties });
  const materialsQuery = useQuery({ queryKey: ['cs-materials'], queryFn: materials });
  const partySelectOptions = useMemo(
    () => (partiesQuery.data ?? []).map(buildCSPartySearchOption),
    [partiesQuery.data],
  );
  const settlePartySelectOptions = useMemo(
    () => [ALL_PARTY_OPTION, ...partySelectOptions],
    [partySelectOptions],
  );
  const from = ticketRange[0].format('YYYY-MM-DD');
  const to = ticketRange[1].format('YYYY-MM-DD');
  const ticketsQuery = useQuery({
    queryKey: ['cs-tickets', partyCode, direction, ticketStatus, from, to, ticketKeyword, ticketPage, ticketPageSize],
    queryFn: () =>
      csTickets({
        partyCode: partyCode === 'ALL' ? undefined : partyCode,
        direction: direction === 'ALL' ? undefined : direction,
        status: ticketStatus,
        from,
        to,
        keyword: ticketKeyword || undefined,
        page: ticketPage,
        pageSize: ticketPageSize,
        sort: 'desc',
      }),
  });
  const ticketRecords = useMemo(() => ticketsQuery.data?.records ?? [], [ticketsQuery.data]);
  const selectedTickets = useMemo(
    () =>
      selectedTicketIds
        .map((id) => pickedTickets[id])
        .filter((ticket): ticket is CSTicket => Boolean(ticket)),
    [pickedTickets, selectedTicketIds],
  );
  const selectedScope = selectedTickets[0]
    ? {
        partyCode: selectedTickets[0].partyCode,
        partyName: selectedTickets[0].partyName,
        direction: selectedTickets[0].direction,
      }
    : null;
  const hasMixedScope = selectedTickets.some(
    (item) =>
      item.partyCode !== selectedTickets[0]?.partyCode ||
      item.direction !== selectedTickets[0]?.direction,
  );

  useEffect(() => {
    setSelectedTicketIds([]);
    setPickedTickets({});
  }, [partyCode, direction, ticketStatus, from, to, ticketKeyword]);

  useEffect(() => {
    setPriceInputs({});
    const keys = new Map<string, CSTicket>();
    selectedTickets.forEach((ticket) => {
      keys.set(keyOf(ticket.businessDate, ticket.materialCode), ticket);
    });
    let cancelled = false;
    const load = async () => {
      const found: Record<string, CSPrice> = {};
      await Promise.all(
        Array.from(keys.entries()).map(async ([key, ticket]) => {
          try {
            const page = await csPrices({
              from: ticket.businessDate,
              to: ticket.businessDate,
              materialCode: ticket.materialCode,
              page: 1,
              pageSize: 5,
            });
            const match = page.records.find(
              (price) => price.priceDate === ticket.businessDate && price.materialCode === ticket.materialCode,
            );
            if (match) found[key] = match;
          } catch {
            // 未维护单价时由财务在结算行内临时填写。
          }
        }),
      );
      if (!cancelled) setPrices(found);
    };
    if (keys.size > 0) void load();
    else setPrices({});
    return () => {
      cancelled = true;
    };
  }, [selectedTickets]);

  const groupedKeys = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        materialCode: string;
        materialName: string;
        weight: number;
        count: number;
      }
    >();
    selectedTickets.forEach((ticket) => {
      const key = keyOf(ticket.businessDate, ticket.materialCode);
      const current = map.get(key);
      if (current) {
        current.weight += ticket.weightMilliTonne;
        current.count += 1;
      } else
        map.set(key, {
          date: ticket.businessDate,
          materialCode: ticket.materialCode,
          materialName: ticket.materialName,
          weight: ticket.weightMilliTonne,
          count: 1,
        });
    });
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [selectedTickets]);

  const priceCentsOf = (key: string): number =>
    prices[key]?.unitPriceCents ?? Math.round((priceInputs[key] ?? 0) * 100);

  const groupSummaries = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        date: string;
        materialCode: string;
        materialName: string;
        unitPriceCents: number;
        count: number;
        weight: number;
        amountCents: number;
      }
    >();
    selectedTickets.forEach((ticket) => {
      const key = keyOf(ticket.businessDate, ticket.materialCode);
      const priceCents = priceCentsOf(key);
      const current =
        groups.get(key) ??
        ({
          key,
          date: ticket.businessDate,
          materialCode: ticket.materialCode,
          materialName: ticket.materialName,
          unitPriceCents: priceCents,
          count: 0,
          weight: 0,
          amountCents: 0,
        } as const);
      groups.set(key, {
        ...current,
        unitPriceCents: priceCents,
        count: current.count + 1,
        weight: current.weight + ticket.weightMilliTonne,
        amountCents: current.amountCents + lineAmountCents(ticket.weightMilliTonne, priceCents),
      });
    });
    return Array.from(groups.values());
    // prices / priceInputs drive unit price and group amount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTickets, prices, priceInputs]);

  const totalWeight = selectedTickets.reduce((sum, item) => sum + item.weightMilliTonne, 0);
  const totalAmountCents = selectedTickets.reduce((sum, ticket) => {
    const key = keyOf(ticket.businessDate, ticket.materialCode);
    return sum + lineAmountCents(ticket.weightMilliTonne, priceCentsOf(key));
  }, 0);
  const totalAmount = amountText(totalAmountCents);
  const allPricesReady = groupedKeys.every(({ key }) => priceCentsOf(key) > 0);

  const submitRequest = async () => {
    if (submitRequestRef.current) return;
    if (selectedTickets.length === 0) {
      message.error('请选择未结算过磅单');
      return;
    }
    const firstTicket = selectedTickets[0];
    if (!firstTicket) return;
    if (!firstTicket.partyCode) {
      message.error('过磅单未关联客户，无法结算');
      return;
    }
    if (
      selectedTickets.some(
        (item) => item.partyCode !== firstTicket.partyCode || item.direction !== firstTicket.direction,
      )
    ) {
      message.error('一张申请单只能结算同一客户、同一方向的过磅单');
      return;
    }
    const missing = groupedKeys.filter(({ key }) => !prices[key] && !(priceInputs[key] && priceInputs[key]! > 0));
    if (missing.length > 0) {
      message.error(`请填写 ${missing[0]?.date} ${missing[0]?.materialName} 的单价`);
      return;
    }
    submitRequestRef.current = true;
    setSubmitting(true);
    try {
      const party = partiesQuery.data?.find((item) => item.code === firstTicket.partyCode);
      await csCreateRequest({
        partyCode: firstTicket.partyCode,
        partyName: party?.name ?? firstTicket.partyName,
        direction: firstTicket.direction,
        ticketIds: selectedTickets.map((item) => item.id),
        prices: groupedKeys.map(({ key, date, materialCode }) => ({
          priceDate: date,
          materialCode,
          unitPrice: prices[key]?.unitPriceCents
            ? prices[key].unitPriceCents / 100
            : Number(priceInputs[key] ?? 0),
        })),
      });
      message.success('付款申请单已提交');
      setSelectedTicketIds([]);
      setPickedTickets({});
      setPriceInputs({});
      setRequestPage(1);
      await invalidateSettlementQueries();
      await qc.refetchQueries({ queryKey: ['cs-requests'] });
      setTab('requests');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '提交失败');
    } finally {
      submitRequestRef.current = false;
      setSubmitting(false);
    }
  };

  const ticketColumns: ColumnsType<CSTicket> = [
    { title: '过磅单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 174, ellipsis: true },
    { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 110 },
    {
      title: '客户',
      dataIndex: 'partyName',
      key: 'partyName',
      width: 208,
      ellipsis: true,
      render: (_, row) => row.partyName || row.partyCode || '-',
    },
    {
      title: '方向',
      dataIndex: 'direction',
      key: 'direction',
      width: 80,
      render: (value: CSDirection) => (value === 'inbound' ? '入厂' : '出厂'),
    },
    {
      title: '物料',
      key: 'material',
      width: 210,
      ellipsis: true,
      render: (_, row) => `${row.materialName}${row.materialSpec ? ` / ${row.materialSpec}` : ''}`,
    },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', width: 156, ellipsis: true },
    { title: '车牌', dataIndex: 'plate', key: 'plate', width: 106 },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 130, render: (_, row) => weightText(row.weightMilliTonne) },
    { title: '状态', dataIndex: 'settled', key: 'settled', width: 92, render: (v: boolean) => (v ? <Tag color="success">已结算</Tag> : <Tag>未结算</Tag>) },
  ];

  const selectedColumns: ColumnsType<CSTicket> = [
    { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 104 },
    { title: '入库单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 174, ellipsis: true },
    {
      title: '名称',
      key: 'material',
      width: 210,
      ellipsis: true,
      render: (_, row) => `${row.materialName}${row.materialSpec ? ` / ${row.materialSpec}` : ''}`,
    },
    { title: '单位', key: 'unit', width: 54, render: () => '吨' },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 130, render: (_, row) => weightText(row.weightMilliTonne) },
    {
      title: '单价(元/吨)',
      key: 'price',
      width: 116,
      render: (_, row) => {
        const key = keyOf(row.businessDate, row.materialCode);
        if (prices[key]) return <Typography.Text>{prices[key].unitPrice}</Typography.Text>;
        return (
          <InputNumber
            min={0}
            precision={2}
            value={priceInputs[key] ?? null}
            onChange={(value) => setPriceInputs((prev) => ({ ...prev, [key]: value == null ? null : Number(value) }))}
            style={{ width: 96 }}
          />
        );
      },
    },
    {
      title: '金额/结账金额(元)',
      key: 'amount',
      align: 'right',
      width: 136,
      render: (_, row) => {
        const key = keyOf(row.businessDate, row.materialCode);
        return amountText(lineAmountCents(row.weightMilliTonne, priceCentsOf(key)));
      },
    },
  ];

  // 单价维护
  const [priceDate, setPriceDate] = useState<Dayjs>(dayjs());
  const priceDateValue = priceDate.format('YYYY-MM-DD');
  const [priceDrafts, setPriceDrafts] = useState<Record<string, number | null>>({});
  const [pricePending, setPricePending] = useState<{
    code: string;
    name: string;
    value: number;
    saved: number | null;
  } | null>(null);
  const [priceSaving, setPriceSaving] = useState(false);
  const pricesQuery = useQuery({
    queryKey: ['cs-price-list', priceDateValue],
    queryFn: () => csPrices({ from: priceDateValue, to: priceDateValue, page: 1, pageSize: 100 }),
  });
  const materialRows = useMemo<Material[]>(
    () => [...(materialsQuery.data ?? [])].sort((left, right) => left.code.localeCompare(right.code)),
    [materialsQuery.data],
  );
  const priceByMaterial = useMemo(() => {
    const map = new Map<string, CSPrice>();
    for (const price of pricesQuery.data?.records ?? []) {
      if (price.priceDate === priceDateValue) map.set(price.materialCode, price);
    }
    return map;
  }, [pricesQuery.data, priceDateValue]);
  const removePriceDraft = (code: string) => {
    setPriceDrafts((prev) => {
      const next = { ...prev };
      delete next[code];
      return next;
    });
  };
  const handlePriceBlur = (material: Material) => {
    if (pricePending || !(material.code in priceDrafts)) return;
    const raw = priceDrafts[material.code];
    if (raw == null) {
      removePriceDraft(material.code);
      return;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      removePriceDraft(material.code);
      return;
    }
    const rounded = Number(value.toFixed(2));
    const savedPrice = priceByMaterial.get(material.code);
    const savedValue = savedPrice ? savedPrice.unitPriceCents / 100 : null;
    if (savedValue != null && Math.abs(savedValue - rounded) < 0.0001) {
      removePriceDraft(material.code);
      return;
    }
    setPriceDrafts((prev) => ({ ...prev, [material.code]: rounded }));
    setPricePending({ code: material.code, name: material.name, value: rounded, saved: savedValue });
  };
  const confirmPriceSave = async () => {
    if (!pricePending || priceSaving) return;
    setPriceSaving(true);
    try {
      await csUpdatePrice({
        priceDate: priceDateValue,
        materialCode: pricePending.code,
        unitPrice: pricePending.value,
      });
      message.success(pricePending.saved == null ? '单价已保存' : '单价已修改');
      removePriceDraft(pricePending.code);
      setPricePending(null);
      await invalidateSettlementQueries();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存失败');
      removePriceDraft(pricePending.code);
      setPricePending(null);
    } finally {
      setPriceSaving(false);
    }
  };

  // 申请单
  const [requestStatus, setRequestStatus] = useState<string>('');
  const [requestPartyCode, setRequestPartyCode] = useState<string | undefined>(undefined);
  const [requestDirection, setRequestDirection] = useState<CSDirectionFilter>('ALL');
  const [requestKeywordInput, setRequestKeywordInput] = useState('');
  const requestKeyword = useDebouncedValue(requestKeywordInput.trim(), 250);
  const [requestPage, setRequestPage] = useState(1);
  const [requestPageSize, setRequestPageSize] = useState(10);
  const [activeRequestId, setActiveRequestId] = useState<number | null>(null);
  const requestsQuery = useQuery({
    queryKey: ['cs-requests', requestStatus, requestPartyCode, requestDirection, requestKeyword, requestPage, requestPageSize],
    queryFn: () =>
      csRequests({
        status: requestStatus || undefined,
        partyCode: requestPartyCode || undefined,
        direction: requestDirection === 'ALL' ? undefined : requestDirection,
        keyword: requestKeyword || undefined,
        page: requestPage,
        pageSize: requestPageSize,
      }),
  });
  const requestDetailQuery = useQuery({
    queryKey: ['cs-request-detail', activeRequestId],
    enabled: activeRequestId != null,
    queryFn: () => csRequest(activeRequestId as number),
  });
  const [rejectReason, setRejectReason] = useState('');
  const [rejectTarget, setRejectTarget] = useState<number | null>(null);
  const [voucherFiles, setVoucherFiles] = useState<UploadFile[]>([]);
  const [paying, setPaying] = useState(false);
  const payingRef = useRef(false);
  const [acting, setActing] = useState(false);
  const actingRef = useRef(false);
  const [paymentMethod, setPaymentMethod] = useState('银行转账');
  const [resubmitTarget, setResubmitTarget] = useState<CSRequest | null>(null);

  const refreshRequests = async () => {
    await invalidateSettlementQueries();
    await qc.refetchQueries({ queryKey: ['cs-requests'] });
  };

  const runAction = async (action: () => Promise<unknown>, success: string) => {
    if (actingRef.current) return;
    actingRef.current = true;
    setActing(true);
    try {
      await action();
      message.success(success);
      await refreshRequests();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '操作失败');
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  };

  const payActive = async () => {
    if (payingRef.current) return;
    if (!activeRequestId) return;
    const files = voucherFiles.flatMap((item) => (item.originFileObj ? [item.originFileObj] : []));
    if (files.length === 0 || files.length > 5) {
      message.error('请上传 1～5 张 PNG/JPG 支付凭证');
      return;
    }
    if (files.some((file) => !['image/png', 'image/jpeg'].includes(file.type))) {
      message.error('支付凭证仅支持 PNG/JPG');
      return;
    }
    payingRef.current = true;
    setPaying(true);
    try {
      const uploaded = await uploadFiles(files, { businessModule: 'customer-settlement', remark: '客户端结算支付凭证' });
      if (uploaded.failed.length > 0 || uploaded.succeeded.length === 0) {
        message.error(uploaded.failed[0]?.message ?? '支付凭证上传失败');
        return;
      }
      await csPay(activeRequestId, uploaded.succeeded.map((item) => item.id), paymentMethod);
      message.success('支付已完成');
      setVoucherFiles([]);
      setPaymentMethod('银行转账');
      await refreshRequests();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '支付失败');
    } finally {
      payingRef.current = false;
      setPaying(false);
    }
  };

  const downloadVoucher = async (fileId: number) => {
    try {
      const blob = await downloadFile(fileId);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      message.error('凭证读取失败');
    }
  };

  const requestColumns: ColumnsType<CSRequest> = [
    { title: '申请单号', dataIndex: 'requestNo', key: 'requestNo', width: 176, ellipsis: true },
    { title: '客户', dataIndex: 'partyName', key: 'partyName', width: 220, ellipsis: true },
    { title: '方向', dataIndex: 'direction', key: 'direction', width: 80, render: (v: CSDirection) => (v === 'inbound' ? '入厂' : '出厂') },
    { title: '笔数', dataIndex: 'totalCount', key: 'totalCount', align: 'right', width: 70 },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 130, render: (_, row) => weightText(row.totalWeightMilliTonne) },
    { title: '总金额(元)', dataIndex: 'totalAmount', key: 'totalAmount', align: 'right', width: 120 },
    { title: '状态', dataIndex: 'status', key: 'status', width: 92, render: (v: CSRequestStatus) => <Tag color={STATUS_LABEL[v]?.color}>{STATUS_LABEL[v]?.text ?? v}</Tag> },
    { title: '提交人', dataIndex: 'createdByName', key: 'createdByName', width: 120, ellipsis: true },
    { title: '提交时间', dataIndex: 'createdAt', key: 'createdAt', width: 170, render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm') },
    { title: '操作', key: 'actions', width: 90, render: (_, row) => <Button type="link" onClick={() => { setActiveRequestId(row.id); setVoucherFiles([]); }}>详情</Button> },
  ];

  const detail = requestDetailQuery.data;
  const voucherIds = detail?.voucherFileIds ?? [];

  // 榜单
  const [rankRange, setRankRange] = useState<[Dayjs, Dayjs]>([dayjs().startOf('month'), dayjs().endOf('month')]);
  const rankFrom = rankRange[0].format('YYYY-MM-DD');
  const rankTo = rankRange[1].format('YYYY-MM-DD');
  const rankingsQuery = useQuery({
    queryKey: ['cs-rankings', rankFrom, rankTo],
    queryFn: () => csRankings({ from: rankFrom, to: rankTo }),
  });
  const rankingColumns: ColumnsType<CSRankingRow> = [
    { title: '名称', key: 'name', width: 260, ellipsis: true, render: (_, row) => row.name || row.key },
    { title: '已确认笔数', dataIndex: 'count', key: 'count', align: 'right', width: 120 },
    { title: '已确认重量(吨)', key: 'weight', align: 'right', width: 150, render: (_, row) => weightText(row.weightMilliTonne) },
    { title: '已确认金额(元)', dataIndex: 'amount', key: 'amount', align: 'right', width: 150 },
    { title: '已支付金额(元)', dataIndex: 'paidAmount', key: 'paidAmount', align: 'right', width: 150 },
    { title: '待审核金额(元)', dataIndex: 'pendingAmount', key: 'pendingAmount', align: 'right', width: 150 },
  ];
  const datePriceColumns: ColumnsType<CSDatePriceRankingRow> = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 120 },
    {
      title: '物料',
      key: 'material',
      width: 220,
      ellipsis: true,
      render: (_, row) => `${row.materialName}（${row.materialCode}）`,
    },
    { title: '单价(元/吨)', dataIndex: 'unitPrice', key: 'unitPrice', align: 'right', width: 120 },
    { title: '已确认笔数', dataIndex: 'count', key: 'count', align: 'right', width: 120 },
    { title: '已确认重量(吨)', key: 'weight', align: 'right', width: 150, render: (_, row) => weightText(row.weightMilliTonne) },
    { title: '已确认金额(元)', dataIndex: 'amount', key: 'amount', align: 'right', width: 150 },
    { title: '已支付金额(元)', dataIndex: 'paidAmount', key: 'paidAmount', align: 'right', width: 150 },
    { title: '待审核金额(元)', dataIndex: 'pendingAmount', key: 'pendingAmount', align: 'right', width: 150 },
  ];

  // 往来台账
  const [ledgerPartyCode, setLedgerPartyCode] = useState<string | undefined>(queryParty);
  const [ledgerDirection, setLedgerDirection] = useState<CSDirection>(
    queryDirection === 'outbound' ? 'outbound' : 'inbound',
  );
  const [ledgerRange, setLedgerRange] = useState<[Dayjs, Dayjs] | null>([
    dayjs().startOf('month'),
    dayjs().endOf('day'),
  ]);
  const [exportingLedger, setExportingLedger] = useState(false);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(10);
  const ledgerFrom = ledgerRange?.[0].format('YYYY-MM-DD') ?? '';
  const ledgerTo = ledgerRange?.[1].format('YYYY-MM-DD') ?? '';
  const ledgerQuery = useQuery({
    queryKey: ['cs-ledger', ledgerPartyCode, ledgerDirection, ledgerFrom, ledgerTo],
    enabled: Boolean(ledgerPartyCode),
    queryFn: () =>
      csLedger({
        partyCode: ledgerPartyCode,
        direction: ledgerDirection,
        from: ledgerFrom || undefined,
        to: ledgerTo || undefined,
      }),
  });
  const exportLedger = async () => {
    if (!ledgerPartyCode) {
      message.error('请选择客户');
      return;
    }
    setExportingLedger(true);
    try {
      const blob = await csLedgerExport({
        partyCode: ledgerPartyCode,
        direction: ledgerDirection,
        from: ledgerFrom || undefined,
        to: ledgerTo || undefined,
      });
      downloadBlob(
        blob,
        `客户往来台账-${ledgerPartyCode}-${ledgerDirection === 'inbound' ? '入厂' : '出厂'}.csv`,
      );
      message.success('往来台账 CSV 已导出');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '导出失败');
    } finally {
      setExportingLedger(false);
    }
  };
  const ledger = ledgerQuery.data;
  const ledgerColumns: ColumnsType<CSLedgerRow> = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 100 },
    {
      title: '类型',
      dataIndex: 'rowType',
      key: 'rowType',
      width: 72,
      render: (value: CSLedgerRow['rowType']) =>
        value === 'payment' ? <Tag color="red">付款</Tag> : <Tag>货款</Tag>,
    },
    { title: '过磅单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 164, ellipsis: true, render: (value?: string) => value || '-' },
    { title: '付款申请单号', dataIndex: 'requestNo', key: 'requestNo', width: 150, ellipsis: true, render: (value: string) => value || '-' },
    {
      title: '物料',
      key: 'material',
      width: 168,
      ellipsis: true,
      render: (_, row) =>
        row.rowType === 'payment'
          ? '货款支付'
          : `${row.materialName ?? ''}${row.materialSpec ? ` / ${row.materialSpec}` : ''}`,
    },
    {
      title: '结算重量(吨)',
      key: 'weight',
      align: 'right',
      width: 112,
      render: (_, row) => (row.rowType === 'charge' ? weightText(row.weightMilliTonne) : '-'),
    },
    {
      title: '单价(元/吨)',
      dataIndex: 'unitPrice',
      key: 'unitPrice',
      align: 'right',
      width: 96,
      render: (value?: string) => value || '-',
    },
    { title: '金额(元)', dataIndex: 'amount', key: 'amount', align: 'right', width: 100 },
    { title: '累计已付(元)', dataIndex: 'paidToDate', key: 'paidToDate', align: 'right', width: 108 },
    { title: '未结账余额(元)', dataIndex: 'balance', key: 'balance', align: 'right', width: 114 },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 84,
      render: (value: string) => (
        <Tag color={LEDGER_STATUS_LABEL[value]?.color ?? 'default'}>
          {LEDGER_STATUS_LABEL[value]?.text ?? value}
        </Tag>
      ),
    },
    { title: '付款方式', dataIndex: 'paymentMethod', key: 'paymentMethod', width: 88, render: (value?: string) => value || '-' },
    { title: '备注', dataIndex: 'remark', key: 'remark', width: 150, ellipsis: true, render: (value?: string) => value || '-' },
  ];

  return (
    <div>
      <PageHeader title="客户结算" />
      <Card>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'settle',
              label: '客户结算',
              children: (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <Space wrap>
                    <Select
                      style={{ width: 140 }}
                      value={direction}
                      onChange={(value: CSDirectionFilter) => {
                        setDirection(value);
                        setTicketPage(1);
                      }}
                      options={[
                        { label: '全部', value: 'ALL' },
                        { label: '入厂', value: 'inbound' },
                        { label: '出厂', value: 'outbound' },
                      ]}
                    />
                    <Select
                      showSearch
                      filterOption={(input, option) => filterCSPartyOption(input, option)}
                      placeholder="全部公司"
                      style={{ width: 260 }}
                      value={partyCode}
                      onChange={(value) => {
                        setPartyCode(value ?? 'ALL');
                        setTicketPage(1);
                      }}
                      options={settlePartySelectOptions}
                    />
                    <Select
                      style={{ width: 130 }}
                      value={ticketStatus}
                      onChange={(value) => {
                        setTicketStatus(value);
                        setTicketPage(1);
                      }}
                      options={[
                        { label: '未结算', value: 'UNSETTLED' },
                        { label: '已结算', value: 'SETTLED' },
                        { label: '全部', value: 'ALL' },
                      ]}
                    />
                    <RangePicker value={ticketRange} onChange={(vals) => { if (vals?.[0] && vals?.[1]) { setTicketRange([vals[0], vals[1]]); setTicketPage(1); } }} />
                    <Input.Search
                      allowClear
                      placeholder="单号 / 车牌 / 物料 / 厂区"
                      style={{ width: 240 }}
                      value={ticketKeywordInput}
                      onChange={(event) => {
                        setTicketKeywordInput(event.target.value);
                        setTicketPage(1);
                      }}
                      onSearch={(value) => {
                        setTicketKeywordInput(value);
                        setTicketPage(1);
                      }}
                    />
                  </Space>
                  <Table
                    className={styles.nowrapTable}
                    rowKey="id"
                    size="small"
                    loading={ticketsQuery.isLoading}
                    dataSource={ticketRecords}
                    columns={ticketColumns}
                    rowSelection={{
                      hideSelectAll: true,
                      selectedRowKeys: selectedTicketIds,
                      preserveSelectedRowKeys: true,
                      onChange: (keys, rows) => {
                        const nextIds = keys.map((key) => Number(key));
                        setSelectedTicketIds(nextIds);
                        setPickedTickets((prev) => {
                          const next: Record<number, CSTicket> = {};
                          nextIds.forEach((id) => {
                            const existing = prev[id] ?? rows.find((row) => row.id === id) ?? ticketRecords.find((row) => row.id === id);
                            if (existing) next[id] = existing;
                          });
                          return next;
                        });
                      },
                      getCheckboxProps: (row) => {
                        const otherScope = selectedScope
                          ? row.partyCode !== selectedScope.partyCode ||
                            row.direction !== selectedScope.direction
                          : false;
                        return { disabled: row.settled || otherScope };
                      },
                    }}
                    pagination={{
                      current: ticketPage,
                      pageSize: ticketPageSize,
                      total: ticketsQuery.data?.total ?? 0,
                      showSizeChanger: true,
                      pageSizeOptions: ['10', '20', '50', '100'],
                      showTotal: (total) => `共 ${total} 条`,
                      onChange: (page, size) => {
                        const nextSize = Number(size);
                        if (nextSize !== ticketPageSize) {
                          setTicketPageSize(nextSize);
                          setTicketPage(1);
                        } else {
                          setTicketPage(page);
                        }
                      },
                    }}
                  />
                  <Card size="small" title="所选过磅单明细与吨数汇总">
                    {selectedTickets.length === 0 ? (
                      <Typography.Text type="secondary">请选择过磅单</Typography.Text>
                    ) : (
                      <>
                        <Space wrap style={{ marginBottom: 12 }}>
                          {selectedScope ? (
                            <Tag color="purple">
                              {selectedScope.partyName || selectedScope.partyCode} ·{' '}
                              {selectedScope.direction === 'inbound' ? '入厂' : '出厂'}
                            </Tag>
                          ) : null}
                          {hasMixedScope ? (
                            <Tag color="error">一张申请单只能结算同一客户、同一方向的过磅单</Tag>
                          ) : null}
                          <Tag color="blue">已选 {selectedTickets.length} 笔</Tag>
                          <Tag color="green">结算重量合计 {weightText(totalWeight)} 吨</Tag>
                          <Tag color="gold">本次结账金额 {totalAmount} 元</Tag>
                          <Tag color={allPricesReady ? 'success' : 'warning'}>
                            {allPricesReady ? '对账正确' : '待完善单价'}
                          </Tag>
                        </Space>
                        <LocalPagedTable<CSTicket>
                          resetKey={`selected-${selectedTicketIds.join(',')}`}
                          rowKey="id"
                          loading={false}
                          dataSource={selectedTickets}
                          columns={selectedColumns}
                        />
                        <Typography.Title level={5} style={{ marginTop: 16, marginBottom: 8 }}>
                          按日期 / 物料 / 单价汇总
                        </Typography.Title>
                        <LocalPagedTable
                          resetKey={`groups-${selectedTicketIds.join(',')}`}
                          rowKey="key"
                          loading={false}
                          dataSource={groupSummaries}
                          columns={[
                            { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
                            {
                              title: '物料',
                              key: 'material',
                              width: 240,
                              ellipsis: true,
                              render: (_, row) => `${row.materialName}（${row.materialCode}）`,
                            },
                            {
                              title: '单价(元/吨)',
                              key: 'unitPrice',
                              align: 'right',
                              width: 120,
                              render: (_, row) => (row.unitPriceCents > 0 ? amountText(row.unitPriceCents) : '待填写'),
                            },
                            { title: '笔数', dataIndex: 'count', key: 'count', align: 'right', width: 70 },
                            { title: '结算重量(吨)', key: 'weight', align: 'right', width: 120, render: (_, row) => weightText(row.weight) },
                            { title: '金额(元)', key: 'amount', align: 'right', width: 115, render: (_, row) => amountText(row.amountCents) },
                          ]}
                          summary={() => (
                            <Table.Summary.Row>
                              <Table.Summary.Cell index={0} colSpan={3}>
                                <strong>合计</strong>
                              </Table.Summary.Cell>
                              <Table.Summary.Cell index={3} align="right">
                                <strong>{selectedTickets.length}</strong>
                              </Table.Summary.Cell>
                              <Table.Summary.Cell index={4} align="right">
                                <strong>{weightText(totalWeight)}</strong>
                              </Table.Summary.Cell>
                              <Table.Summary.Cell index={5} align="right">
                                <strong>{totalAmount}</strong>
                              </Table.Summary.Cell>
                            </Table.Summary.Row>
                          )}
                        />
                        <Space style={{ marginTop: 12 }} wrap>
                          {groupedKeys.filter(({ key }) => !prices[key]).map(({ key, date, materialName }) => (
                            <Tag key={key} color="warning">
                              {date} {materialName} 单价待维护
                            </Tag>
                          ))}
                        </Space>
                        <div style={{ marginTop: 12 }}>
                          <Button
                            type="primary"
                            loading={submitting}
                            onClick={() => void submitRequest()}
                            disabled={!can('customer-settlement:request') || hasMixedScope}
                          >
                            生成并提交付款申请
                          </Button>
                        </div>
                      </>
                    )}
                  </Card>
                </Space>
              ),
            },
            {
              key: 'prices',
              label: '单价维护',
              children: (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <DatePicker
                    value={priceDate}
                    onChange={(value) => {
                      if (!value) return;
                      setPriceDate(value);
                      setPriceDrafts({});
                      setPricePending(null);
                    }}
                  />
                  <LocalPagedTable<Material>
                    resetKey={priceDateValue}
                    rowKey="code"
                    loading={materialsQuery.isLoading || pricesQuery.isLoading}
                    dataSource={materialRows}
                    columns={[
                      { title: '物料编码', dataIndex: 'code', key: 'code', width: 140 },
                      {
                        title: '物料名称',
                        dataIndex: 'name',
                        key: 'name',
                        width: 180,
                        render: (name: string, row) => (row.enabled ? name : <Tag>{name} · 停用</Tag>),
                      },
                      { title: '规格', dataIndex: 'spec', key: 'spec', width: 220, ellipsis: true, render: (spec: string) => spec || '-' },
                      {
                        title: '单价(元/吨)',
                        key: 'unitPrice',
                        width: 180,
                        render: (_, material) => {
                          const saved = priceByMaterial.get(material.code);
                          const hasDraft = material.code in priceDrafts;
                          const value = hasDraft
                            ? priceDrafts[material.code]
                            : saved
                              ? saved.unitPriceCents / 100
                              : null;
                          return (
                            <InputNumber
                              min={0}
                              precision={2}
                              step={0.01}
                              placeholder="未维护"
                              disabled={!can('customer-settlement:price')}
                              value={value}
                              onChange={(next) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [material.code]: next == null ? null : Number(next),
                                }))
                              }
                              onBlur={() => handlePriceBlur(material)}
                              onPressEnter={(event) => (event.target as HTMLInputElement).blur()}
                              style={{ width: 140 }}
                            />
                          );
                        },
                      },
                    ]}
                  />
                </Space>
              ),
            },
            {
              key: 'requests',
              label: '付款申请',
              children: (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <Space wrap>
                    <Input.Search
                      allowClear
                      placeholder="申请单号 / 客户"
                      style={{ width: 230 }}
                      value={requestKeywordInput}
                      onChange={(event) => {
                        setRequestKeywordInput(event.target.value);
                        setRequestPage(1);
                      }}
                      onSearch={(value) => {
                        setRequestKeywordInput(value);
                        setRequestPage(1);
                      }}
                    />
                    <Select
                      showSearch
                      allowClear
                      filterOption={(input, option) => filterCSPartyOption(input, option)}
                      placeholder="全部公司"
                      style={{ width: 240 }}
                      value={requestPartyCode}
                      onChange={(value) => {
                        setRequestPartyCode(value);
                        setRequestPage(1);
                      }}
                      options={partySelectOptions}
                    />
                    <Select
                      style={{ width: 130 }}
                      value={requestDirection}
                      onChange={(value: CSDirectionFilter) => {
                        setRequestDirection(value);
                        setRequestPage(1);
                      }}
                      options={[
                        { label: '全部方向', value: 'ALL' },
                        { label: '入厂', value: 'inbound' },
                        { label: '出厂', value: 'outbound' },
                      ]}
                    />
                    <Select
                      allowClear
                      placeholder="全部状态"
                      style={{ width: 150 }}
                      value={requestStatus || undefined}
                      onChange={(value) => {
                        setRequestStatus(value ?? '');
                        setRequestPage(1);
                      }}
                      options={Object.entries(STATUS_LABEL).map(([value, item]) => ({ label: item.text, value }))}
                    />
                  </Space>
                  <Table
                    className={styles.nowrapTable}
                    rowKey="id"
                    size="small"
                    loading={requestsQuery.isLoading}
                    dataSource={requestsQuery.data?.records ?? []}
                    columns={requestColumns}
                    onRow={(row) => ({
                      onClick: (event) => {
                        if ((event.target as HTMLElement).closest('button, a, input')) return;
                        setActiveRequestId(row.id);
                        setVoucherFiles([]);
                      },
                      style: { cursor: 'pointer' },
                    })}
                    pagination={{
                      current: requestPage,
                      pageSize: requestPageSize,
                      total: requestsQuery.data?.total ?? 0,
                      showSizeChanger: true,
                      pageSizeOptions: ['10', '20', '50', '100'],
                      showTotal: (total) => `共 ${total} 条`,
                      onChange: (page, size) => {
                        const nextSize = Number(size);
                        if (nextSize !== requestPageSize) {
                          setRequestPageSize(nextSize);
                          setRequestPage(1);
                        } else {
                          setRequestPage(page);
                        }
                      },
                    }}
                  />
                </Space>
              ),
            },
            {
              key: 'rankings',
              label: '结算榜单',
              children: (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <RangePicker value={rankRange} onChange={(vals) => { if (vals?.[0] && vals?.[1]) setRankRange([vals[0], vals[1]]); }} />
                  <Card size="small" title="客户金额榜">
                    <LocalPagedTable<CSRankingRow>
                      resetKey={`customer-${rankFrom}-${rankTo}`}
                      rowKey={(row) => `c-${row.key}`}
                      loading={rankingsQuery.isLoading}
                      dataSource={rankingsQuery.data?.customers ?? []}
                      columns={rankingColumns}
                    />
                  </Card>
                  <Card size="small" title="物料汇总">
                    <LocalPagedTable<CSRankingRow>
                      resetKey={`material-${rankFrom}-${rankTo}`}
                      rowKey={(row) => `m-${row.key}`}
                      loading={rankingsQuery.isLoading}
                      dataSource={rankingsQuery.data?.materials ?? []}
                      columns={rankingColumns}
                    />
                  </Card>
                  <Card size="small" title="厂区汇总">
                    <LocalPagedTable<CSRankingRow>
                      resetKey={`site-${rankFrom}-${rankTo}`}
                      rowKey={(row) => `s-${row.key}`}
                      loading={rankingsQuery.isLoading}
                      dataSource={rankingsQuery.data?.sites ?? []}
                      columns={rankingColumns}
                    />
                  </Card>
                  <Card size="small" title="日期单价汇总">
                    <LocalPagedTable<CSDatePriceRankingRow>
                      resetKey={`date-price-${rankFrom}-${rankTo}`}
                      rowKey={(row) => `${row.date}-${row.materialCode}-${row.unitPrice}`}
                      loading={rankingsQuery.isLoading}
                      dataSource={rankingsQuery.data?.datePrices ?? []}
                      columns={datePriceColumns}
                    />
                  </Card>
                </Space>
              ),
            },
            {
              key: 'ledger',
              label: '往来台账',
              children: (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <Space wrap>
                    <Select
                      style={{ width: 130 }}
                      value={ledgerDirection}
                      onChange={(value: CSDirection) => {
                        setLedgerDirection(value);
                        setLedgerPage(1);
                      }}
                      options={[
                        { label: '入厂', value: 'inbound' },
                        { label: '出厂', value: 'outbound' },
                      ]}
                    />
                    <Select
                      showSearch
                      filterOption={(input, option) => filterCSPartyOption(input, option)}
                      placeholder="选择客户"
                      style={{ width: 260 }}
                      value={ledgerPartyCode}
                      onChange={(value) => {
                        setLedgerPartyCode(value);
                        setLedgerPage(1);
                      }}
                      options={partySelectOptions}
                    />
                    <RangePicker
                      allowClear
                      value={ledgerRange}
                      onChange={(values) => {
                        setLedgerPage(1);
                        if (values?.[0] && values[1]) setLedgerRange([values[0], values[1]]);
                        else setLedgerRange(null);
                      }}
                    />
                    <Button
                      onClick={() => void exportLedger()}
                      loading={exportingLedger}
                      disabled={!ledgerPartyCode}
                    >
                      导出台账 CSV
                    </Button>
                  </Space>
                  {!ledgerPartyCode ? (
                    <Typography.Text type="secondary">请选择客户</Typography.Text>
                  ) : (
                    <>
                      {ledger ? (
                        <Space wrap>
                          <Tag>期初余额 {ledger.summary.openingBalance} 元</Tag>
                          <Tag>本期笔数 {ledger.summary.chargeCount}</Tag>
                          <Tag>本期货款 {ledger.summary.chargeAmount} 元</Tag>
                          <Tag color="blue">本期已付 {ledger.summary.paidAmount} 元</Tag>
                          <Tag color={ledger.summary.balanced ? 'success' : 'warning'}>
                            未结账余额 {ledger.summary.closingBalance} 元
                          </Tag>
                          <Tag color={ledger.summary.balanced ? 'success' : 'error'}>
                            {ledger.summary.balanced ? '对账正确' : '存在未结账'}
                          </Tag>
                          {ledger.summary.unpricedCount > 0 ? (
                            <Tag color="warning">单价待维护 {ledger.summary.unpricedCount} 笔</Tag>
                          ) : null}
                        </Space>
                      ) : null}
                      <Table
                        className={styles.nowrapTable}
                        rowKey="key"
                        size="small"
                        loading={ledgerQuery.isLoading}
                        dataSource={ledger?.rows ?? []}
                        columns={ledgerColumns}
                        pagination={{
                          current: ledgerPage,
                          pageSize: ledgerPageSize,
                          total: ledger?.rows.length ?? 0,
                          showSizeChanger: true,
                          pageSizeOptions: ['10', '20', '50', '100'],
                          showTotal: (total) => `共 ${total} 条`,
                          onChange: (page, size) => {
                            const nextSize = Number(size);
                            if (nextSize !== ledgerPageSize) {
                              setLedgerPageSize(nextSize);
                              setLedgerPage(1);
                            } else {
                              setLedgerPage(page);
                            }
                          },
                        }}
                        scroll={{ x: 1506 }}
                        rowClassName={(row) => (row.rowType === 'payment' ? styles.paymentRow : '')}
                      />
                    </>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Drawer
        open={activeRequestId != null}
        width={940}
        title={detail ? `${detail.requestNo} · ${STATUS_LABEL[detail.status]?.text ?? detail.status}` : '付款申请'}
        onClose={() => setActiveRequestId(null)}
        extra={
          detail ? (
            <Space wrap>
              {detail.status === 'PENDING' && can('customer-settlement:request') && (
                <Button danger disabled={acting} onClick={() => void runAction(() => csWithdraw(detail.id), '申请已撤销')}>撤销</Button>
              )}
              {detail.status === 'REJECTED' && can('customer-settlement:request') && (
                <>
                  <Button type="primary" disabled={acting} onClick={() => setResubmitTarget(detail)}>修改重提</Button>
                  <Button danger disabled={acting} onClick={() => void runAction(() => csWithdraw(detail.id), '申请已作废')}>作废</Button>
                </>
              )}
              {detail.status === 'PENDING' && can('customer-settlement:approve') && (
                <>
                  <Button type="primary" disabled={acting} onClick={() => void runAction(() => csApprove(detail.id), '审批通过')}>同意</Button>
                  <Button danger disabled={acting} onClick={() => { setRejectReason(''); setRejectTarget(detail.id); }}>驳回</Button>
                </>
              )}
            </Space>
          ) : null
        }
      >
        {detail ? (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Typography.Text>
              {detail.partyName} · {detail.direction === 'inbound' ? '入厂' : '出厂'} · {detail.totalCount} 笔 · {weightText(detail.totalWeightMilliTonne)} 吨 · {detail.totalAmount} 元
            </Typography.Text>
            <Descriptions
              size="small"
              column={2}
              items={[
                {
                  key: 'created',
                  label: '提交',
                  children: `${detail.createdByName || '-'} · ${dayjs(detail.createdAt).format('YYYY-MM-DD HH:mm')}`,
                },
                {
                  key: 'approved',
                  label: detail.status === 'REJECTED' ? '驳回' : '审批',
                  children: detail.approvedByName
                    ? `${detail.approvedByName}${detail.approvedAt ? ` · ${dayjs(detail.approvedAt).format('YYYY-MM-DD HH:mm')}` : ''}`
                    : '-',
                },
                ...(detail.paidAt
                  ? [
                      {
                        key: 'paid',
                        label: '支付',
                        children: `${detail.paidByName || '-'} · ${dayjs(detail.paidAt).format('YYYY-MM-DD HH:mm')}`,
                      },
                      {
                        key: 'method',
                        label: '付款方式',
                        children: detail.paymentMethod || '-',
                      },
                    ]
                  : []),
              ]}
            />
            {detail.rejectReason ? <Typography.Text type="danger">驳回原因：{detail.rejectReason}</Typography.Text> : null}
            <LocalPagedTable<CSRequestItem>
              resetKey={`detail-items-${detail.id}`}
              rowKey="id"
              loading={false}
              dataSource={detail.items ?? []}
              scroll={{ x: 780 }}
              columns={[
                { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 104 },
                { title: '过磅单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 174, ellipsis: true },
                { title: '物料', dataIndex: 'materialName', key: 'materialName', width: 210, ellipsis: true },
                { title: '结算重量(吨)', key: 'weight', align: 'right', width: 126, render: (_, row) => weightText(row.weightMilliTonne) },
                { title: '单价(元/吨)', dataIndex: 'unitPrice', key: 'unitPrice', align: 'right', width: 112 },
                { title: '金额(元)', dataIndex: 'amount', key: 'amount', align: 'right', width: 110 },
              ]}
            />
            {detail.status === 'APPROVED' && can('customer-settlement:cashier') ? (
              <Card size="small" title="支付凭证">
                <Upload
                  multiple
                  accept="image/png,image/jpeg"
                  beforeUpload={() => false}
                  fileList={voucherFiles}
                  onChange={({ fileList }) => setVoucherFiles(fileList.slice(0, 5))}
                >
                  <Button>选择 PNG/JPG（最多 5 张）</Button>
                </Upload>
                <div style={{ marginTop: 12 }}>
                  <Space wrap>
                    <Select
                      style={{ width: 132 }}
                      value={paymentMethod}
                      onChange={setPaymentMethod}
                      options={PAYMENT_METHOD_OPTIONS}
                    />
                    <Button type="primary" loading={paying} onClick={() => void payActive()}>完成支付</Button>
                  </Space>
                </div>
              </Card>
            ) : null}
            {voucherIds.length > 0 ? (
              <Card size="small" title="支付凭证">
                <Space wrap>
                  {voucherIds.map((id) => (
                    <Button key={id} size="small" onClick={() => void downloadVoucher(id)}>查看凭证 #{id}</Button>
                  ))}
                </Space>
              </Card>
            ) : null}
            <Card size="small" title="流转记录">
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                {(detail.events ?? []).map((event) => {
                  const meta = EVENT_META[event.action] ?? { label: event.action, color: 'default' };
                  return (
                    <div key={event.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <Tag color={meta.color} style={{ marginInlineEnd: 0 }}>{meta.label}</Tag>
                      <Typography.Text style={{ flex: 1 }}>
                        <Typography.Text type="secondary">
                          {dayjs(event.createdAt).format('YYYY-MM-DD HH:mm:ss')} · {event.actorName || '系统'} ·{' '}
                        </Typography.Text>
                        {event.message || event.action}
                      </Typography.Text>
                    </div>
                  );
                })}
              </Space>
            </Card>
          </Space>
        ) : null}
      </Drawer>

      <Modal
        open={rejectTarget != null}
        title="驳回付款申请"
        okText="驳回"
        okButtonProps={{ danger: true }}
        onCancel={() => setRejectTarget(null)}
        onOk={() => {
          if (!rejectReason.trim()) {
            message.error('请填写驳回原因');
            return;
          }
          const id = rejectTarget as number;
          setRejectTarget(null);
          void runAction(() => csReject(id, rejectReason), '已驳回');
        }}
      >
        <Input.TextArea rows={4} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="驳回原因" />
      </Modal>

      <Modal
        open={pricePending != null}
        title={pricePending?.saved == null ? '确认保存单价' : '确认修改单价'}
        okText="保存"
        cancelText="取消"
        confirmLoading={priceSaving}
        onCancel={() => {
          if (priceSaving) return;
          if (pricePending) removePriceDraft(pricePending.code);
          setPricePending(null);
        }}
        onOk={() => void confirmPriceSave()}
      >
        <Typography.Text>
          {pricePending
            ? pricePending.saved == null
              ? `确认保存 ${priceDateValue} ${pricePending.name} 单价为 ${pricePending.value.toFixed(2)} 元/吨？`
              : `确认将 ${priceDateValue} ${pricePending.name} 单价从 ${pricePending.saved.toFixed(2)} 修改为 ${pricePending.value.toFixed(2)} 元/吨？`
            : null}
        </Typography.Text>
      </Modal>

      {resubmitTarget ? (
        <CustomerSettlementResubmitDrawer
          key={resubmitTarget.id}
          request={resubmitTarget}
          onClose={() => setResubmitTarget(null)}
          onSubmitted={(updated) => {
            setResubmitTarget(null);
            void (async () => {
              await refreshRequests();
              setActiveRequestId(updated.id);
            })();
          }}
        />
      ) : null}
    </div>
  );
}
