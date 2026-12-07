import React, { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2 } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, cn, Input, Text } from '@/components/ui';
import {
  FormField,
  PageHeader,
  ScreenScaffold,
  SectionHeader,
} from '@/components/shared';
import { ConfirmDialog, NetworkStatus, OfflineBanner } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { generateIdempotencyKey } from '@/services/api';
import type { SyncState } from '@/types';

const EXPENSE_CATEGORIES = ['原粮运费', '差旅交通', '厂区维修', '办公采购'] as const;
const FACTORIES = ['一厂', '二厂', '总部'] as const;

const expenseSchema = z.object({
  title: z.string().trim().min(2, '请填写报销事由（至少 2 个字）'),
  category: z.enum(EXPENSE_CATEGORIES),
  factory: z.enum(FACTORIES),
  amount: z
    .string()
    .trim()
    .refine((val) => /^\d+(\.\d{1,2})?$/.test(val) && Number(val) > 0, {
      message: '请输入大于 0 的金额，最多保留两位小数',
    }),
  remark: z.string().max(200, '备注不超过 200 字').optional(),
});

type ExpenseFormValues = z.infer<typeof expenseSchema>;

export default function ExpenseFormScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const [syncState, setSyncState] = useState<SyncState>('local-only');
  const [submitting, setSubmitting] = useState(false);
  const [submittedKey, setSubmittedKey] = useState<string | null>(null);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      title: '',
      category: '差旅交通',
      factory: '一厂',
      amount: '',
      remark: '',
    },
  });

  const handleAttemptLeave = useCallback(() => {
    if (isDirty && syncState !== 'synced') {
      setLeaveDialogOpen(true);
      return true;
    }
    router.back();
    return true;
  }, [isDirty, syncState, router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handleAttemptLeave);
    return () => sub.remove();
  }, [handleAttemptLeave]);

  const handleSaveDraft = () => {
    setSyncState('local-only');
    Alert.alert('已暂存到本机', '草稿只保存在当前手机，正式报销请联网后点击“提交审批”。');
  };

  const onSubmit = async (values: ExpenseFormValues) => {
    if (submitting) return;
    setSubmitting(true);
    setSyncState('syncing');
    const idempotencyKey = generateIdempotencyKey();

    setTimeout(() => {
      setSubmitting(false);
      setSyncState('synced');
      setSubmittedKey(idempotencyKey);
      reset(values);
    }, 600);
  };

  if (syncState === 'synced' && submittedKey) {
    return (
      <ScreenScaffold maxWidth="form">
        <PageHeader title="费用报销" onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center py-8">
          <View className="h-14 w-14 items-center justify-center rounded-full bg-success-subtle">
            <CheckCircle2 size={30} color={colors.successForeground} />
          </View>
          <Text variant="title-sm" className="mt-4">
            报销单已提交审批
          </Text>
          <Text variant="body-sm" tone="secondary" className="mt-1.5 text-center">
            服务端已确认接收，财务审批后将发送站内通知。
          </Text>
          <Text variant="caption" tone="tertiary" tabular className="mt-2">
            幂等单号：{submittedKey.slice(0, 18)}...
          </Text>

          <View className="mt-6 w-full max-w-[320px] gap-3">
            <Button
              label="再记一笔"
              onPress={() => {
                setSubmittedKey(null);
                setSyncState('local-only');
                reset({
                  title: '',
                  category: '差旅交通',
                  factory: '一厂',
                  amount: '',
                  remark: '',
                });
              }}
            />
            <Button label="返回工作台" variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      </ScreenScaffold>
    );
  }

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      banner={isOffline ? <OfflineBanner /> : null}
      footer={
        <View className="flex-row gap-3">
          <Button
            label="暂存草稿"
            variant="secondary"
            className="flex-1"
            disabled={submitting}
            onPress={handleSaveDraft}
          />
          <Button
            label="提交审批"
            className="flex-1"
            loading={submitting}
            onPress={() => {
              void handleSubmit(onSubmit)();
            }}
          />
        </View>
      }
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <PageHeader
          title="发起费用报销"
          subtitle="草稿保存在本机，点击“提交审批”后由财务审核"
          onBack={handleAttemptLeave}
          rightSlot={<NetworkStatus isOffline={isOffline} syncState={syncState} />}
        />

        <SectionHeader title="基本信息" />
        <View className="mb-6 gap-4">
          <Controller
            control={control}
            name="title"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="报销事由" required error={errors.title?.message}>
                <Input
                  placeholder="例如：去汾阳联系高粱车队过路费"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  error={errors.title?.message ? ' ' : undefined}
                />
              </FormField>
            )}
          />

          <Controller
            control={control}
            name="category"
            render={({ field: { onChange, value } }) => (
              <FormField label="费用类型" required>
                <View className="flex-row flex-wrap gap-2">
                  {EXPENSE_CATEGORIES.map((cat) => {
                    const selected = value === cat;
                    return (
                      <Pressable
                        key={cat}
                        onPress={() => onChange(cat)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        className={cn(
                          'min-h-[40px] items-center justify-center rounded-xl border px-3.5 py-2',
                          selected
                            ? 'border-brand-text/40 bg-brand-subtle'
                            : 'border-border bg-surface',
                        )}
                      >
                        <Text
                          variant="body-sm"
                          tone={selected ? 'brand' : 'default'}
                          className={selected ? 'font-semibold' : 'font-normal'}
                        >
                          {cat}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </FormField>
            )}
          />

          <Controller
            control={control}
            name="factory"
            render={({ field: { onChange, value } }) => (
              <FormField label="发生厂区" required>
                <View className="flex-row gap-2">
                  {FACTORIES.map((fac) => {
                    const selected = value === fac;
                    return (
                      <Pressable
                        key={fac}
                        onPress={() => onChange(fac)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        className={cn(
                          'min-h-[44px] flex-1 items-center justify-center rounded-xl border px-3 py-2',
                          selected
                            ? 'border-brand-text/40 bg-brand-subtle'
                            : 'border-border bg-surface',
                        )}
                      >
                        <Text
                          variant="body-sm"
                          tone={selected ? 'brand' : 'default'}
                          className={selected ? 'font-semibold' : 'font-normal'}
                        >
                          {fac}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </FormField>
            )}
          />
        </View>

        <SectionHeader title="金额与备注" />
        <View className="gap-4">
          <Controller
            control={control}
            name="amount"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField
                label="报销金额（元）"
                required
                description="请按发票或电子凭证实际金额填写"
                error={errors.amount?.message}
              >
                <Input
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  className="tabular-nums"
                  error={errors.amount?.message ? ' ' : undefined}
                />
              </FormField>
            )}
          />

          <Controller
            control={control}
            name="remark"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="补充说明" description="选填，可注明车牌号或发票张数" error={errors.remark?.message}>
                <Input
                  placeholder="例如：附电子发票 2 张，车牌 晋J·62819"
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  className="min-h-[84px]"
                />
              </FormField>
            )}
          />
        </View>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={leaveDialogOpen}
        title="离开当前页面？"
        description="表单里还有未保存的填写内容，直接离开会丢失这些内容。"
        cancelLabel="继续填写"
        confirmLabel="放弃并离开"
        destructive
        onCancel={() => setLeaveDialogOpen(false)}
        onConfirm={() => {
          setLeaveDialogOpen(false);
          router.back();
        }}
      />
    </ScreenScaffold>
  );
}
