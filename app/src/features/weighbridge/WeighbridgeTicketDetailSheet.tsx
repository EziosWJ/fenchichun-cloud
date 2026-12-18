import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from '@/components/ui';
import {
  BottomSheetModal,
  KeyValueGroup,
  MetricSummaryStrip,
  StatusBadge,
  type KeyValueItem,
} from '@/components/shared';
import { TicketPreviewModal } from '@/features/material-stats/TicketPreviewModal';
import { calcFinalNet } from './api';
import { beijingClockOf, beijingDateOf } from './time';
import type { NetAdjustmentItem, TicketResult } from './types';

function formatBeijingDateTime(iso?: string | null): string {
  const date = beijingDateOf(iso);
  const clock = beijingClockOf(iso);
  if (!date || !clock) return '—';
  return `${date} ${clock}`;
}

function formatWeightSource(source?: string | null): string {
  if (!source) return '—';
  if (source === 'scale') return '地磅';
  if (source === 'manual') return '人工录入';
  if (source === 'preset') return '预设';
  return source;
}

function formatAdjustmentLine(item: NetAdjustmentItem): string {
  const name = item.categoryName || item.categoryCode || '扣重';
  const rate =
    item.mode === 'percent' && item.rateBp !== undefined
      ? `（${(item.rateBp / 100).toFixed(2)}%）`
      : '';
  const amount = item.amount ? `${item.amount} 吨` : '—';
  return `${name}${rate}：${amount}`;
}

export interface WeighbridgeTicketDetailSheetProps {
  visible: boolean;
  item: TicketResult | null;
  onClose: () => void;
}

