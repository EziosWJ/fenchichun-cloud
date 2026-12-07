import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useBreakpoint } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SearchBar,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { WeighingRecordItem, type WeighingRecord } from '@/components/business';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type FilterType = 'all' | 'in' | 'out' | 'exception';
type DemoViewState = 'ready' | 'loading' | 'empty' | 'error';

const SAMPLE_RECORDS: WeighingRecord[] = [
  {
    ticketNo: 'WB202612050018',
    plateNo: '晋J·62819',
    direction: 'in',
    materialName: '红高粱',
    counterpartyName: '晋中丰源粮行',
    factoryName: '一厂地磅',
    grossTons: '48.20',
    tareTons: '16.50',
    deductTons: '0.25',
    netTons: '31.45',
    weighedAt: '今天 14:32',
    status: 'valid',
  },
  {
    ticketNo: 'WB202612050017',
    plateNo: '晋J·88321',
    direction: 'in',
    materialName: '优质小麦',
    counterpartyName: '汾阳恒昌农副',
    factoryName: '一厂地磅',
    grossTons: '46.80',
    tareTons: '15.90',
    deductTons: '0.10',
    netTons: '30.80',
    weighedAt: '今天 13:18',
    status: 'valid',
  },
  {
    ticketNo: 'WB202612050016',
    plateNo: '鲁H·31720',
    direction: 'in',
    materialName: '稻壳',
    counterpartyName: '济宁鑫穗米业',
    factoryName: '二厂地磅',
    grossTons: '24.60',
    tareTons: '13.20',
    deductTons: '0.00',
    netTons: '11.40',
    weighedAt: '今天 11:45',
    status: 'valid',
  },
  {
    ticketNo: 'WB202612050015',
    plateNo: '晋J·90452',
    direction: 'out',
    materialName: '鲜酒糟',
    counterpartyName: '文水牧原养殖场',
    factoryName: '一厂地磅',
    grossTons: '29.40',
    tareTons: '14.10',
    deductTons: '0.00',
    netTons: '15.30',
    weighedAt: '今天 10:20',
    status: 'valid',
  },
  {
    ticketNo: 'WB202612050014',
    plateNo: '晋K·51208',
    direction: 'in',
    materialName: '大麦',
    counterpartyName: '晋中丰源粮行',
    factoryName: '二厂地磅',
    grossTons: '44.50',
    tareTons: '15.80',
    deductTons: '0.40',
    netTons: '28.30',
    weighedAt: '今天 09:05',
    status: 'reopened',
  },
  {
    ticketNo: 'WB202612050012',
    plateNo: '晋J·77310',
    direction: 'in',
    materialName: '大麦',
    counterpartyName: '晋中丰源粮行',
    factoryName: '二厂地磅',
    grossTons: '44.90',
    tareTons: '15.80',
    deductTons: '0.00',
    netTons: '29.10',
    weighedAt: '今天 08:40',
    status: 'voided',
  },
];

const FILTERS: { key: FilterType; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'in', label: '入厂' },
  { key: 'out', label: '出厂' },
  { key: 'exception', label: '作废/重开' },
];

const DEMO_STATES: { key: DemoViewState; label: string }[] = [
  { key: 'ready', label: '正常' },
  { key: 'loading', label: '加载中' },
  { key: 'empty', label: '空态' },
  { key: 'error', label: '失败态' },
];

