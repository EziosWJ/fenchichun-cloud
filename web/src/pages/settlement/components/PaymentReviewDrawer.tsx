import { useState } from 'react';
import {
  Alert,
  Button,
  Drawer,
  Image,
  Input,
  Popconfirm,
  Skeleton,
  Space,
  Table,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQueries, useQuery } from '@tanstack/react-query';
import { paymentEvents, proof } from '../../../features/settlement/api';
import {
  eventActionLabels,
  groupLinesByDayAndPrice,
  money,
  statusColor,
  tons,
  type SettlementSegment,
} from '../../../features/settlement/format';
import {
  isPaymentReceived,
  isPaymentTodo,
  paymentLegacyTransfers,
  paymentProofIds,
  paymentStatusLabel,
  paymentTotal,
  type PaymentCapabilities,
} from '../../../features/settlement/payments';
import type { Payment, Ticket } from '../../../features/settlement/types';
import { getApiErrorMessage } from '../../../lib/api/errors';
import { formatBeijingTime } from '../../../features/weighbridge/time';
import styles from '../settlement.module.css';

interface PaymentReviewDrawerProps {
  payment: Payment | null;
  capabilities: PaymentCapabilities;
  busy: boolean;
  hasNextTodo?: boolean;
  onNextTodo?: () => void;
  onRun: (body: Record<string, unknown>) => void;
  onClose: () => void;
}

const QUICK_RETURN_REASONS = ['截图模糊', '未查到账', '金额不符', '磅单已作废重开'];

const ticketColumns: ColumnsType<Ticket> = [
  { title: '业务日', dataIndex: 'day' },
  { title: '厂区', dataIndex: 'site' },
  { title: '磅单号', dataIndex: 'number', render: (v: string) => <span className="monoCode">{v}</span> },
  { title: '车牌', dataIndex: 'plate', render: (v: string) => <span className="plateBadge">{v}</span> },
  { title: '净重（吨）', dataIndex: 'kg', align: 'right', render: tons },
  { title: '单价（元/吨）', dataIndex: 'cents', align: 'right', render: (n: number) => (n ? money(n) : '—') },
  { title: '金额（元）', dataIndex: 'amount', align: 'right', render: (n: number) => (n ? money(n) : '—') },
  {
    title: '校验',
    render: (_, t) => (t.state === 'changed' ? <Tag color="error">已变化</Tag> : <Tag color="success">一致</Tag>),
  },
];

const segmentColumns: ColumnsType<SettlementSegment> = [
  { title: '业务日', dataIndex: 'day' },
  { title: '单价（元/吨）', dataIndex: 'cents', align: 'right', render: (n: number) => (n ? money(n) : '—') },
  { title: '车次', dataIndex: 'count', align: 'right' },
  { title: '净重（吨）', dataIndex: 'totalKg', align: 'right', render: tons },
  { title: '小计金额（元）', dataIndex: 'totalAmount', align: 'right', render: (n: number) => (n ? money(n) : '—') },
];