export function WeighbridgeTicketDetailSheet({
  visible,
  item,
  onClose,
}: WeighbridgeTicketDetailSheetProps) {
  const [previewOpen, setPreviewOpen] = useState(false);

  if (!item) return null;

  const { ticket } = item;
  const isVoid = item.status === 'void';
  const isReopened = !isVoid && Boolean(ticket.previousTicketNo);
  const isManualSupplement = ticket.entryType === 'manual_supplement';
  const netTons = calcFinalNet(ticket);
  const hasWeightChanged =
    (ticket.originalGross && ticket.originalGross !== ticket.finalGross) ||
    (ticket.originalTare && ticket.originalTare !== ticket.finalTare);

  const firstMoment = formatBeijingDateTime(ticket.firstWeighedAt ?? ticket.firstConfirmedAt);
  const secondMoment = formatBeijingDateTime(ticket.secondWeighedAt ?? ticket.secondConfirmedAt);
  const issuedMoment = formatBeijingDateTime(ticket.issuedAt);

  const detailItems: KeyValueItem[] = [
    {
      label: '物料 / 方向',
      value: `${ticket.materialName || ticket.materialCode || '—'}${ticket.materialSpec ? `（${ticket.materialSpec}）` : ''} · ${ticket.direction === 'outbound' ? '出厂' : '入厂'}`,
    },
    { label: '往来主体', value: ticket.partyName || '—' },
    { label: '过磅厂区', value: item.siteCode || '—' },
    { label: '出单时间', value: issuedMoment, tabular: true },
    {
      label: isManualSupplement ? '实际首磅时间' : '首磅时间',
      value: firstMoment,
      tabular: true,
    },
    {
      label: isManualSupplement ? '实际回磅时间' : '回磅时间',
      value: secondMoment,
      tabular: true,
    },
    {
      label: '重量来源',
      value: isManualSupplement
        ? `毛重 ${formatWeightSource(ticket.grossSource)} / 皮重 ${formatWeightSource(ticket.tareSource)}`
        : undefined,
      hideIfEmpty: true,
    },
    {
      label: '重开原单号',
      value: ticket.previousTicketNo || undefined,
      tabular: true,
      hideIfEmpty: true,
    },
    {
      label: '司机 / 电话',
      value:
        ticket.driver || ticket.driverPhone
          ? `${ticket.driver || '—'} ${ticket.driverPhone || ''}`.trim()
          : undefined,
      tabular: true,
      hideIfEmpty: true,
    },
    { label: '司磅员', value: ticket.issuerName || '—' },
    {
      label: '重量调整',
      value:
        ticket.adjustedBy || ticket.adjustedAt
          ? `${ticket.adjustedBy || '—'} · ${formatBeijingDateTime(ticket.adjustedAt)}`
          : undefined,
      tabular: true,
      hideIfEmpty: true,
    },
    {
      label: '调整备注',
      value: ticket.adjustmentRemark || undefined,
      hideIfEmpty: true,
    },
  ];

  return (
    <>
      <BottomSheetModal
        visible={visible && !previewOpen}
        title="过磅单明细"
        onClose={onClose}
        footer={
          <Button
            label="电子磅单预览"
            variant="primary"
            size="sm"
            className="w-full rounded-full"
            onPress={() => setPreviewOpen(true)}
          />
        }
      >
        <View className="gap-3 pb-2">
          <View className="rounded-2xl bg-surface-secondary/70 px-4 py-3.5">
            <View className="flex-row items-center justify-between gap-2">
              <View className="min-w-0 flex-1">
                <Text variant="title-sm" tabular className="font-semibold">
                  {ticket.plate || '—'}
                </Text>
                <Text variant="caption" tone="secondary" tabular className="mt-0.5">
                  磅单号：{ticket.ticketNo || '—'}
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                {isManualSupplement ? <StatusBadge label="人工补单" tone="warning" /> : null}
                <StatusBadge
                  label={isVoid ? '已作废' : isReopened ? '重开有效' : '有效磅单'}
                  tone={isVoid ? 'danger' : isReopened ? 'info' : 'success'}
                />
              </View>
            </View>

            {isVoid ? (
              <View className="mt-3 rounded-xl bg-danger-subtle px-3 py-2">
                <Text variant="caption" tone="danger">
                  作废原因：{item.voidReason || '—'}
                </Text>
                <Text variant="caption" tone="danger" tabular className="mt-0.5">
                  操作人：{item.voidedBy || '—'} · {formatBeijingDateTime(item.voidedAt)}
                </Text>
              </View>
            ) : null}
          </View>

          <MetricSummaryStrip
            tone="surface"
            className="bg-surface-secondary/70 shadow-none dark:border-0"
            items={[
              { label: '毛重', value: `${ticket.finalGross || '—'} 吨` },
              { label: '皮重', value: `${ticket.finalTare || '—'} 吨` },
              { label: '扣重', value: `${ticket.netAdjustment || '0.00'} 吨` },
              { label: '扣后净重', value: `${netTons} 吨`, tone: 'brand' },
            ]}
          />

          <View className="rounded-2xl bg-surface-secondary/45 px-4 py-1">
            <KeyValueGroup divided items={detailItems} />
          </View>

          {hasWeightChanged ? (
            <View className="rounded-xl bg-surface-secondary/70 px-3.5 py-2.5">
              <Text variant="caption" tone="secondary" tabular>
                原始称重：毛重 {ticket.originalGross || '—'} 吨 · 皮重 {ticket.originalTare || '—'} 吨
              </Text>
            </View>
          ) : null}

          {ticket.netAdjustments && ticket.netAdjustments.length > 0 ? (
            <View className="gap-1 rounded-xl bg-surface-secondary/70 px-3.5 py-2.5">
              <Text variant="caption" tone="secondary" className="font-semibold">
                扣重明细
              </Text>
              {ticket.netAdjustments.map((adj, idx) => (
                <Text
                  key={`${adj.categoryCode ?? 'adj'}-${idx}`}
                  variant="caption"
                  tone="secondary"
                  tabular
                >
                  {formatAdjustmentLine(adj)}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      </BottomSheetModal>

      <TicketPreviewModal
        visible={previewOpen}
        siteCode={item.siteCode}
        ticketNo={ticket.ticketNo}
        onClose={() => setPreviewOpen(false)}
      />
    </>
  );
}