function RecordDetailCard({ record }: { record: WeighingRecord }) {
  return (
    <View className="rounded-xl border border-border bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <View>
          <Text variant="title-sm" tabular>
            {record.plateNo}
          </Text>
          <Text variant="caption" tone="secondary" tabular className="mt-0.5">
            磅单号：{record.ticketNo}
          </Text>
        </View>
        <StatusBadge
          label={record.status === 'valid' ? '有效磅单' : record.status === 'reopened' ? '重开有效' : '已作废'}
          tone={record.status === 'valid' ? 'success' : record.status === 'reopened' ? 'info' : 'danger'}
        />
      </View>

      <Separator className="my-3.5" />

      <View className="gap-2.5">
        <View className="flex-row justify-between">
          <Text variant="body-sm" tone="secondary">
            物料 / 方向
          </Text>
          <Text variant="body-sm" className="font-medium">
            {record.materialName} · {record.direction === 'in' ? '入厂' : '出厂'}
          </Text>
        </View>
        <View className="flex-row justify-between">
          <Text variant="body-sm" tone="secondary">
            往来主体
          </Text>
          <Text variant="body-sm" className="font-medium">
            {record.counterpartyName}
          </Text>
        </View>
        <View className="flex-row justify-between">
          <Text variant="body-sm" tone="secondary">
            过磅厂区 / 时间
          </Text>
          <Text variant="body-sm" tabular>
            {record.factoryName} · {record.weighedAt}
          </Text>
        </View>
      </View>

      <Separator className="my-3.5" />

      <View className="flex-row justify-between rounded-lg bg-surface-secondary px-3 py-2.5">
        <View>
          <Text variant="caption" tone="secondary">
            毛重
          </Text>
          <Text variant="body-strong" tabular className="mt-0.5">
            {record.grossTons} 吨
          </Text>
        </View>
        <View>
          <Text variant="caption" tone="secondary">
            皮重
          </Text>
          <Text variant="body-strong" tabular className="mt-0.5">
            {record.tareTons} 吨
          </Text>
        </View>
        <View>
          <Text variant="caption" tone="secondary">
            扣重
          </Text>
          <Text variant="body-strong" tabular className="mt-0.5">
            {record.deductTons} 吨
          </Text>
        </View>
        <View className="items-end">
          <Text variant="caption" tone="secondary">
            扣后净重
          </Text>
          <Text variant="body-strong" tone="brand" tabular className="mt-0.5 font-bold">
            {record.netTons} 吨
          </Text>
        </View>
      </View>
    </View>
  );
}

