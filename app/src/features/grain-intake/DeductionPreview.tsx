import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { cn, Text } from '@/components/ui';
import { fetchDeductionPreview } from '@/features/grain-intake/api';
import type { DeductionEvaluation } from '@/features/grain-intake/types';
import { normalizeApiError } from '@/services/api';

const DECIMAL_PATTERN = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,2})?$/;

function formatRate(rateBp: number | null | undefined) {
  return `${((rateBp ?? 0) / 100).toFixed(2)}%`;
}

function formatAmount(milliTonne: number) {
  return (milliTonne / 1000).toFixed(3);
}

export function DeductionItems({ items }: { items: DeductionEvaluation[] }) {
  return (
    <View className="gap-2">
      {items.map((item, index) => (
        <View
          key={`${item.ruleId}-${index}`}
          className="flex-row items-start justify-between gap-3"
        >
          <View className="flex-1 gap-0.5">
            <Text variant="body-sm" className="font-medium">
              {item.categoryName || item.categoryCode}
            </Text>
            {item.explanation ? (
              <Text variant="caption" tone="secondary">
                {item.explanation}
              </Text>
            ) : null}
          </View>
          <Text variant="body-sm" tone="brand" tabular className="font-semibold">
            {item.mode === 'percent'
              ? `净重扣减 ${formatRate(item.rateBp)}`
              : `扣减 ${formatAmount(item.amountMilliTonne)} 吨`}
          </Text>
        </View>
      ))}
    </View>
  );
}

export interface DeductionPreviewProps {
  materialCode: string;
  moisture: string;
  /** 拒收时不产生扣减，传 false 隐藏预览。 */
  enabled?: boolean;
  /** 嵌入白底抽屉或卡片内时开启，使用柔和次级底色；默认独立微影白卡。 */
  embedded?: boolean;
}

/**
 * 化验录入时的云端水分扣减预览。只展示水分依据的规则；杂质由称重台在
 * 二次称重时录入，容量仅作化验记录。
 */
export function DeductionPreview({
  materialCode,
  moisture,
  enabled = true,
  embedded = false,
}: DeductionPreviewProps) {
  const [previewMoisture, setPreviewMoisture] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setPreviewMoisture(moisture.trim()), 400);
    return () => clearTimeout(timer);
  }, [moisture]);

  const current = moisture.trim();
  const moistureValid = DECIMAL_PATTERN.test(current) && Number(current) <= 100;
  const ready = enabled
    && Boolean(materialCode)
    && moistureValid
    && current === previewMoisture;
  const preview = useQuery({
    queryKey: ['app-deduction-preview', materialCode, previewMoisture],
    queryFn: () => fetchDeductionPreview(materialCode, previewMoisture),
    enabled: ready,
    retry: false,
    staleTime: 30_000,
  });

  if (!enabled) return null;

  const items = preview.data ?? [];
  let content: ReactNode;
  if (!materialCode) {
    content = (
      <Text variant="caption" tone="secondary">
        选择粮种后自动匹配云端扣减规则
      </Text>
    );
  } else if (!current) {
    content = (
      <Text variant="caption" tone="secondary">
        填写水分后自动匹配云端扣减规则
      </Text>
    );
  } else if (!moistureValid) {
    content = (
      <Text variant="caption" tone="secondary">
        请填写 0 至 100 的水分
      </Text>
    );
  } else if (!ready || preview.isFetching) {
    content = (
      <Text variant="caption" tone="secondary">
        正在匹配扣减规则…
      </Text>
    );
  } else if (preview.isError) {
    content = (
      <Text variant="caption" tone="danger">
        扣减规则查询失败：{normalizeApiError(preview.error).message}
      </Text>
    );
  } else if (items.length === 0) {
    content = (
      <Text variant="caption" tone="secondary">
        当前水分未匹配到扣减规则
      </Text>
    );
  } else {
    content = (
      <View className="gap-2">
        <DeductionItems items={items} />
        <Text variant="caption" tone="tertiary">
          比例项按最终净重折算；杂质在称重台回磅时录入。
        </Text>
      </View>
    );
  }

  return (
    <View
      className={cn(
        embedded
          ? 'rounded-xl bg-surface-secondary px-3.5 py-3'
          : 'rounded-2xl bg-surface p-4 shadow-sm dark:border dark:border-border/60 dark:shadow-none',
      )}
      accessibilityLabel="水分扣减预览"
    >
      <View className="mb-1.5 flex-row items-center justify-between gap-2">
        <Text variant="body-sm" className="font-semibold">
          水分扣减
        </Text>
        {ready && !preview.isFetching && !preview.isError ? (
          <Text variant="caption" tone={items.length > 0 ? 'brand' : 'secondary'} tabular>
            {items.length > 0 ? `已匹配 ${items.length} 项` : '未匹配规则'}
          </Text>
        ) : null}
      </View>
      {content}
    </View>
  );
}
