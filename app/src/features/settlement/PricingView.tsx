import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AlertTriangle, ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DateField,
  SearchableSelect,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { ConfirmDialog, EmptyState } from '@/components/feedback';
import { beijingBusinessToday } from '@/features/weighbridge/time';
import {
  buildDailyPriceSchedule,
  cents,
  money,
  resolveEffectivePrices,
  tons,
} from './format';
import type { Ledger } from './types';

export interface PricingViewProps {
  data: Ledger;
  disabled: boolean;
  submitting?: boolean;
  onSavePrice: (input: { party: string; day: string; cents: number }) => Promise<boolean>;
  onViewUnpriced: () => void;
}

export function PricingView({
  data,
  disabled,
  submitting = false,
  onSavePrice,
  onViewUnpriced,
}: PricingViewProps) {
  const c = useThemeColors();
  const today = beijingBusinessToday();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [party, setParty] = useState('');
  const [day, setDay] = useState(today);
  const [priceText, setPriceText] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [scheduleParty, setScheduleParty] = useState('');
  const [scheduleExpanded, setScheduleExpanded] = useState(false);

  const unpricedCount = useMemo(
    () => data.tickets.filter((t) => t.state === 'unpriced').length,
    [data.tickets],
  );

  const effective = useMemo(
    () => resolveEffectivePrices(data.prices, data.parties, today),
    [data.prices, data.parties, today],
  );

  const schedule = useMemo(
    () => buildDailyPriceSchedule(data.prices, scheduleParty, today, scheduleExpanded ? 14 : 7),
    [data.prices, scheduleParty, today, scheduleExpanded],
  );

  const partyNames = useMemo(
    () => new Map(data.parties.map((p) => [p.code, p.name])),
    [data.parties],
  );

  const openEditor = (targetParty: string, targetDay = beijingBusinessToday()) => {
    setParty(targetParty);
    setDay(targetDay);
    setPriceText('');
    setSheetOpen(true);
  };

  const parsedCents = cents(priceText);
  const targetName = party ? (partyNames.get(party) ?? party) : '统一价';
  const visibleHistory = historyExpanded ? data.prices : data.prices.slice(0, 15);

  const currentHint = useMemo(() => {
    if (!party) {
      return effective.uniformCurrent
        ? `当前生效 ${money(effective.uniformCurrent.cents)}/吨`
        : undefined;
    }
    const item = effective.partyPrices.find((p) => p.party === party);
    if (!item?.current) return undefined;
    return `当前生效 ${money(item.current.cents)}/吨（${item.inherited ? '统一价' : '专属价'}）`;
  }, [party, effective]);

  const editorPlaceholder = useMemo(() => {
    if (!day) return '请输入单价';
    const dayEntry = buildDailyPriceSchedule(data.prices, party, day, 1)[0];
    return dayEntry && dayEntry.cents > 0 ? `当前 ${(dayEntry.cents / 100).toFixed(2)}` : '请输入单价';
  }, [data.prices, party, day]);

  const handleConfirmSave = async () => {
    const ok = await onSavePrice({ party, day, cents: parsedCents });
    if (ok) {
      setSheetOpen(false);
      setPriceText('');
    }
    setConfirmOpen(false);
  };

  return (
    <View className="gap-4">
      {unpricedCount > 0 ? (
        <View className="flex-row items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
          <View className="flex-1 flex-row items-center gap-2">
            <AlertTriangle size={16} color={c.warningForeground} />
            <Text variant="body-sm" tone="warning" tabular className="flex-1">
              待定价 {unpricedCount} 车 · {tons(data.total.unpriced)}
            </Text>
          </View>
          <Button size="sm" variant="outline" label="查看" onPress={onViewUnpriced} />
        </View>
      ) : null}

      <View>
        <SectionHeader title="统一价" />
        <View className="rounded-2xl border border-border bg-surface p-4">
          <View className="flex-row items-center justify-between gap-3">
            <View className="min-w-0 flex-1 gap-1">
              <Text variant="title-sm" tabular>
                {effective.uniformCurrent
                  ? `${money(effective.uniformCurrent.cents)}/吨`
                  : '未设置'}
              </Text>
              <View className="flex-row flex-wrap items-center gap-2">
                {effective.uniformCurrent ? (
                  <Text variant="caption" tone="secondary" tabular>
                    {effective.uniformCurrent.day} 起生效
                  </Text>
                ) : null}
                {effective.uniformUpcoming ? (
                  <StatusBadge
                    label={`${effective.uniformUpcoming.day} 起 ${money(effective.uniformUpcoming.cents)}/吨`}
                    tone="info"
                  />
                ) : null}
              </View>
            </View>
            <Button
              size="sm"
              variant="secondary"
              label="调价"
              disabled={disabled}
              onPress={() => openEditor('')}
            />
          </View>
        </View>
      </View>

      <View className="gap-2.5">
        <SectionHeader
          title="每日价格"
          className="mb-0"
          action={
            <Pressable
              accessibilityRole="button"
              onPress={() => setScheduleExpanded((prev) => !prev)}
              className="py-1 active:opacity-60"
            >
              <Text variant="body-sm" tone="brand">
                {scheduleExpanded ? '近7天' : '近14天'}
              </Text>
            </Pressable>
          }
        />

        <SearchableSelect
          title="查看对象"
          placeholder="统一价"
          searchPlaceholder="搜索客户名称或编码..."
          clearable
          disabled={disabled}
          value={scheduleParty || undefined}
          options={data.parties.map((p) => ({
            value: p.code,
            label: p.name,
            subtitle: p.code,
          }))}
          onChange={(v) => setScheduleParty(v ?? '')}
        />

        <View className="rounded-2xl border border-border bg-surface px-4">
          {schedule.map((entry, index) => (
            <React.Fragment key={`${scheduleParty || 'uniform'}-${entry.day}`}>
              {index > 0 ? <Separator /> : null}
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => openEditor(scheduleParty, entry.day)}
                className="flex-row items-center justify-between gap-2 py-3 active:bg-surface-secondary"
              >
                <View className="flex-1 flex-row flex-wrap items-center gap-2">
                  <Text variant="body-sm" className="font-medium" tabular>
                    {entry.day === today ? `${entry.day} · 今天` : entry.day}
                  </Text>
                  <StatusBadge
                    label={
                      entry.source === 'adjusted'
                        ? '调价'
                        : entry.source === 'inherited'
                          ? '沿用'
                          : '未定价'
                    }
                    tone={
                      entry.source === 'adjusted'
                        ? 'brand'
                        : entry.source === 'inherited'
                          ? 'neutral'
                          : 'warning'
                    }
                  />
                  {scheduleParty && entry.isExclusive ? (
                    <StatusBadge label="专属" tone="info" />
                  ) : null}
                </View>
                <View className="flex-row items-center gap-1">
                  <Text variant="body-strong" tabular>
                    {entry.cents > 0 ? `${money(entry.cents)}/吨` : '—'}
                  </Text>
                  <ChevronRight size={16} color={c.foregroundTertiary} />
                </View>
              </Pressable>
            </React.Fragment>
          ))}
        </View>
      </View>

      <View>
        <SectionHeader title="客户单价" />
        <View className="rounded-2xl border border-border bg-surface px-4">
          {effective.partyPrices.length === 0 ? (
            <EmptyState title="暂无客户" />
          ) : (
            effective.partyPrices.map((item, index) => (
              <React.Fragment key={item.party}>
                {index > 0 ? <Separator /> : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={() => openEditor(item.party)}
                  className="gap-1 py-3.5 active:bg-surface-secondary"
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <View className="flex-1 flex-row flex-wrap items-center gap-2">
                      <Text variant="body-strong" numberOfLines={1}>
                        {item.name}
                      </Text>
                      {item.current ? (
                        <StatusBadge
                          label={item.inherited ? '统一价' : '专属价'}
                          tone={item.inherited ? 'neutral' : 'brand'}
                        />
                      ) : (
                        <StatusBadge label="未定价" tone="warning" />
                      )}
                    </View>
                    <View className="flex-row items-center gap-1">
                      <Text variant="body-strong" tabular>
                        {item.current ? `${money(item.current.cents)}/吨` : '—'}
                      </Text>
                      <ChevronRight size={16} color={c.foregroundTertiary} />
                    </View>
                  </View>
                  {item.current || item.upcoming ? (
                    <Text variant="caption" tone="secondary" tabular>
                      {item.current ? `${item.current.day} 起` : ''}
                      {item.current && item.upcoming ? ' · ' : ''}
                      {item.upcoming
                        ? `待生效 ${item.upcoming.day} ${money(item.upcoming.cents)}/吨`
                        : ''}
                    </Text>
                  ) : null}
                </Pressable>
              </React.Fragment>
            ))
          )}
        </View>
      </View>

      <View>
        <SectionHeader
          title="调价记录"
          action={
            data.prices.length > 15 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setHistoryExpanded((prev) => !prev)}
                className="py-1"
              >
                <Text variant="body-sm" tone="brand">
                  {historyExpanded ? '收起' : `展开全部 ${data.prices.length} 条`}
                </Text>
              </Pressable>
            ) : undefined
          }
        />
        <View className="rounded-2xl border border-border bg-surface px-4">
          {visibleHistory.length === 0 ? (
            <EmptyState title="暂无调价记录" />
          ) : (
            visibleHistory.map((p, index) => (
              <React.Fragment key={`${p.party}-${p.day}-${p.cents}`}>
                {index > 0 ? <Separator /> : null}
                <View className="flex-row items-center justify-between gap-2 py-3">
                  <View className="flex-1 gap-0.5">
                    <Text variant="body-sm" tabular>
                      {p.day} 起
                    </Text>
                    <Text variant="caption" tone="secondary">
                      {p.party ? (partyNames.get(p.party) ?? p.party) : '统一价'}
                    </Text>
                  </View>
                  <Text variant="body-strong" tabular>
                    {money(p.cents)}/吨
                  </Text>
                </View>
              </React.Fragment>
            ))
          )}
        </View>
      </View>

      <BottomSheetModal
        visible={sheetOpen && !confirmOpen}
        title="设置单价"
        subtitle={currentHint}
        onClose={() => {
          if (!submitting) setSheetOpen(false);
        }}
        footer={
          <Button
            label="保存单价"
            loading={submitting}
            disabled={disabled || submitting || !parsedCents || !day}
            onPress={() => setConfirmOpen(true)}
          />
        }
      >
        <View className="gap-4 pb-2">
          <SearchableSelect
            title="定价范围"
            placeholder="统一价"
            searchPlaceholder="搜索客户名称或编码..."
            clearable
            disabled={disabled || submitting}
            value={party || undefined}
            options={data.parties.map((p) => ({
              value: p.code,
              label: p.name,
              subtitle: p.code,
            }))}
            onChange={(v) => setParty(v ?? '')}
          />

          <View className="gap-1.5">
            <Text variant="body-sm" className="font-medium">
              生效业务日
            </Text>
            <DateField
              title="生效业务日"
              value={day}
              disabled={disabled || submitting}
              onChange={setDay}
            />
          </View>

          <Input
            label="单价（元/吨）"
            placeholder={editorPlaceholder}
            keyboardType="decimal-pad"
            editable={!disabled && !submitting}
            value={priceText}
            onChangeText={setPriceText}
          />
        </View>
      </BottomSheetModal>

      <ConfirmDialog
        visible={confirmOpen}
        title="确认修改单价？"
        description={`${targetName} · ${day} 起 ${money(parsedCents)}/吨，未付款磅单将按此价格计算。`}
        loading={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSave()}
      />
    </View>
  );
}
