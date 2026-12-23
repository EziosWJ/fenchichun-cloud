import { useEffect, useMemo, useState } from 'react';
import {
  App,
  Button,
  Card,
  DatePicker,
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
import { PageHeader } from '../../components/PageHeader';
import { downloadFile, uploadFiles } from '../../features/files/api';
import { materials, parties } from '../../features/weighbridge/api';
import {
  csApprove,
  csCreatePrice,
  csCreateRequest,
  csPay,
  csPrices,
  csReject,
  csRequest,
  csRequests,
  csRankings,
  csResubmit,
  csTickets,
  csWithdraw,
  type CSDirection,
  type CSPrice,
  type CSRankingRow,
  type CSRequest,
  type CSRequestStatus,
  type CSTicket,
} from '../../features/customer-settlement/api';
import { useAuthStore } from '../../stores/useAuthStore';

const { RangePicker } = DatePicker;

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

function amountText(weightMilliTonne: number, priceCents: number, existing?: string): string {
  if (existing) return existing;
  if (!priceCents) return '0.00';
  return (((weightMilliTonne * priceCents) + 500) / 1000 / 100).toFixed(2);
}

export default function CustomerSettlementPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const permissions = useAuthStore((state) => state.permissions);
  const can = (code: string) => permissions.includes(code);
  const [tab, setTab] = useState('settle');

  // 客户结算
  const [direction, setDirection] = useState<CSDirection>('inbound');
  const [partyCode, setPartyCode] = useState<string | undefined>();
  const [ticketStatus, setTicketStatus] = useState('UNSETTLED');
  const [ticketRange, setTicketRange] = useState<[Dayjs, Dayjs]>([
    dayjs().startOf('month'),
    dayjs().endOf('month'),
  ]);
  const [ticketPage, setTicketPage] = useState(1);
  const [selectedTicketIds, setSelectedTicketIds] = useState<number[]>([]);
  const [prices, setPrices] = useState<Record<string, CSPrice>>({});
  const [priceInputs, setPriceInputs] = useState<Record<string, number | null>>({});
  const [submitting, setSubmitting] = useState(false);

  const partiesQuery = useQuery({ queryKey: ['cs-parties'], queryFn: parties });
  const materialsQuery = useQuery({ queryKey: ['cs-materials'], queryFn: materials });
  const from = ticketRange[0].format('YYYY-MM-DD');
  const to = ticketRange[1].format('YYYY-MM-DD');
  const ticketsQuery = useQuery({
    queryKey: ['cs-tickets', partyCode, direction, ticketStatus, from, to, ticketPage],
    enabled: Boolean(partyCode),
    queryFn: () =>
      csTickets({
        partyCode,
        direction,
        status: ticketStatus,
        from,
        to,
        page: ticketPage,
        pageSize: 20,
        sort: 'desc',
      }),
  });
  const ticketRecords = useMemo(() => ticketsQuery.data?.records ?? [], [ticketsQuery.data]);
  const selectedTickets = useMemo(
    () => ticketRecords.filter((item) => selectedTicketIds.includes(item.id)),
    [ticketRecords, selectedTicketIds],
  );

  useEffect(() => {
    setSelectedTicketIds([]);
  }, [partyCode, direction, ticketStatus, from, to, ticketPage]);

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
    const map = new Map<string, { date: string; materialCode: string; materialName: string; weight: number }>();
    selectedTickets.forEach((ticket) => {
      const key = keyOf(ticket.businessDate, ticket.materialCode);
      const current = map.get(key);
      if (current) current.weight += ticket.weightMilliTonne;
      else
        map.set(key, {
          date: ticket.businessDate,
          materialCode: ticket.materialCode,
          materialName: ticket.materialName,
          weight: ticket.weightMilliTonne,
        });
    });
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [selectedTickets]);

  const totalWeight = selectedTickets.reduce((sum, item) => sum + item.weightMilliTonne, 0);
  const totalAmountCents = selectedTickets.reduce((sum, ticket) => {
    const key = keyOf(ticket.businessDate, ticket.materialCode);
    const fixed = prices[key];
    const cents = fixed ? fixed.unitPriceCents : Math.round((priceInputs[key] ?? 0) * 100);
    return sum + ((ticket.weightMilliTonne * cents + 500) / 1000);
  }, 0);
  const totalAmount = (totalAmountCents / 100).toFixed(2);

  const submitRequest = async () => {
    if (!partyCode) {
      message.error('请选择客户');
      return;
    }
    if (selectedTickets.length === 0) {
      message.error('请选择未结算过磅单');
      return;
    }
    const missing = groupedKeys.filter(({ key }) => !prices[key] && !(priceInputs[key] && priceInputs[key]! > 0));
    if (missing.length > 0) {
      message.error(`请填写 ${missing[0]?.date} ${missing[0]?.materialName} 的单价`);
      return;
    }
    setSubmitting(true);
    try {
      const party = partiesQuery.data?.find((item) => item.code === partyCode);
      await csCreateRequest({
        partyCode,
        partyName: party?.name,
        direction,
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
      setPriceInputs({});
      await qc.invalidateQueries({ queryKey: ['cs-'] });
      setTab('requests');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  const ticketColumns: ColumnsType<CSTicket> = [
    { title: '过磅单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 140 },
    { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 110 },
    { title: '物料', key: 'material', render: (_, row) => `${row.materialName}${row.materialSpec ? ` / ${row.materialSpec}` : ''}` },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', width: 120 },
    { title: '车牌', dataIndex: 'plate', key: 'plate', width: 100 },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 130, render: (_, row) => weightText(row.weightMilliTonne) },
    { title: '状态', dataIndex: 'settled', key: 'settled', width: 90, render: (v: boolean) => (v ? <Tag color="success">已结算</Tag> : <Tag>未结算</Tag>) },
  ];

  const selectedColumns: ColumnsType<CSTicket> = [
    { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 110 },
    { title: '单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 140 },
    { title: '物料', key: 'material', render: (_, row) => row.materialName },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 110, render: (_, row) => weightText(row.weightMilliTonne) },
    {
      title: '单价(元/吨)',
      key: 'price',
      width: 140,
      render: (_, row) => {
        const key = keyOf(row.businessDate, row.materialCode);
        if (prices[key]) return <Typography.Text>{prices[key].unitPrice}</Typography.Text>;
        return (
          <InputNumber
            min={0}
            precision={2}
            value={priceInputs[key] ?? null}
            onChange={(value) => setPriceInputs((prev) => ({ ...prev, [key]: value == null ? null : Number(value) }))}
            style={{ width: 110 }}
          />
        );
      },
    },
    {
      title: '金额(元)',
      key: 'amount',
      align: 'right',
      width: 120,
      render: (_, row) => {
        const key = keyOf(row.businessDate, row.materialCode);
        const cents = prices[key]?.unitPriceCents ?? Math.round((priceInputs[key] ?? 0) * 100);
        return amountText(row.weightMilliTonne, cents);
      },
    },
  ];

  // 单价维护
  const [pricePage, setPricePage] = useState(1);
  const [priceDate, setPriceDate] = useState<Dayjs>(dayjs());
  const [priceMaterial, setPriceMaterial] = useState<string | undefined>();
  const [priceValue, setPriceValue] = useState<number | null>(null);
  const pricesQuery = useQuery({
    queryKey: ['cs-price-list', pricePage],
    queryFn: () => csPrices({ page: pricePage, pageSize: 20 }),
  });
  const savePrice = async () => {
    if (!priceMaterial || priceValue == null) {
      message.error('请选择日期、物料并填写单价');
      return;
    }
    try {
      await csCreatePrice({ priceDate: priceDate.format('YYYY-MM-DD'), materialCode: priceMaterial, unitPrice: Number(priceValue) });
      message.success('单价已保存');
      setPriceValue(null);
      await qc.invalidateQueries({ queryKey: ['cs-price-list'] });
      await qc.invalidateQueries({ queryKey: ['cs-'] });
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存失败');
    }
  };

  // 申请单
  const [requestStatus, setRequestStatus] = useState<string>('');
  const [requestPage, setRequestPage] = useState(1);
  const [activeRequestId, setActiveRequestId] = useState<number | null>(null);
  const requestsQuery = useQuery({
    queryKey: ['cs-requests', requestStatus, requestPage],
    queryFn: () => csRequests({ status: requestStatus || undefined, page: requestPage, pageSize: 20 }),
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

  const refreshRequests = async () => {
    await qc.invalidateQueries({ queryKey: ['cs-requests'] });
    await qc.invalidateQueries({ queryKey: ['cs-request-detail'] });
    await qc.invalidateQueries({ queryKey: ['cs-'] });
  };

  const runAction = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      message.success(success);
      await refreshRequests();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '操作失败');
    }
  };

  const payActive = async () => {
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
    setPaying(true);
    try {
      const uploaded = await uploadFiles(files, { businessModule: 'customer-settlement', remark: '客户端结算支付凭证' });
      if (uploaded.failed.length > 0 || uploaded.succeeded.length === 0) {
        message.error(uploaded.failed[0]?.message ?? '支付凭证上传失败');
        return;
      }
      await csPay(activeRequestId, uploaded.succeeded.map((item) => item.id));
      message.success('支付已完成');
      setVoucherFiles([]);
      await refreshRequests();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '支付失败');
    } finally {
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
    { title: '申请单号', dataIndex: 'requestNo', key: 'requestNo', width: 170 },
    { title: '客户', dataIndex: 'partyName', key: 'partyName' },
    { title: '方向', dataIndex: 'direction', key: 'direction', width: 80, render: (v: CSDirection) => (v === 'inbound' ? '入厂' : '出厂') },
    { title: '笔数', dataIndex: 'totalCount', key: 'totalCount', align: 'right', width: 70 },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 130, render: (_, row) => weightText(row.totalWeightMilliTonne) },
    { title: '总金额(元)', dataIndex: 'totalAmount', key: 'totalAmount', align: 'right', width: 120 },
    { title: '状态', dataIndex: 'status', key: 'status', width: 90, render: (v: CSRequestStatus) => <Tag color={STATUS_LABEL[v]?.color}>{STATUS_LABEL[v]?.text ?? v}</Tag> },
    { title: '提交人', dataIndex: 'createdByName', key: 'createdByName', width: 100 },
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
    { title: '名称', key: 'name', render: (_, row) => row.name || row.key },
    { title: '笔数', dataIndex: 'count', key: 'count', align: 'right' },
    { title: '结算重量(吨)', key: 'weight', align: 'right', render: (_, row) => weightText(row.weightMilliTonne) },
    { title: '金额(元)', dataIndex: 'amount', key: 'amount', align: 'right' },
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
                      onChange={(value: CSDirection) => setDirection(value)}
                      options={[
                        { label: '入厂', value: 'inbound' },
                        { label: '出厂', value: 'outbound' },
                      ]}
                    />
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder="选择客户"
                      style={{ width: 220 }}
                      value={partyCode}
                      onChange={setPartyCode}
                      options={(partiesQuery.data ?? []).map((party) => ({ label: `${party.name}（${party.code}）`, value: party.code }))}
                    />
                    <Select
                      style={{ width: 130 }}
                      value={ticketStatus}
                      onChange={setTicketStatus}
                      options={[
                        { label: '未结算', value: 'UNSETTLED' },
                        { label: '已结算', value: 'SETTLED' },
                        { label: '全部', value: 'ALL' },
                      ]}
                    />
                    <RangePicker value={ticketRange} onChange={(vals) => { if (vals?.[0] && vals?.[1]) setTicketRange([vals[0], vals[1]]); }} />
                  </Space>
                  <Table
                    rowKey="id"
                    size="small"
                    loading={ticketsQuery.isLoading}
                    dataSource={ticketRecords}
                    columns={ticketColumns}
                    rowSelection={{
                      selectedRowKeys: selectedTicketIds,
                      onChange: (keys) => setSelectedTicketIds(keys as number[]),
                      getCheckboxProps: (row) => ({ disabled: row.settled }),
                    }}
                    pagination={{
                      current: ticketPage,
                      pageSize: 20,
                      total: ticketsQuery.data?.total ?? 0,
                      onChange: setTicketPage,
                    }}
                  />
                  <Card size="small" title={`已选 ${selectedTickets.length} 笔 · 结算重量 ${weightText(totalWeight)} 吨 · 总金额 ${totalAmount} 元`}>
                    {selectedTickets.length === 0 ? (
                      <Typography.Text type="secondary">请选择过磅单</Typography.Text>
                    ) : (
                      <>
                        <Table rowKey="id" size="small" pagination={false} dataSource={selectedTickets} columns={selectedColumns} />
                        <Space style={{ marginTop: 12 }} wrap>
                          {groupedKeys.filter(({ key }) => !prices[key]).map(({ key, date, materialName }) => (
                            <Tag key={key} color="warning">
                              {date} {materialName} 未维护单价，请在明细中临时填写
                            </Tag>
                          ))}
                        </Space>
                        <div style={{ marginTop: 12 }}>
                          <Button type="primary" loading={submitting} onClick={() => void submitRequest()} disabled={!can('customer-settlement:request')}>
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
                  <Space wrap>
                    <DatePicker value={priceDate} onChange={(value) => { if (value) setPriceDate(value); }} />
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder="物料"
                      style={{ width: 220 }}
                      value={priceMaterial}
                      onChange={setPriceMaterial}
                      options={(materialsQuery.data ?? []).map((item) => ({ label: `${item.name} / ${item.spec}（${item.code}）`, value: item.code }))}
                    />
                    <InputNumber min={0} precision={2} placeholder="单价(元/吨)" value={priceValue} onChange={(value) => setPriceValue(value == null ? null : Number(value))} />
                    <Button type="primary" disabled={!can('customer-settlement:price')} onClick={() => void savePrice()}>保存单价</Button>
                  </Space>
                  <Table
                    rowKey={(row) => `${row.priceDate}-${row.materialCode}`}
                    size="small"
                    loading={pricesQuery.isLoading}
                    dataSource={pricesQuery.data?.records ?? []}
                    pagination={{ current: pricePage, pageSize: 20, total: pricesQuery.data?.total ?? 0, onChange: setPricePage }}
                    columns={[
                      { title: '日期', dataIndex: 'priceDate', key: 'priceDate' },
                      { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode' },
                      { title: '物料名称', dataIndex: 'materialName', key: 'materialName' },
                      { title: '单价(元/吨)', dataIndex: 'unitPrice', key: 'unitPrice', align: 'right' },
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
                  <Select
                    allowClear
                    placeholder="全部状态"
                    style={{ width: 160 }}
                    value={requestStatus || undefined}
                    onChange={(value) => { setRequestStatus(value ?? ''); setRequestPage(1); }}
                    options={Object.entries(STATUS_LABEL).map(([value, item]) => ({ label: item.text, value }))}
                  />
                  <Table
                    rowKey="id"
                    size="small"
                    loading={requestsQuery.isLoading}
                    dataSource={requestsQuery.data?.records ?? []}
                    columns={requestColumns}
                    pagination={{ current: requestPage, pageSize: 20, total: requestsQuery.data?.total ?? 0, onChange: setRequestPage }}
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
                    <Table rowKey={(row) => `c-${row.key}`} size="small" pagination={false} loading={rankingsQuery.isLoading} dataSource={rankingsQuery.data?.customers ?? []} columns={rankingColumns} />
                  </Card>
                  <Card size="small" title="物料汇总">
                    <Table rowKey={(row) => `m-${row.key}`} size="small" pagination={false} loading={rankingsQuery.isLoading} dataSource={rankingsQuery.data?.materials ?? []} columns={rankingColumns} />
                  </Card>
                  <Card size="small" title="厂区汇总">
                    <Table rowKey={(row) => `s-${row.key}`} size="small" pagination={false} loading={rankingsQuery.isLoading} dataSource={rankingsQuery.data?.sites ?? []} columns={rankingColumns} />
                  </Card>
                  <Card size="small" title="日期单价汇总">
                    <Table
                      rowKey={(row) => `${row.date}-${row.materialCode}-${row.unitPrice}`}
                      size="small"
                      pagination={false}
                      loading={rankingsQuery.isLoading}
                      dataSource={rankingsQuery.data?.datePrices ?? []}
                      columns={[
                        { title: '日期', dataIndex: 'date', key: 'date' },
                        { title: '物料', key: 'material', render: (_, row) => `${row.materialName}（${row.materialCode}）` },
                        { title: '单价(元/吨)', dataIndex: 'unitPrice', key: 'unitPrice', align: 'right' },
                        { title: '笔数', dataIndex: 'count', key: 'count', align: 'right' },
                        { title: '结算重量(吨)', key: 'weight', align: 'right', render: (_, row) => weightText(row.weightMilliTonne) },
                        { title: '金额(元)', dataIndex: 'amount', key: 'amount', align: 'right' },
                      ]}
                    />
                  </Card>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Drawer
        open={activeRequestId != null}
        width={760}
        title={detail ? `${detail.requestNo} · ${STATUS_LABEL[detail.status]?.text ?? detail.status}` : '付款申请'}
        onClose={() => setActiveRequestId(null)}
        extra={
          detail ? (
            <Space wrap>
              {detail.status === 'PENDING' && can('customer-settlement:request') && (
                <Button danger onClick={() => void runAction(() => csWithdraw(detail.id), '申请已撤销')}>撤销</Button>
              )}
              {detail.status === 'REJECTED' && can('customer-settlement:request') && (
                <>
                  <Button type="primary" onClick={() => void runAction(() => csResubmit(detail.id), '已重新提交')}>重新提交</Button>
                  <Button danger onClick={() => void runAction(() => csWithdraw(detail.id), '申请已作废')}>作废</Button>
                </>
              )}
              {detail.status === 'PENDING' && can('customer-settlement:approve') && (
                <>
                  <Button type="primary" onClick={() => void runAction(() => csApprove(detail.id), '审批通过')}>同意</Button>
                  <Button danger onClick={() => { setRejectReason(''); setRejectTarget(detail.id); }}>驳回</Button>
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
            {detail.rejectReason ? <Typography.Text type="danger">驳回原因：{detail.rejectReason}</Typography.Text> : null}
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detail.items ?? []}
              columns={[
                { title: '日期', dataIndex: 'businessDate', key: 'businessDate' },
                { title: '单号', dataIndex: 'ticketNo', key: 'ticketNo' },
                { title: '物料', dataIndex: 'materialName', key: 'materialName' },
                { title: '结算重量(吨)', key: 'weight', align: 'right', render: (_, row) => weightText(row.weightMilliTonne) },
                { title: '单价', dataIndex: 'unitPrice', key: 'unitPrice', align: 'right' },
                { title: '金额', dataIndex: 'amount', key: 'amount', align: 'right' },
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
                  <Button type="primary" loading={paying} onClick={() => void payActive()}>完成支付</Button>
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
              <Space direction="vertical">
                {(detail.events ?? []).map((event) => (
                  <Typography.Text key={event.id}>
                    {dayjs(event.createdAt).format('YYYY-MM-DD HH:mm:ss')} · {event.actorName || '系统'} · {event.message || event.action}
                  </Typography.Text>
                ))}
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
    </div>
  );
}
