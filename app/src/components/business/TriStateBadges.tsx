import React from 'react';
import { View } from 'react-native';
import { StatusBadge } from '@/components/shared';

type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'offline' | 'neutral';

const AUDIT_MAP: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: '草稿', tone: 'neutral' },
  PENDING: { label: '待审批', tone: 'info' },
  APPROVED: { label: '已通过', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'danger' },
  WITHDRAWN: { label: '已撤回', tone: 'warning' },
};

const PAY_MAP: Record<string, { label: string; tone: Tone }> = {
  UNPAID: { label: '未付款', tone: 'neutral' },
  PARTIAL_PAID: { label: '部分付款', tone: 'warning' },
  PAID: { label: '已付清', tone: 'success' },
};

const INVOICE_MAP: Record<string, { label: string; tone: Tone }> = {
  UNINVOICED: { label: '未回票', tone: 'danger' },
  PARTIAL_INVOICED: { label: '部分回票', tone: 'warning' },
  INVOICED: { label: '已回齐', tone: 'success' },
  NOT_REQUIRED: { label: '无需开票', tone: 'neutral' },
};

export interface TriStateBadgesProps {
  auditStatus: string;
  payStatus: string;
  invoiceStatus: string;
}

export function TriStateBadges({ auditStatus, payStatus, invoiceStatus }: TriStateBadgesProps) {
  const a = AUDIT_MAP[auditStatus] ?? { label: auditStatus, tone: 'neutral' as Tone };
  const p = PAY_MAP[payStatus] ?? { label: payStatus, tone: 'neutral' as Tone };
  const i = INVOICE_MAP[invoiceStatus] ?? { label: invoiceStatus, tone: 'neutral' as Tone };

  return (
    <View className="flex-row flex-wrap gap-1.5">
      <StatusBadge label={a.label} tone={a.tone} />
      <StatusBadge label={p.label} tone={p.tone} />
      <StatusBadge label={i.label} tone={i.tone} />
    </View>
  );
}
