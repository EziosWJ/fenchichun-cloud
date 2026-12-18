import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AlertTriangle, CalendarDays, ChevronRight, History, Tag, Users } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  DateField,
  FormInputRow,
  FormRow,
  SearchableSelect,
  SectionCard,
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

  const partyOptions = useMemo(
    () =>
      data.parties.map((p) => ({
        value: p.code,
        label: p.name,
        subtitle: p.code,
      })),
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
  const schedulePartyName = scheduleParty ? (partyNames.get(scheduleParty) ?? scheduleParty) : '统一价';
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
    <View className="gap-3">
      {unpricedCount > 0 ? (
        <View className="flex-row items-center justify-between gap-2 rounded-2xl bg-warning-subtle px-4 py-3">
          <View className="flex-1 flex-row items-center gap-2">
            <AlertTriangle size={16} color={c.warningForeground} />
            <Text variant="body-sm" tone="warning" tabular className="flex-1 font-medium">
              待定价 {unpricedCount} 车 · {tons(data.total.unpriced)}
            </Text>
          </View>
          <Button
            size="sm"
            variant="tonal"
            className="rounded-full"
            label="查看"
            onPress={onViewUnpriced}
          />
        </View>
      ) : null}

      <SectionCard
        title="统一价"
        icon={Tag}
        action={
          <Button
            size="sm"
            variant="tonal"
            className="rounded-full"
            label="调价"
            disabled={disabled}
            onPress={() => openEditor('')}
          />
        }
      >
        <View className="gap-1.5">
          <Text variant="title" tabular className="font-bold">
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
      </SectionCard>

      <SectionCard
        title="每日价格"
        icon={CalendarDays}
        contentPadding="none"
        action={
          <Pressable
            accessibilityRole="button"
            onPress={() => setScheduleExpanded((prev) => !prev)}
            className="py-1 active:opacity-60"
          >
            <Text variant="body-sm" tone="brand" className="font-medium">
              {scheduleExpanded ? '近7天' : '近14天'}
            </Text>
          </Pressable>
        }
      >
        <SearchableSelect
          title="查看对象"
          placeholder="统一价"
          searchPlaceholder="搜索客户名称或编码"
          clearable
          disabled={disabled}
          value={scheduleParty || undefined}
          options={partyOptions}
          onChange={(v) => setScheduleParty(v ?? '')}
          renderTrigger={({ open }) => (
            <FormRow
              label="查看对象"
              value={schedulePartyName}
              disabled={disabled}
              onPress={open}
            />
          )}
        />
        <Separator />
        {schedule.map((entry, index) => (
          <React.Fragment key={`${scheduleParty || 'uniform'}-${entry.day}`}>
            {index > 0 ? <Separator /> : null}
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => openEditor(scheduleParty, entry.day)}
              className="flex-row items-center justify-between gap-2 px-4 py-3 active:bg-surface-secondary"
            >
              <View className="flex-1 flex-row flex-wrap items-center gap-1.5">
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
                <Text variant="body-strong" tabular className="font-semibold">
                  {entry.cents > 0 ? `${money(entry.cents)}/吨` : '—'}
                </Text>
                <ChevronRight size={16} color={c.foregroundTertiary} />
              </View>
            </Pressable>
          </React.Fragment>
        ))}
      </SectionCard>

      <SectionCard
        title="客户单价"
        icon={Users}
        meta={effective.partyPrices.length > 0 ? `${effective.partyPrices.length} 家` : undefined}
        contentPadding="none"
      >
        {effective.partyPrices.length === 0 ? (
          <View className="px-4 py-2">
            <EmptyState title="暂无客户" />
          </View>
        ) : (
          effective.partyPrices.map((item, index) => (
            <React.Fragment key={item.party}>
              {index > 0 ? <Separator /> : null}
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => openEditor(item.party)}
                className="gap-1 px-4 py-3.5 active:bg-surface-secondary"
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
                    <Text variant="body-strong" numberOfLines={1} className="font-semibold">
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
                    <Text variant="body-strong" tabular className="font-semibold">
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
      </SectionCard>

      <SectionCard
        title="调价记录"
        icon={History}
        contentPadding="none"
        action={
          data.prices.length > 15 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setHistoryExpanded((prev) => !prev)}
              className="py-1 active:opacity-60"
            >
              <Text variant="body-sm" tone="brand" className="font-medium">
                {historyExpanded ? '收起' : `展开全部 ${data.prices.length} 条`}
              </Text>
            </Pressable>
          ) : undefined
        }
      >
        {visibleHistory.length === 0 ? (
          <View className="px-4 py-2">
            <EmptyState title="暂无调价记录" />
          </View>
        ) : (
          visibleHistory.map((p, index) => (
            <React.Fragment key={`${p.party}-${p.day}-${p.cents}`}>
              {index > 0 ? <Separator /> : null}
              <View className="flex-row items-center justify-between gap-2 px-4 py-3">
                <View className="flex-1 gap-0.5">
                  <Text variant="body-sm" tabular className="font-medium">
                    {p.day} 起
                  </Text>
                  <Text variant="caption" tone="secondary">
                    {p.party ? (partyNames.get(p.party) ?? p.party) : '统一价'}
                  </Text>
                </View>
                <Text variant="body-strong" tabular className="font-semibold">
                  {money(p.cents)}/吨
                </Text>
              </View>
            </React.Fragment>
          ))
        )}
      </SectionCard>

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
            size="sm"
            className="w-full rounded-full"
            loading={submitting}
            disabled={disabled || submitting || !parsedCents || !day}
            onPress={() => setConfirmOpen(true)}
          />
        }
      >
        <View className="pb-2">
          <SectionCard contentPadding="none" className="bg-surface-secondary/50 shadow-none">
            <SearchableSelect
              title="定价范围"
              placeholder="统一价"
              searchPlaceholder="搜索客户名称或编码"
              clearable
              disabled={disabled || submitting}
              value={party || undefined}
              options={partyOptions}
              onChange={(v) => setParty(v ?? '')}
              renderTrigger={({ open }) => (
                <FormRow
                  label="定价范围"
                  value={targetName}
                  disabled={disabled || submitting}
                  onPress={open}
                />
              )}
            />
            <Separator />
            <DateField
              title="生效业务日"
              value={day}
              disabled={disabled || submitting}
              onChange={setDay}
              renderTrigger={({ open, displayValue }) => (
                <FormRow
                  label="生效业务日"
                  required
                  value={displayValue}
                  tabular
                  disabled={disabled || submitting}
                  onPress={open}
                />
              )}
            />
            <Separator />
            <FormInputRow
              label="单价（元/吨）"
              required
              placeholder={editorPlaceholder}
              keyboardType="decimal-pad"
              editable={!disabled && !submitting}
              value={priceText}
              onChangeText={setPriceText}
            />
          </SectionCard>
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