function ReviewBody({
  p,
  capabilities,
  busy,
  hasNextTodo,
  onNextTodo,
  onRun,
}: {
  p: Payment;
  capabilities: PaymentCapabilities;
  busy: boolean;
  hasNextTodo?: boolean;
  onNextTodo?: () => void;
  onRun: (body: Record<string, unknown>) => void;
}) {
  const [reason, setReason] = useState('');
  const proofIds = paymentProofIds(p);
  const legacyTransfers = paymentLegacyTransfers(p);

  const proofQueries = useQueries({
    queries: proofIds.map((id) => ({
      queryKey: ['dg-proof', id],
      queryFn: () => proof(id),
      enabled: capabilities.canViewProof,
      gcTime: 0,
      retry: false,
    })),
  });

  const eventsQuery = useQuery({
    queryKey: ['dg-payment-events', p.id],
    queryFn: () => paymentEvents(p.id),
    retry: false,
  });

  const segments = groupLinesByDayAndPrice(p.lines);
  const sortedLines = [...p.lines].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
  const totalCount = p.lines.length;
  const totalKg = p.lines.reduce((n, t) => n + t.kg, 0);
  const totalAmount = paymentTotal(p);
  const canAct = capabilities.canConfirm && isPaymentTodo(p);
  const trimmedReason = reason.trim();

  return (
    <div className={styles.reviewLayout}>
      <div className={styles.reviewColumn}>
        <div className={styles.subtotalBar}>
          <strong>{p.name}</strong>
          <Tag color={statusColor[p.state]}>{paymentStatusLabel(p.state)}</Tag>
          <span>应收总额：<strong>¥{money(totalAmount)}</strong> 元</span>
          <span>提交时间：{formatBeijingTime(p.createdAt)}</span>
          {p.submittedByName && <span>提交人：{p.submittedByName}</span>}
          {isPaymentReceived(p) && p.confirmedByName && <span>确认人：{p.confirmedByName}</span>}
          {isPaymentReceived(p) && p.confirmedAt && <span>确认时间：{formatBeijingTime(p.confirmedAt)}</span>}
          {capabilities.canViewAccount && p.account && <span>收款账户：{p.account}</span>}
        </div>

        {p.changed && <Alert type="error" showIcon title="磅单已作废或归属发生变化，请核对后退回" />}
        {p.state === 'returned' && p.reason && (
          <Alert type="warning" showIcon title={`退回原因：${p.reason}`} />
        )}
        {p.remark?.trim() && (
          <div className={styles.remarkBox}>
            <Typography.Text type="secondary">客户备注：</Typography.Text>
            <span>{p.remark.trim()}</span>
          </div>
        )}

        <Typography.Text strong>付款凭证（{proofIds.length} 张）</Typography.Text>

        {capabilities.canViewProof ? (
          proofIds.length > 0 ? (
            <Image.PreviewGroup>
              <div className={styles.proofGrid}>
                {proofIds.map((id, i) => {
                  const pq = proofQueries[i];
                  const b = pq?.data?.proof;
                  return (
                    <div key={id} className={styles.proofTile}>
                      {pq?.isFetching ? (
                        <Skeleton.Image active style={{ width: 96, height: 72 }} />
                      ) : b ? (
                        <Image
                          alt={`付款凭证 ${i + 1}`}
                          width={120}
                          height={92}
                          style={{ objectFit: 'cover' }}
                          src={'data:image/' + (b.startsWith('/9j/') ? 'jpeg' : 'png') + ';base64,' + b}
                        />
                      ) : (
                        <Button size="small" type="link" onClick={() => void pq?.refetch()}>
                          {pq?.error ? '重试截图' : '加载截图'}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </Image.PreviewGroup>
          ) : (
            <Typography.Text type="secondary">无凭证图片</Typography.Text>
          )
        ) : (
          <Typography.Text type="secondary">无权查看付款凭证图片</Typography.Text>
        )}

        {legacyTransfers.length > 0 && (
          <Space wrap size={6}>
            {legacyTransfers.map((t) => (
              <Tag key={t.id} color="success">
                {[t.serial, t.received, t.amount ? `¥${money(t.amount)}` : ''].filter(Boolean).join(' · ')}
              </Tag>
            ))}
          </Space>
        )}

        {(canAct || (capabilities.canConfirm && hasNextTodo && onNextTodo)) && (
          <Space orientation="vertical" size="small" style={{ width: '100%' }}>
            <Space wrap>
              {canAct && (
                <Popconfirm
                  title={`确认收款 ¥${money(totalAmount)} 元？确认后不可撤销。`}
                  disabled={busy || p.changed}
                  onConfirm={() => onRun({ action: 'confirm', paymentId: p.id })}
                >
                  <Button type="primary" disabled={busy || p.changed}>
                    确认收款
                  </Button>
                </Popconfirm>
              )}
              {capabilities.canConfirm && hasNextTodo && onNextTodo && (
                <Button disabled={busy} onClick={onNextTodo}>
                  下一笔待确认
                </Button>
              )}
            </Space>

            {canAct && (
              <Space orientation="vertical" size="small" style={{ width: '100%' }}>
                <Space wrap size={6}>
                  {QUICK_RETURN_REASONS.map((tag) => (
                    <Tag
                      key={tag}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setReason(tag)}
                    >
                      {tag}
                    </Tag>
                  ))}
                </Space>
                <Space wrap>
                  <Input
                    value={reason}
                    maxLength={200}
                    style={{ width: 280 }}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="退回原因"
                  />
                  <Popconfirm
                    title="确认退回该笔付款凭证？"
                    disabled={busy || !trimmedReason}
                    onConfirm={() =>
                      onRun({ action: 'return', paymentId: p.id, reason: trimmedReason })
                    }
                  >
                    <Button danger disabled={busy || !trimmedReason}>
                      退回
                    </Button>
                  </Popconfirm>
                </Space>
              </Space>
            )}
          </Space>
        )}
      </div>

      <div className={styles.reviewColumn}>
        <Typography.Text strong>按业务日 / 单价分段小计</Typography.Text>
        <Table<SettlementSegment>
          size="small"
          pagination={false}
          columns={segmentColumns}
          rowKey="key"
          dataSource={segments}
          scroll={{ x: 480 }}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0}><strong>合计</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right">—</Table.Summary.Cell>
              <Table.Summary.Cell index={2} align="right"><strong>{totalCount}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={3} align="right"><strong>{tons(totalKg)}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={4} align="right">
                <strong>{totalAmount ? money(totalAmount) : '—'}</strong>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          )}
        />

        <Typography.Text strong>关联磅单明细（{sortedLines.length} 车）</Typography.Text>
        <Table<Ticket>
          size="small"
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          columns={ticketColumns}
          rowKey="id"
          dataSource={sortedLines}
          rowClassName={(t) => (t.state === 'changed' ? styles.changedRow : '')}
          scroll={{ x: 680 }}
        />

        <div className={styles.timelineCard}>
          <Typography.Text strong style={{ display: 'block', marginBottom: 10 }}>
            操作时间线
          </Typography.Text>
          {eventsQuery.isError ? (
            <Alert type="error" title={getApiErrorMessage(eventsQuery.error)} />
          ) : eventsQuery.isLoading ? (
            <Skeleton active paragraph={{ rows: 2 }} title={false} />
          ) : !eventsQuery.data?.length ? (
            <Typography.Text type="secondary">暂无操作记录</Typography.Text>
          ) : (
            <Timeline
              items={eventsQuery.data.map((ev, idx) => ({
                key: `${ev.action}-${ev.createdAt}-${idx}`,
                color:
                  ev.action === 'confirm'
                    ? 'green'
                    : ev.action === 'return' || ev.action === 'reverse'
                      ? 'red'
                      : 'blue',
                content: (
                  <div>
                    <Space size="small" wrap>
                      <strong>{eventActionLabels[ev.action] ?? ev.action}</strong>
                      <span>{ev.actorName || '系统'}</span>
                      <Typography.Text type="secondary">
                        {formatBeijingTime(ev.createdAt)}
                      </Typography.Text>
                    </Space>
                    {ev.reason && (
                      <div style={{ marginTop: 2 }}>
                        <Typography.Text type="secondary">{ev.reason}</Typography.Text>
                      </div>
                    )}
                  </div>
                ),
              }))}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function PaymentReviewDrawer({
  payment,
  capabilities,
  busy,
  hasNextTodo,
  onNextTodo,
  onRun,
  onClose,
}: PaymentReviewDrawerProps) {
  return (
    <Drawer
      title={payment ? `收款确认 #${payment.id} · ${payment.name}` : '收款确认'}
      open={Boolean(payment)}
      size="large"
      styles={{ wrapper: { width: 'min(1180px, 94vw)' } }}
      onClose={onClose}
      destroyOnHidden
    >
      {payment && (
        <ReviewBody
          key={`${payment.id}-${payment.state}`}
          p={payment}
          capabilities={capabilities}
          busy={busy}
          hasNextTodo={hasNextTodo}
          onNextTodo={onNextTodo}
          onRun={onRun}
        />
      )}
    </Drawer>
  );
}
