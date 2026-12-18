import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2, QrCode, Receipt, ScanLine } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator } from '@/components/ui';
import {
  DateField,
  FloatingActionDock,
  FormChoiceRow,
  FormInputRow,
  FormRow,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SectionCard,
  type FormChoiceOption,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ConfirmDialog, OfflineBanner, toast } from '@/components/feedback';
import { createFinanceInvoice, fetchCompanies, fetchParties } from '@/features/finance/api';
import { InvoiceCamera } from '@/features/finance/InvoiceCamera';
import {
  applyInvoiceQr,
  createInvoiceDraft,
  needsInvoiceReplacement,
  type InvoiceDraft,
} from '@/features/finance/invoiceEntry';
import { parseVatInvoiceQr } from '@/features/finance/invoiceQrParser';
import type { InvoiceType, ParsedInvoiceQr } from '@/features/finance/types';
import { useFormErrorScroll } from '@/hooks/useFormErrorScroll';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

type InvoiceFieldKey = 'invoiceNo' | 'invoiceDate' | 'totalAmount' | 'sellerName';

const INVOICE_TYPE_OPTIONS: readonly FormChoiceOption<InvoiceType>[] = [
  { value: 'VAT_SPECIAL', label: '专票' },
  { value: 'VAT_NORMAL', label: '普票' },
  { value: 'VAT_DIGITAL_SPECIAL', label: '数电专票' },
  { value: 'VAT_DIGITAL_NORMAL', label: '数电普票' },
];

