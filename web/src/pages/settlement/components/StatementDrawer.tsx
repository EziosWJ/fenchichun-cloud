import { useMemo, useState } from 'react';
import { App, Button, Drawer, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Copy, Download } from 'lucide-react';
import { downloadStatementExcel, ledger } from '../../../features/settlement/api';
import {
  formatStatementShareText,
  groupLinesByDayAndPrice,
  money,
  status,
  statusColor,
  tons,
  type SettlementSegment,
} from '../../../features/settlement/format';
import type { Ticket } from '../../../features/settlement/types';
import { ApiError, getApiErrorMessage } from '../../../lib/api/errors';
import styles from '../settlement.module.css';

export interface StatementTarget {
  party: string;
  partyName: string;
  from?: string;
  to?: string;
  tickets: Ticket[];
  explicitIds?: number[];
}

interface StatementDrawerProps {
  target: StatementTarget | null;
  onRefresh?: () => void;
  onClose: () => void;
}

const segmentColumns: ColumnsType<SettlementSegment> = [
  { title: '业务日', dataIndex: 'day' },
  { title: '单价（元/吨）', dataIndex: 'cents', align: 'right', render: (n: number) => (n ? money(n) : '—') },
  { title: '车次', dataIndex: 'count', align: 'right' },
  { title: '净重（吨）', dataIndex: 'totalKg', align: 'right', render: tons },
  { title: '小计金额（元）', dataIndex: 'totalAmount', align: 'right', render: (n: number) => (n ? money(n) : '—') },
];

const ticketColumns: ColumnsType<Ticket> = [
  { title: '业务日', dataIndex: 'day' },
  { title: '厂区', dataIndex: 'site' },
  { title: '磅单号', dataIndex: 'number', render: (v: string) => <span className="monoCode">{v}</span> },
  { title: '车牌', dataIndex: 'plate', render: (v: string) => <span className="plateBadge">{v}</span> },
  { title: '净重（吨）', dataIndex: 'kg', align: 'right', render: tons },
  { title: '单价（元/吨）', dataIndex: 'cents', align: 'right', render: (n: number) => (n ? money(n) : '—') },
  { title: '金额（元）', dataIndex: 'amount', align: 'right', render: (n: number) => (n ? money(n) : '—') },
  {
    title: '状态',
    render: (_, t) => (
      <Tag color={t.overdue ? 'error' : statusColor[t.state]}>
        {status[t.state] ?? t.state}
        {t.overdue ? ' · 逾期' : ''}
      </Tag>
    ),
  },
];

export function StatementDrawer({ target, onRefresh, onClose }: StatementDrawerProps) {
  const { message } = App.useApp();
  const [exporting, setExporting] = useState(false);
  const [copying, setCopying] = useState(false);

  const sortedTickets = useMemo(() => {
    if (!target) return [];
    return [...target.tickets]
      .filter((t) => t.state === 'open')
      .sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
  }, [target]);

  const segments = useMemo(() => groupLinesByDayAndPrice(sortedTickets), [sortedTickets]);
  const totalKg = useMemo(() => sortedTickets.reduce((n, t) => n + t.kg, 0), [sortedTickets]);
  const totalAmount = useMemo(() => sortedTickets.reduce((n, t) => n + t.amount, 0), [sortedTickets]);

  async function handleCopy() {
    if (!target || sortedTickets.length === 0) return;
    setCopying(true);
    try {
      const fresh = await ledger({ party: target.party, from: target.from, to: target.to });
      const freshById = new Map(fresh.tickets.map((t) => [t.id, t]));
      const staleMismatch = sortedTickets.some((orig) => {
        const cur = freshById.get(orig.id);
        return (
          !cur ||
          cur.state !== 'open' ||
          cur.cents !== orig.cents ||
          cur.amount !== orig.amount
        );
      });
      const freshOpenCount = fresh.tickets.filter((t) => t.state === 'open').length;
      if (staleMismatch || (!target.explicitIds?.length && freshOpenCount !== sortedTickets.length)) {
        void message.error('所选磅单状态或金额已变化，请刷新后重试');
        onRefresh?.();
        return;
      }
      const text = formatStatementShareText({
        partyName: target.partyName,
        from: target.from,
        to: target.to,
        tickets: sortedTickets,
      });
      await navigator.clipboard.writeText(text);
      void message.success('已复制对账文本');
    } catch (err) {
      if (err instanceof ApiError) {
        void message.error(getApiErrorMessage(err));
      } else {
        void message.error('复制失败，请手动导出对账单');
      }
    } finally {
      setCopying(false);
    }
  }

  async function handleExport() {
    if (!target) return;
    setExporting(true);
    try {
      await downloadStatementExcel({
        party: target.party,
        partyName: target.partyName,
        from: target.from,
        to: target.to,
        ticketIds: target.explicitIds,
      });
    } catch (err) {
      void message.error(getApiErrorMessage(err));
      if (err instanceof ApiError && err.status === 409) {
        onRefresh?.();
      }
    } finally {
      setExporting(false);
    }
  }

  return (
    <Drawer
      open={Boolean(target)}
      onClose={onClose}
      title={target ? `${target.partyName} · 对账单` : '对账单'}
      size="large"
      destroyOnHidden
      extra={
        target && (
          <Space>
            <Button
              icon={<Copy size={15} />}
              loading={copying}
              disabled={sortedTickets.length === 0 || exporting}
              onClick={() => void handleCopy()}
            >
              复制文本
            </Button>
            <Button
              type="primary"
              icon={<Download size={15} />}
              loading={exporting}
              disabled={sortedTickets.length === 0}
              onClick={() => void handleExport()}
            >
              导出对账单 (.xlsx)
            </Button>
          </Space>
        )
      }
    >
      {target && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <div className={styles.subtotalBar}>
            <span>客户编码：{target.party}</span>
            <span>车次：<strong>{sortedTickets.length}</strong></span>
            <span>净重：<strong>{tons(totalKg)}</strong> 吨</span>
            <span>应收合计：<strong>¥{money(totalAmount)}</strong> 元</span>
          </div>

          <Typography.Text strong>按业务日 / 单价分段小计</Typography.Text>
          <Table<SettlementSegment>
            size="small"
            pagination={false}
            columns={segmentColumns}
            rowKey="key"
            dataSource={segments}
            scroll={{ x: 560 }}
            summary={() => (
              <Table.Summary.Row>
                <Table.Summary.Cell index={0}><strong>合计</strong></Table.Summary.Cell>
                <Table.Summary.Cell index={1} align="right">—</Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right"><strong>{sortedTickets.length}</strong></Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right"><strong>{tons(totalKg)}</strong></Table.Summary.Cell>
                <Table.Summary.Cell index={4} align="right"><strong>{totalAmount ? money(totalAmount) : '—'}</strong></Table.Summary.Cell>
              </Table.Summary.Row>
            )}
          />

          <Typography.Text strong>逐车磅单明细</Typography.Text>
          <Table<Ticket>
            size="small"
            pagination={{ pageSize: 10, showSizeChanger: true }}
            columns={ticketColumns}
            rowKey="id"
            dataSource={sortedTickets}
            scroll={{ x: 760 }}
          />
        </Space>
      )}
    </Drawer>
  );
}
