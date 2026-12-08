import React from 'react';
import { View } from 'react-native';
import { StatusBadge } from '@/components/shared';
import { Separator, Text } from '@/components/ui';

export interface ApprovalRiskCardProps {
  requestNo: string;
  companyName: string;
  expenseTypeName: string;
  partyName: string;
  payeeBank?: string;
  payeeAccount?: string;
  applicantName: string;
  deptName?: string;
  purpose: string;
  requestAmount: string;
  isOverBudget: boolean;
  overBudgetReason?: string;
  contract?: {
    contractNo: string;
    title: string;
    totalAmount: string;
    paidAmount: string;
    paidRatio: number;
    invoicedAmount: string;
    unbilledAmount: string;
  };
  partyGlobal: {
    paidAmount: string;
    invoicedAmount: string;
    unbilledAmount: string;
  };
}

function fmtMoney(v: string | undefined) {
  const num = Number(v ?? 0);
  return Number.isFinite(num)
    ? num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
}

export function ApprovalRiskCard(props: ApprovalRiskCardProps) {
  const hasContractUnbilled = Number(props.contract?.unbilledAmount ?? 0) > 0;
  const hasPartyUnbilled = Number(props.partyGlobal.unbilledAmount) > 0;
  const paidPercent = props.contract ? Math.min(100, Math.round(props.contract.paidRatio * 100)) : 0;

  return (
    <View className="rounded-2xl border border-border bg-surface p-4 gap-3">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text variant="caption" tone="secondary">
            {props.requestNo} · {props.expenseTypeName}
          </Text>
          <Text variant="title-sm" className="mt-0.5">
            {props.partyName}
          </Text>
        </View>
        <View className="items-end">
          <Text variant="title" tone="danger">
            ¥ {fmtMoney(props.requestAmount)}
          </Text>
          {props.isOverBudget ? <StatusBadge label="超额预警" tone="danger" className="mt-1" /> : null}
        </View>
      </View>

      {props.isOverBudget && props.overBudgetReason ? (
        <View className="rounded-xl border border-danger-border bg-danger-subtle px-3 py-2">
          <Text variant="caption" className="text-danger-foreground">
            超额说明：{props.overBudgetReason}
          </Text>
        </View>
      ) : null}

      <View className="gap-1">
        <Text variant="body-sm" tone="secondary">
          主体：{props.companyName} · 申请：{props.applicantName}（{props.deptName || '未分配部门'}）
        </Text>
        <Text variant="body-sm" tone="secondary">
          收款账户：{props.payeeBank ? `${props.payeeBank} / ${props.payeeAccount}` : '未指定账号'}
        </Text>
        <Text variant="body-sm">事由：{props.purpose}</Text>
      </View>

      {props.contract ? (
        <>
          <Separator />
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between">
              <Text variant="caption" tone="secondary">
                关联合同：{props.contract.contractNo}（{props.contract.title}）
              </Text>
              <Text variant="caption" tone="secondary">
                已付 {paidPercent}%
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text variant="caption" tone="secondary">
                合同总额 ¥{fmtMoney(props.contract.totalAmount)}
              </Text>
              <Text variant="caption" tone="secondary">
                已付 ¥{fmtMoney(props.contract.paidAmount)}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text variant="caption" tone="secondary">
                已回票 ¥{fmtMoney(props.contract.invoicedAmount)}
              </Text>
              <Text
                variant="caption"
                tone={hasContractUnbilled ? 'danger' : 'secondary'}
              >
                合同欠票 ¥{fmtMoney(props.contract.unbilledAmount)}
              </Text>
            </View>
          </View>
        </>
      ) : null}

      <Separator />
      <View className="flex-row items-center justify-between">
        <Text variant="caption" tone="secondary">
          往来方累计实付 ¥{fmtMoney(props.partyGlobal.paidAmount)} / 回票 ¥{fmtMoney(props.partyGlobal.invoicedAmount)}
        </Text>
        <StatusBadge
          label={`全局欠票 ¥${fmtMoney(props.partyGlobal.unbilledAmount)}`}
          tone={hasPartyUnbilled ? 'warning' : 'success'}
        />
      </View>
    </View>
  );
}