export default function FinanceInvoiceScanScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const { registerSection, registerField, scrollToFirstError } = useFormErrorScroll(scrollRef);

  const [qrRaw, setQrRaw] = useState('');
  const [initialDraft, setInitialDraft] = useState(createInvoiceDraft);
  const [draft, setDraft] = useState(initialDraft);
  const {
    invoiceType,
    invoiceCode,
    invoiceNo,
    invoiceDate,
    amountExclTax,
    totalAmount,
    sellerPartyId,
    sellerName,
  } = draft;
  const [cameraOpen, setCameraOpen] = useState(false);
  const [replacement, setReplacement] = useState<{ raw: string; parsed: ParsedInvoiceQr }>();
  const [touched, setTouched] = useState<Partial<Record<InvoiceFieldKey, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  useFocusEffect(useCallback(() => () => setCameraOpen(false), []));

  const updateDraft = (fields: Partial<InvoiceDraft>) => {
    setDraft((current) => ({ ...current, ...fields }));
  };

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

  const selectedParty = (partiesQuery.data ?? []).find((p) => p.id === sellerPartyId);

  const dirty =
    Boolean(qrRaw.trim()) ||
    (Object.keys(initialDraft) as (keyof InvoiceDraft)[]).some(
      (field) => draft[field] !== initialDraft[field],
    );

  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty,
    onLeave: () => safeBack(router),
  });

  const fieldErrors = useMemo<Partial<Record<InvoiceFieldKey, string>>>(() => {
    const next: Partial<Record<InvoiceFieldKey, string>> = {};
    if (!invoiceNo.trim()) next.invoiceNo = '请输入发票号码';
    if (!invoiceDate.trim()) next.invoiceDate = '请选择开票日期';
    if (!totalAmount.trim()) next.totalAmount = '请输入价税合计';
    if (!sellerName.trim()) next.sellerName = '请输入销方名称';
    return next;
  }, [invoiceNo, invoiceDate, totalAmount, sellerName]);

  const visibleError = (key: InvoiceFieldKey) =>
    submitted || touched[key] ? fieldErrors[key] : undefined;

  const saveMutation = useMutation({
    mutationFn: () => {
      const companyId =
        companiesQuery.data?.find((c) => c.isDefault)?.id ?? companiesQuery.data?.[0]?.id ?? 1;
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
      const emptyDraft = createInvoiceDraft();
      setInitialDraft(emptyDraft);
      setDraft(emptyDraft);
      setTouched({});
      setSubmitted(false);
    },
    onError: (err: Error) => toast.error('录入失败', err.message),
  });

  const applyResult = (raw: string, parsed: ParsedInvoiceQr) => {
    setQrRaw(raw);
    setDraft((current) => applyInvoiceQr(current, parsed));
    toast.success('发票信息已预填', '请核对票面，补全销方和价税合计后保存');
  };

  const readQr = (raw: string): boolean => {
    const parsed = parseVatInvoiceQr(raw);
    if (!parsed) return false;
    if (needsInvoiceReplacement(draft, initialDraft, parsed)) {
      setReplacement({ raw, parsed });
    } else {
      applyResult(raw, parsed);
    }
    return true;
  };

  const openCamera = () => {
    Keyboard.dismiss();
    setCameraOpen(true);
  };

  const handleSave = () => {
    setSubmitted(true);
    const errorKeys = Object.keys(fieldErrors) as InvoiceFieldKey[];
    if (errorKeys.length > 0) {
      scrollToFirstError(errorKeys);
      toast.warning('请补全信息', '请填写发票号码、销方名称与价税合计');
      return;
    }
    saveMutation.mutate();
  };

  return (
    <ScreenScaffold
      branded
      scroll
      scrollRef={scrollRef}
      maxWidth="form"
      footerStyle="dock"
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="扫码录票"
          onBack={requestLeave}
        />
      }
      footer={
        <FloatingActionDock
          secondary={
            Platform.OS === 'android'
              ? {
                  label: '摄像头扫码',
                  disabled: saveMutation.isPending,
                  onPress: openCamera,
                }
              : undefined
          }
          primary={{
            label: '保存发票台账',
            icon: 'check',
            loading: saveMutation.isPending,
            disabled: isOffline || saveMutation.isPending,
            onPress: handleSave,
          }}
        />
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <View className="gap-3 pt-3">
        <SectionCard
          title="二维码识别"
          icon={QrCode}
          contentPadding="none"
          action={
            Platform.OS === 'android' ? (
              <Button
                size="sm"
                variant="tonal"
                className="min-h-[34px] rounded-full px-3 py-1"
                leftIcon={<ScanLine size={14} color={colors.brandText} />}
                textClassName="text-brand-text text-caption"
                disabled={saveMutation.isPending}
                onPress={openCamera}
              >
                扫码
              </Button>
            ) : undefined
          }
        >
          <FormInputRow
            label="二维码内容"
            value={qrRaw}
            onChangeText={setQrRaw}
            placeholder="扫码枪扫入或粘贴，如 01,04,014002300111,..."
          />
          <Separator />
          <View className="px-4 py-3">
            <Button
              size="sm"
              variant="tonal"
              className="rounded-full"
              textClassName="text-brand-text"
              disabled={saveMutation.isPending}
              onPress={() => {
                if (!readQr(qrRaw)) {
                  toast.warning('未能识别二维码', '未匹配标准增值税发票格式，请手动填写下方字段');
                }
              }}
            >
              解析二维码
            </Button>
          </View>
        </SectionCard>

        <SectionCard
          title="票面信息"
          icon={Receipt}
          contentPadding="none"
          onLayout={registerSection('invoice')}
        >
          <FormChoiceRow
            label="发票类型"
            required
            options={INVOICE_TYPE_OPTIONS}
            value={invoiceType}
            onChange={(value) => updateDraft({ invoiceType: value })}
          />
          <Separator />
          <FormInputRow
            label="发票代码"
            value={invoiceCode}
            onChangeText={(value) => updateDraft({ invoiceCode: value })}
            placeholder="10-12位（数电票留空）"
          />
          <Separator />
          <FormInputRow
            label="发票号码"
            required
            value={invoiceNo}
            onChangeText={(value) => updateDraft({ invoiceNo: value })}
            onBlur={() => setTouched((prev) => ({ ...prev, invoiceNo: true }))}
            placeholder="8位或20位发票号码"
            error={visibleError('invoiceNo')}
            onLayout={registerField('invoiceNo', 'invoice')}
          />
          <Separator />
          <DateField
            title="选择开票日期"
            value={invoiceDate}
            onChange={(value) => {
              updateDraft({ invoiceDate: value });
              setTouched((prev) => ({ ...prev, invoiceDate: true }));
            }}
            placeholder="请选择开票日期"
            renderTrigger={({ open, displayValue }) => (
              <FormRow
                label="开票日期"
                required
                value={displayValue}
                placeholder="请选择"
                tabular
                error={visibleError('invoiceDate')}
                onLayout={registerField('invoiceDate', 'invoice')}
                onPress={open}
              />
            )}
          />
          <Separator />
          <FormInputRow
            label="不含税金额（元）"
            value={amountExclTax}
            onChangeText={(value) => updateDraft({ amountExclTax: value })}
            keyboardType="decimal-pad"
            placeholder="选填"
          />
          <Separator />
          <FormInputRow
            label="价税合计（元）"
            required
            value={totalAmount}
            onChangeText={(value) => updateDraft({ totalAmount: value })}
            onBlur={() => setTouched((prev) => ({ ...prev, totalAmount: true }))}
            keyboardType="decimal-pad"
            placeholder="0.00"
            error={visibleError('totalAmount')}
            onLayout={registerField('totalAmount', 'invoice')}
          />
        </SectionCard>

        <SectionCard
          title="销方信息"
          icon={Building2}
          contentPadding="none"
          onLayout={registerSection('seller')}
        >
          <SearchableSelect
            title="选择往来销方"
            placeholder="搜索并选择往来销方（可选）"
            searchPlaceholder="输入单位名称或编码"
            options={partyOptions}
            value={sellerPartyId}
            loading={partiesQuery.isLoading}
            clearable
            onChange={(val, opt) => {
              updateDraft(
                opt ? { sellerPartyId: val, sellerName: opt.label } : { sellerPartyId: val },
              );
              if (opt) setTouched((prev) => ({ ...prev, sellerName: true }));
            }}
            renderTrigger={({ open }) => (
              <FormRow
                label="往来销方"
                value={selectedParty?.name}
                placeholder="搜索选择（可选）"
                onPress={open}
              />
            )}
          />
          <Separator />
          <FormInputRow
            label="销方名称"
            required
            value={sellerName}
            onChangeText={(value) => updateDraft({ sellerName: value })}
            onBlur={() => setTouched((prev) => ({ ...prev, sellerName: true }))}
            placeholder="输入或选择开票单位全称"
            error={visibleError('sellerName')}
            onLayout={registerField('sellerName', 'seller')}
          />
        </SectionCard>
      </View>

      {cameraOpen ? (
        <InvoiceCamera
          onRead={(raw) => {
            if (!readQr(raw)) return false;
            setCameraOpen(false);
            return true;
          }}
          onClose={() => setCameraOpen(false)}
        />
      ) : null}

      <ConfirmDialog
        visible={replacement !== undefined}
        title="替换当前未保存的发票？"
        description="确认后将使用新发票的二维码信息，并清空当前填写的价税合计和销方。"
        confirmLabel="替换发票"
        onCancel={() => setReplacement(undefined)}
        onConfirm={() => {
          if (replacement) applyResult(replacement.raw, replacement.parsed);
          setReplacement(undefined);
        }}
      />

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
