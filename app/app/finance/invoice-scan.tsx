import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, SegmentedControl, type SegmentedOption } from '@/components/ui';
import {
  DateField,
  FormField,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  type SelectOption,
} from '@/components/shared';
import { OfflineBanner, toast } from '@/components/feedback';
import { createFinanceInvoice, fetchCompanies, fetchParties } from '@/features/finance/api';
import { parseVatInvoiceQr } from '@/features/finance/invoiceQrParser';
import type { InvoiceType } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

const INVOICE_TYPE_OPTIONS: SegmentedOption<InvoiceType>[] = [
  { value: 'VAT_SPECIAL', label: '专票' },
  { value: 'VAT_NORMAL', label: '普票' },
  { value: 'VAT_DIGITAL_SPECIAL', label: '数电专票' },
  { value: 'VAT_DIGITAL_NORMAL', label: '数电普票' },
];

const INVOICE_TYPE_FULL_LABELS: Record<InvoiceType, string> = {
  VAT_SPECIAL: '增值税专用发票',
  VAT_NORMAL: '增值税普通发票',
  VAT_DIGITAL_SPECIAL: '数电增值税专用发票',
  VAT_DIGITAL_NORMAL: '数电增值税普通发票',
  OTHER: '其他发票',
};

export default function FinanceInvoiceScanScreen() {
  const { isOffline } = useNetworkStatus();
  const [qrRaw, setQrRaw] = useState('');
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('VAT_SPECIAL');
  const [invoiceCode, setInvoiceCode] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [amountExclTax, setAmountExclTax] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [sellerPartyId, setSellerPartyId] = useState<number>();
  const [sellerName, setSellerName] = useState('');

  const companiesQuery = useQuery({ queryKey: ['app-fin-companies'], queryFn: fetchCompanies });
  const partiesQuery = useQuery({ queryKey: ['app-fin-parties'], queryFn: fetchParties });

  const partyOptions = useMemo<SelectOption<number>[]>(
    () =>
      (partiesQuery.data ?? []).map((p) => ({
        value: p.id,
        label: p.name,
        subtitle: p.code ? `编码 ${p.code}` : undefined,
        keywords: [p.code, p.name],
      })),
    [partiesQuery.data],
  );

  const saveMutation = useMutation({
    mutationFn: () => {
      const companyId = companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id ?? 1;
      const excl = Number(amountExclTax || totalAmount || 0);
      const total = Number(totalAmount || 0);
      const tax = Math.max(0, total - excl);
      return createFinanceInvoice({
        companyId,
        invoiceCode: invoiceCode.trim(),
        invoiceNo: invoiceNo.trim(),
        invoiceType,
        sellerPartyId,
        sellerName: sellerName.trim(),
        invoiceDate: invoiceDate.trim(),
        amountExclTax: excl.toFixed(2),
        taxAmount: tax.toFixed(2),
        totalAmount: total.toFixed(2),
      });
    },
    onSuccess: () => {
      toast.success('发票已建档', '可在 PC 端核销工作台进行多对多核销');
      setQrRaw('');
      setInvoiceCode('');
      setInvoiceNo('');
      setAmountExclTax('');
      setTotalAmount('');
    },
    onError: (err: Error) => toast.error('录入失败', err.message),
  });

  const handleParseQr = () => {
    const parsed = parseVatInvoiceQr(qrRaw);
    if (!parsed) {
      toast.warning('未能识别二维码', '未匹配标准增值税发票格式，请手动填写下方字段');
      return;
    }
    setInvoiceType(parsed.invoiceType);
    setInvoiceCode(parsed.invoiceCode);
    setInvoiceNo(parsed.invoiceNo);
    setAmountExclTax(parsed.amountExclTax);
    setInvoiceDate(parsed.invoiceDate);
    if (!totalAmount) {
      setTotalAmount(parsed.amountExclTax);
    }
    toast.success('解析成功', '已自动预填代码、号码、不含税金额与开票日期');
  };

  return (
    <ScreenScaffold scroll banner={isOffline ? <OfflineBanner /> : null}>
      <PageHeader title="扫码录票" subtitle="支持增值税纸票/电票/数电票二维码本地解析预填" />

      <View className="gap-4">
        <FormField label="二维码内容（扫码枪扫入或粘贴）">
          <Input
            value={qrRaw}
            onChangeText={setQrRaw}
            placeholder="01,04,014002300111,12345678,1000.00,20261120,..."
          />
        </FormField>
        <Button variant="outline" onPress={handleParseQr}>
          一键解析发票二维码
        </Button>

        <FormField
          label="发票类型"
          required
          description={`当前已选：${INVOICE_TYPE_FULL_LABELS[invoiceType]}`}
        >
          <SegmentedControl
            variant="brand"
            options={INVOICE_TYPE_OPTIONS}
            value={invoiceType}
            onChange={setInvoiceType}
          />
        </FormField>

        <FormField label="发票代码" description="数电票请留空">
          <Input value={invoiceCode} onChangeText={setInvoiceCode} placeholder="10-12位发票代码（数电票留空）" />
        </FormField>
        <FormField label="发票号码" required>
          <Input value={invoiceNo} onChangeText={setInvoiceNo} placeholder="8位或20位发票号码" />
        </FormField>
        <FormField label="开票日期" required>
          <DateField
            title="选择开票日期"
            value={invoiceDate}
            onChange={setInvoiceDate}
            placeholder="请选择开票日期"
          />
        </FormField>
        <FormField label="不含税金额 (元)">
          <Input value={amountExclTax} onChangeText={setAmountExclTax} keyboardType="decimal-pad" />
        </FormField>
        <FormField label="价税合计 (元)" required>
          <Input value={totalAmount} onChangeText={setTotalAmount} keyboardType="decimal-pad" placeholder="0.00" />
        </FormField>

        <FormField label="选择往来销方" description="支持按名称或编码搜索，未建档可在下方手动输入">
          <SearchableSelect
            title="选择往来销方"
            placeholder="搜索并选择往来销方（可选）"
            searchPlaceholder="输入单位名称或编码..."
            options={partyOptions}
            value={sellerPartyId}
            loading={partiesQuery.isLoading}
            clearable
            onChange={(val, opt) => {
              setSellerPartyId(val);
              if (opt) {
                setSellerName(opt.label);
              }
            }}
          />
        </FormField>

        <FormField label="销方名称" required>
          <Input value={sellerName} onChangeText={setSellerName} placeholder="输入或选择开票单位全称" />
        </FormField>

        <Button
          disabled={isOffline || saveMutation.isPending}
          loading={saveMutation.isPending}
          onPress={() => {
            if (!invoiceNo.trim() || !sellerName.trim() || !totalAmount.trim()) {
              toast.warning('请补全信息', '请填写发票号码、销方名称与价税合计');
              return;
            }
            saveMutation.mutate();
          }}
        >
          保存发票台账
        </Button>
      </View>
    </ScreenScaffold>
  );
}
