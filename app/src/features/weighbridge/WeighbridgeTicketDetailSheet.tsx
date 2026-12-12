import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Separator, Text } from '@/components/ui';
import { BottomSheetModal, StatusBadge } from '@/components/shared';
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

function DetailRow({
  label,
  value,
  tabular = false,
}: {
  label: string;
  value: string;
  tabular?: boolean;
}) {
  return (
    <View className="flex-row items-start justify-between gap-4">
      <Text variant="body-sm" tone="secondary">
        {label}
      </Text>
      <Text variant="body-sm" tabular={tabular} className="flex-1 text-right font-medium">
        {value || '—'}
      </Text>
    </View>
  );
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

  return (
    <>
      <BottomSheetModal
        visible={visible && !previewOpen}
        title="过磅单明细"
        onClose={onClose}
        footer={
          <Button
            label="电子磅单预览"
            variant="secondary"
            onPress={() => setPreviewOpen(true)}
          />
        }
      >
        <View className="rounded-xl border border-border bg-surface p-4">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1">
              <Text variant="title-sm" tabular>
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
            <View className="mt-3 rounded-xl border border-danger-border bg-danger-subtle px-3 py-2">
              <Text variant="caption" tone="danger">
                作废原因：{item.voidReason || '—'}
              </Text>
              <Text variant="caption" tone="danger" className="mt-0.5">
                操作人：{item.voidedBy || '—'} · 作废时间：{formatBeijingDateTime(item.voidedAt)}
              </Text>
            </View>
          ) : null}

          <Separator className="my-3.5" />

          <View className="gap-2.5">
            <DetailRow
              label="物料 / 方向"
              value={`${ticket.materialName || ticket.materialCode || '—'}${ticket.materialSpec ? `（${ticket.materialSpec}）` : ''} · ${ticket.direction === 'outbound' ? '出厂' : '入厂'}`}
            />
            <DetailRow label="往来主体" value={ticket.partyName || '—'} />
            <DetailRow label="过磅厂区" value={item.siteCode || '—'} />
            <DetailRow label="出单时间" value={issuedMoment} tabular />
            <DetailRow
              label={isManualSupplement ? '实际首磅时间' : '首磅时间'}
              value={firstMoment}
              tabular
            />
            <DetailRow
              label={isManualSupplement ? '实际回磅时间' : '回磅时间'}
              value={secondMoment}
              tabular
            />
            {isManualSupplement ? (
              <DetailRow
                label="重量来源"
                value={`毛重 ${formatWeightSource(ticket.grossSource)} / 皮重 ${formatWeightSource(ticket.tareSource)}`}
              />
            ) : null}
            {ticket.previousTicketNo ? (
              <DetailRow label="重开原单号" value={ticket.previousTicketNo} tabular />
            ) : null}
            {ticket.driver || ticket.driverPhone ? (
              <DetailRow
                label="司机 / 电话"
                value={`${ticket.driver || '—'} ${ticket.driverPhone || ''}`.trim()}
              />
            ) : null}
            <DetailRow label="司磅员" value={ticket.issuerName || '—'} />
            {ticket.adjustedBy || ticket.adjustedAt ? (
              <DetailRow
                label="重量调整"
                value={`${ticket.adjustedBy || '—'} · ${formatBeijingDateTime(ticket.adjustedAt)}`}
                tabular
              />
            ) : null}
            {ticket.adjustmentRemark ? (
              <DetailRow label="调整备注" value={ticket.adjustmentRemark} />
            ) : null}
          </View>

          <Separator className="my-3.5" />

          <View className="flex-row justify-between rounded-lg bg-surface-secondary px-3 py-2.5">
            <View>
              <Text variant="caption" tone="secondary">
                毛重
              </Text>
              <Text variant="body-strong" tabular className="mt-0.5">
                {ticket.finalGross || '—'} 吨
              </Text>
            </View>
            <View>
              <Text variant="caption" tone="secondary">
                皮重
              </Text>
              <Text variant="body-strong" tabular className="mt-0.5">
                {ticket.finalTare || '—'} 吨
              </Text>
            </View>
            <View>
              <Text variant="caption" tone="secondary">
                扣重
              </Text>
              <Text variant="body-strong" tabular className="mt-0.5">
                {ticket.netAdjustment || '0.00'} 吨
              </Text>
            </View>
            <View className="items-end">
              <Text variant="caption" tone="secondary">
                扣后净重
              </Text>
              <Text variant="body-strong" tone="brand" tabular className="mt-0.5 font-bold">
                {netTons} 吨
              </Text>
            </View>
          </View>

          {hasWeightChanged ? (
            <View className="mt-2.5 rounded-lg border border-border/70 px-3 py-2">
              <Text variant="caption" tone="secondary" tabular>
                原始称重：毛重 {ticket.originalGross || '—'} 吨 · 皮重 {ticket.originalTare || '—'} 吨
              </Text>
            </View>
          ) : null}

          {ticket.netAdjustments && ticket.netAdjustments.length > 0 ? (
            <View className="mt-2.5 gap-1 rounded-lg border border-border/70 px-3 py-2">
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