export default function WeighbridgeRecordsScreen() {
  const router = useRouter();
  const { isExpanded } = useBreakpoint();
  const { isOffline } = useNetworkStatus();

  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [viewState, setViewState] = useState<DemoViewState>('ready');
  const [selectedTicketNo, setSelectedTicketNo] = useState<string>(SAMPLE_RECORDS[0]!.ticketNo);
  const [refreshing, setRefreshing] = useState(false);

  const filteredRecords = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return SAMPLE_RECORDS.filter((item) => {
      if (filter === 'in' && item.direction !== 'in') return false;
      if (filter === 'out' && item.direction !== 'out') return false;
      if (filter === 'exception' && item.status === 'valid') return false;

      if (!q) return true;
      return (
        item.plateNo.toLowerCase().includes(q) ||
        item.ticketNo.toLowerCase().includes(q) ||
        item.materialName.toLowerCase().includes(q) ||
        item.counterpartyName.toLowerCase().includes(q)
      );
    });
  }, [keyword, filter]);

  const activeRecord = useMemo(
    () => filteredRecords.find((item) => item.ticketNo === selectedTicketNo) ?? filteredRecords[0] ?? null,
    [filteredRecords, selectedTicketNo],
  );

  const handleRefresh = () => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 450);
  };

  const renderListBody = () => {
    if (viewState === 'loading') {
      return <LoadingState message="正在查询地磅记录..." />;
    }
    if (viewState === 'error') {
      return (
        <ErrorState
          title="磅单查询失败"
          message="连接厂云同步服务超时（504），请确认网络后重试。"
          onRetry={() => setViewState('ready')}
        />
      );
    }
    if (viewState === 'empty' || filteredRecords.length === 0) {
      return (
        <EmptyState
          title={keyword || filter !== 'all' ? '没有匹配的过磅单' : '今天还没有过磅记录'}
          description={
            keyword || filter !== 'all'
              ? '换个车牌号、单号或清空筛选条件试试。'
              : '车辆完成二次过磅后会自动同步到这里。'
          }
          actionLabel={keyword || filter !== 'all' ? '清空筛选' : '重新加载'}
          onAction={() => {
            setKeyword('');
            setFilter('all');
            setViewState('ready');
          }}
        />
      );
    }

    return (
      <View className="flex-1 overflow-hidden rounded-xl border border-border bg-surface">
        <FlatList
          data={filteredRecords}
          keyExtractor={(item) => item.ticketNo}
          ItemSeparatorComponent={Separator}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          renderItem={({ item }) => {
            const isSelected = activeRecord?.ticketNo === item.ticketNo;
            return (
              <View>
                <WeighingRecordItem
                  record={item}
                  selected={isSelected}
                  onPress={(rec) => setSelectedTicketNo(rec.ticketNo)}
                />
                {!isExpanded && isSelected ? (
                  <View className="border-t border-border bg-surface-secondary px-4 py-3">
                    <View className="flex-row justify-between">
                      <Text variant="caption" tone="secondary" tabular>
                        毛重 {item.grossTons}t · 皮重 {item.tareTons}t · 扣重 {item.deductTons}t
                      </Text>
                      <Text variant="caption" tone="brand" tabular className="font-semibold">
                        扣后净重 {item.netTons} 吨
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            );
          }}
        />
      </View>
    );
  };

  return (
    <ScreenScaffold maxWidth="workspace" banner={isOffline ? <OfflineBanner /> : null}>
      <PageHeader
        title="过磅单查询"
        subtitle="支持按车牌、单号、物料或往来主体检索"
        onBack={() => router.back()}
      />

      <SearchBar
        value={keyword}
        onChangeText={setKeyword}
        placeholder="搜车牌、单号、高粱、供货商..."
      />

      <View className="my-3 flex-row flex-wrap items-center justify-between gap-2">
        <View className="flex-row flex-wrap gap-2">
          {FILTERS.map((item) => {
            const selected = filter === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setFilter(item.key)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className={cn(
                  'min-h-[36px] items-center justify-center rounded-full border px-3.5 py-1.5',
                  selected ? 'border-brand-text/40 bg-brand-subtle' : 'border-border bg-surface',
                )}
              >
                <Text
                  variant="caption"
                  maxFontSizeMultiplier={1.3}
                  tone={selected ? 'brand' : 'secondary'}
                  className={selected ? 'font-semibold' : 'font-normal'}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="flex-row items-center gap-1 rounded-lg border border-border bg-surface-secondary p-0.5">
          {DEMO_STATES.map((st) => {
            const selected = viewState === st.key;
            return (
              <Pressable
                key={st.key}
                onPress={() => setViewState(st.key)}
                accessibilityRole="button"
                className={cn(
                  'rounded-md px-2 py-1',
                  selected ? 'bg-surface' : 'bg-transparent',
                )}
              >
                <Text
                  variant="caption"
                  maxFontSizeMultiplier={1.3}
                  tone={selected ? 'default' : 'tertiary'}
                  className={selected ? 'font-medium' : 'font-normal'}
                >
                  {st.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {isExpanded ? (
        <View className="flex-1 flex-row gap-5">
          <View className="flex-1">{renderListBody()}</View>
          <View className="w-[380px]">
            <SectionHeader title="磅单明细" />
            {activeRecord && viewState === 'ready' ? (
              <RecordDetailCard record={activeRecord} />
            ) : (
              <View className="rounded-xl border border-border bg-surface p-6">
                <Text variant="body-sm" tone="secondary" className="text-center">
                  在左侧选择一条磅单查看毛重、皮重与扣重明细
                </Text>
              </View>
            )}
          </View>
        </View>
      ) : (
        <View className="flex-1">{renderListBody()}</View>
      )}
    </ScreenScaffold>
  );
}
