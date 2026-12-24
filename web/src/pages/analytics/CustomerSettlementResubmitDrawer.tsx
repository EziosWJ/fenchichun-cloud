import { useEffect, useMemo, useRef, useState } from 'react';
import {
  App,
  Button,
  Card,
  DatePicker,
  Drawer,
  Input,
  InputNumber,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import {
  csPrices,
  csResubmit,
  csTickets,
  type CSPrice,
  type CSRequest,
  type CSRequestItem,
  type CSTicket,
} from '../../features/customer-settlement/api';
import { useDebouncedValue } from '../../features/customer-settlement/useDebouncedValue';
import { LocalPagedTable } from './LocalPagedTable';
import styles from './CustomerSettlementPage.module.css';

const { RangePicker } = DatePicker;

function weightText(milliTonne: number): string {
  return (milliTonne / 1000).toFixed(3);
}

function keyOf(date: string, materialCode: string): string {
  return `${date}\u0000${materialCode}`;
}

function lineAmountCents(weightMilliTonne: number, priceCents: number): number {
  if (weightMilliTonne <= 0 || priceCents <= 0) return 0;
  return Math.floor((weightMilliTonne * priceCents + 500) / 1000);
}

function amountText(cents: number): string {
  return (cents / 100).toFixed(2);
}

function ticketFromItem(request: CSRequest, item: CSRequestItem): CSTicket {
  return {
    id: item.ticketId,
    ticketNo: item.ticketNo,
    plate: item.plate,
    siteCode: item.siteCode,
    siteName: '',
    partyCode: request.partyCode,
    partyName: request.partyName,
    materialCode: item.materialCode,
    materialName: item.materialName,
    materialSpec: item.materialSpec,
    direction: item.direction,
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

export function CustomerSettlementResubmitDrawer({
  request,
  onClose,
  onSubmitted,
}: {
  request: CSRequest;
  onClose: () => void;
  onSubmitted: (updated: CSRequest) => void;
}) {
  const { message } = App.useApp();
  const items = useMemo(() => request.items ?? [], [request]);
  const initialDateRange = useMemo<[Dayjs, Dayjs]>(() => {
    const dates = items.map((item) => item.businessDate).filter(Boolean).sort();
    const start = dates[0] ? dayjs(dates[0]) : dayjs().startOf('month');
    const end = dates.length > 0 ? dayjs(dates[dates.length - 1]) : dayjs();
    const today = dayjs();
    return [start.startOf('day'), end.isAfter(today) ? end.endOf('day') : today.endOf('day')];
  }, [items]);

  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs]>(initialDateRange);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keywordInput, setKeywordInput] = useState('');
  const keyword = useDebouncedValue(keywordInput.trim(), 250);
  const [selectedIds, setSelectedIds] = useState<number[]>(() => items.map((item) => item.ticketId));
  const [pickedTickets, setPickedTickets] = useState<Record<number, CSTicket>>(() => {
    const next: Record<number, CSTicket> = {};
    items.forEach((item) => {
      next[item.ticketId] = ticketFromItem(request, item);
    });
    return next;
  });
  const [prices, setPrices] = useState<Record<string, CSPrice>>({});
  const [priceInputs, setPriceInputs] = useState<Record<string, number | null>>({});
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const from = dateRange[0].format('YYYY-MM-DD');
  const to = dateRange[1].format('YYYY-MM-DD');
  const ticketsQuery = useQuery({
    queryKey: ['cs-resubmit-tickets', request.id, from, to, keyword, page, pageSize],
    queryFn: () =>
      csTickets({
        partyCode: request.partyCode,
        direction: request.direction,
        status: 'ALL',
        from,
        to,
        keyword: keyword || undefined,
        page,
        pageSize,
        sort: 'desc',
      }),
  });
  const ticketRecords = useMemo(() => ticketsQuery.data?.records ?? [], [ticketsQuery.data]);

  const selectedTickets = useMemo(
    () =>
      selectedIds
        .map((id) => pickedTickets[id])
        .filter((ticket): ticket is CSTicket => Boolean(ticket)),
    [selectedIds, pickedTickets],
  );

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
            const pageData = await csPrices({
              from: ticket.businessDate,
              to: ticket.businessDate,
              materialCode: ticket.materialCode,
              page: 1,
              pageSize: 5,
            });
            const match = pageData.records.find(
              (price) => price.priceDate === ticket.businessDate && price.materialCode === ticket.materialCode,
            );
            if (match) found[key] = match;
          } catch {
            // Missing price is entered manually below.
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

  const priceCentsOf = (key: string): number =>
    prices[key]?.unitPriceCents ?? Math.round((priceInputs[key] ?? 0) * 100);

  const groupedKeys = useMemo(() => {
    const map = new Map<string, { date: string; materialCode: string; materialName: string }>();
    selectedTickets.forEach((ticket) => {
      map.set(keyOf(ticket.businessDate, ticket.materialCode), {
        date: ticket.businessDate,
        materialCode: ticket.materialCode,
        materialName: ticket.materialName,
      });
    });
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [selectedTickets]);

  const totalWeight = selectedTickets.reduce((sum, item) => sum + item.weightMilliTonne, 0);
  const totalAmountCents = selectedTickets.reduce((sum, ticket) => {
    const key = keyOf(ticket.businessDate, ticket.materialCode);
    return sum + lineAmountCents(ticket.weightMilliTonne, priceCentsOf(key));
  }, 0);
  const allPricesReady = groupedKeys.every(({ key }) => priceCentsOf(key) > 0);

  const submit = async () => {
    if (submittingRef.current) return;
    if (selectedIds.length === 0) {
      message.error('请至少选择一张过磅单');
      return;
    }
    const missing = groupedKeys.filter(({ key }) => !prices[key] && !(priceInputs[key] && priceInputs[key]! > 0));
    if (missing.length > 0) {
      message.error(`请填写 ${missing[0]?.date} ${missing[0]?.materialName} 的单价`);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const updated = await csResubmit(request.id, {
        ticketIds: selectedIds,
        prices: groupedKeys.map(({ key, date, materialCode }) => ({
          priceDate: date,
          materialCode,
          unitPrice: prices[key]?.unitPriceCents
            ? prices[key].unitPriceCents / 100
            : Number(priceInputs[key] ?? 0),
        })),
      });
      message.success('已修改并重新提交审批');
      onSubmitted(updated);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '重新提交失败');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const selectedColumns: ColumnsType<CSTicket> = [
    { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 100 },
    { title: '过磅单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 166, ellipsis: true },
    {
      title: '物料',
      key: 'material',
      width: 196,
      ellipsis: true,
      render: (_, row) => `${row.materialName}${row.materialSpec ? ` / ${row.materialSpec}` : ''}`,
    },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 126, render: (_, row) => weightText(row.weightMilliTonne) },
    {
      title: '单价(元/吨)',
      key: 'price',
      width: 112,
      render: (_, row) => {
        const key = keyOf(row.businessDate, row.materialCode);
        if (prices[key]) return <Typography.Text>{prices[key].unitPrice}</Typography.Text>;
        return (
          <InputNumber
            min={0}
            precision={2}
            value={priceInputs[key] ?? null}
            onChange={(value) =>
              setPriceInputs((prev) => ({ ...prev, [key]: value == null ? null : Number(value) }))
            }
            style={{ width: 96 }}
          />
        );
      },
    },
    {
      title: '金额(元)',
      key: 'amount',
      align: 'right',
      width: 118,
      render: (_, row) => {
        const key = keyOf(row.businessDate, row.materialCode);
        return amountText(lineAmountCents(row.weightMilliTonne, priceCentsOf(key)));
      },
    },
  ];

  const availableColumns: ColumnsType<CSTicket> = [
    { title: '日期', dataIndex: 'businessDate', key: 'businessDate', width: 88 },
    { title: '过磅单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 142, ellipsis: true },
    {
      title: '物料',
      key: 'material',
      width: 120,
      ellipsis: true,
      render: (_, row) => `${row.materialName}${row.materialSpec ? ` / ${row.materialSpec}` : ''}`,
    },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', width: 100, ellipsis: true },
    { title: '车牌', dataIndex: 'plate', key: 'plate', width: 84, ellipsis: true },
    { title: '结算重量(吨)', key: 'weight', align: 'right', width: 100, render: (_, row) => weightText(row.weightMilliTonne) },
    {
      title: '状态',
      key: 'settled',
      width: 116,
      ellipsis: true,
      render: (_, row) => {
        if (selectedIds.includes(row.id)) return <Tag color="blue">本申请已选</Tag>;
        if (!row.settled) return <Tag color="success">未结算</Tag>;
        if (row.settledRequestId === request.id) return <Tag>本申请原单</Tag>;
        return <Tag color="default">已结算 {row.settledRequestNo}</Tag>;
      },
    },
  ];

  return (
    <Drawer
      open
      width={900}
      title={`修改重提 · ${request.requestNo}`}
      onClose={onClose}
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" loading={submitting} onClick={() => void submit()}>
            保存并重新提交
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Typography.Text>
          {request.partyName} · {request.direction === 'inbound' ? '入厂' : '出厂'}
        </Typography.Text>
        <Space wrap>
          <RangePicker
            value={dateRange}
            allowClear={false}
            onChange={(values) => {
              if (values?.[0] && values[1]) {
                setDateRange([values[0], values[1]]);
                setPage(1);
              }
            }}
          />
          <Input.Search
            allowClear
            placeholder="单号 / 车牌 / 物料 / 厂区"
            style={{ width: 230 }}
            value={keywordInput}
            onChange={(event) => {
              setKeywordInput(event.target.value);
              setPage(1);
            }}
            onSearch={(value) => {
              setKeywordInput(value);
              setPage(1);
            }}
          />
          <Tag color="blue">已选 {selectedTickets.length} 笔</Tag>
          <Tag>结算重量合计 {weightText(totalWeight)} 吨</Tag>
          <Tag color="gold">本次结账金额 {amountText(totalAmountCents)} 元</Tag>
          <Tag color={allPricesReady ? 'success' : 'warning'}>
            {allPricesReady ? '对账正确' : '待完善单价'}
          </Tag>
        </Space>
        <Table
          className={styles.nowrapTable}
          rowKey="id"
          size="small"
          loading={ticketsQuery.isLoading}
          dataSource={ticketRecords}
          columns={availableColumns}
          rowSelection={{
            hideSelectAll: true,
            selectedRowKeys: selectedIds,
            preserveSelectedRowKeys: true,
            onChange: (keys, rows) => {
              const nextIds = keys.map((key) => Number(key));
              setSelectedIds(nextIds);
              setPickedTickets((prev) => {
                const next = { ...prev };
                ticketRecords.forEach((record) => {
                  if (nextIds.includes(record.id)) next[record.id] = record;
                  else delete next[record.id];
                });
                rows.forEach((record) => {
                  if (nextIds.includes(record.id)) next[record.id] = record;
                });
                return next;
              });
            },
            getCheckboxProps: (row) => ({
              disabled: row.settled && row.settledRequestId !== request.id,
            }),
          }}
          pagination={{
            current: page,
            pageSize,
            total: ticketsQuery.data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (total) => `共 ${total} 条`,
            onChange: (nextPage, nextSize) => {
              const normalizedSize = Number(nextSize);
              if (normalizedSize !== pageSize) {
                setPageSize(normalizedSize);
                setPage(1);
              } else {
                setPage(nextPage);
              }
            },
          }}
        />
        <Card size="small" title="所选过磅单明细">
          {selectedTickets.length === 0 ? (
            <Typography.Text type="secondary">请选择过磅单</Typography.Text>
          ) : (
            <LocalPagedTable<CSTicket>
              resetKey={`resubmit-selected-${request.id}`}
              rowKey="id"
              dataSource={selectedTickets}
              columns={selectedColumns}
              scroll={{ x: 800 }}
            />
          )}
        </Card>
      </Space>
    </Drawer>
  );
}
