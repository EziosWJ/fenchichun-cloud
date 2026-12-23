import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Bell, CheckCheck, Mail, ReceiptText, ShieldCheck } from 'lucide-react-native';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, SegmentedControl, Text } from '@/components/ui';
import {
  BottomSheetModal,
  FilterBar,
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  type FilterChipOption,
  type OverflowAction,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ActionRow } from '@/components/shared/ActionRow';
import { ErrorState, LoadingState, OfflineBanner, toast } from '@/components/feedback';
import { useThemeColors } from '@/design-system';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { get, post } from '@/services/api';
import { canOpenPath } from '@/features/workspace/modules';
import { fetchPaymentRequestDetail } from '@/features/finance/api';
import { fmtDateTime } from '@/features/finance/format';
import { ledger } from '@/features/settlement/api';

interface Message {
  id: number;
  source: string;
  category: string;
  title: string;
  content: string;
  publishedAt: string;
  isRead: boolean;
  target?: string;
}

interface Inbox {
  records: Message[];
  unreadCount: number;
  total: number;
}

type MessageCategory = '' | 'business' | 'notice' | 'system';

const PAGE_SIZE = 20;

const CATEGORY_TABS: readonly FilterChipOption<MessageCategory>[] = [
  { value: '', label: '全部' },
  { value: 'business', label: '业务' },
  { value: 'notice', label: '公告' },
  { value: 'system', label: '系统' },
];

function formatCategoryLabel(category: string): string | undefined {
  if (category === 'business') return '业务消息';
  if (category === 'notice') return '通知公告';
  if (category === 'system') return '系统消息';
  return undefined;
}

function useInbox(pageSize = 3, page = 1, category = '', unread = false) {
  const { sessionVersion, user } = useAuthStore();
  const customer = user?.appIdentity === 'customer';
  const path = customer ? '/grain-settlement/messages' : '/app/messages';
  const query = useQuery({
    queryKey: ['messages', sessionVersion, user?.customerParty, pageSize, page, category, unread],
    enabled: !!user,
    queryFn: () => get<Inbox>(path, { pageSize, page, category, unread }),
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
    staleTime: 15000,
  });
  return { query, customer, path };
}

export function MessageBell({ color }: { color?: string }) {
  const router = useRouter();
  const c = useThemeColors();
  const { query } = useInbox();
  const n = query.data?.unreadCount;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'消息中心' + (n ? '，未读' + n + '条' : '')}
      className="w-12 h-12 rounded-full items-center justify-center active:opacity-60"
      onPress={() => router.push('/messages')}
    >
      <Bell color={color ?? c.foreground} size={24} />
      {n ? (
        <View className="absolute top-0 right-0 rounded-full bg-danger px-1">
          <Text variant="caption" tone="brand-foreground">
            {n > 99 ? '99+' : n}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function Rows({ list, open }: { list: Message[]; open: (m: Message) => void }) {
  const c = useThemeColors();
  return list.length ? (
    <>
      {list.map((m) => (
        <ActionRow
          key={m.source + m.id}
          icon={m.category === 'business' ? ReceiptText : m.category === 'system' ? ShieldCheck : Mail}
          color={m.category === 'business' ? c.moduleSite : c.moduleFinance}
          title={m.title}
          unread={!m.isRead}
          subtitle={fmtDateTime(m.publishedAt) + ' · ' + m.content}
          onPress={() => open(m)}
        />
      ))}
    </>
  ) : (
    <Text tone="secondary" className="py-4">
      暂无消息
    </Text>
  );
}

export function CustomerActivity() {
  const router = useRouter();
  const { query: q } = useInbox();
  return (
    <View className="rounded-2xl bg-surface p-4">
      <View className="flex-row items-center justify-between">
        <Text variant="body-strong">最近动态</Text>
        <Button label="全部" variant="ghost" onPress={() => router.push('/messages')} />
      </View>
      {q.error ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : q.data ? (
        <Rows
          list={q.data.records}
          open={(m) => router.push({ pathname: '/messages', params: { open: String(m.id) } })}
        />
      ) : q.isLoading ? (
        <LoadingState />
      ) : null}
    </View>
  );
}

export function Messages() {
  const router = useRouter();
  const colors = useThemeColors();
  const { open } = useLocalSearchParams<{ open?: string }>();
  const client = useQueryClient();
  const { user, sessionVersion, refreshContext } = useAuthStore();
  const { isOffline } = useNetworkStatus();
  const [category, setCategory] = useState<MessageCategory>('');
  const [unread, setUnread] = useState(false);
  const [detail, show] = useState<Message>();

  const customer = user?.appIdentity === 'customer';
  const path = customer ? '/grain-settlement/messages' : '/app/messages';

  const query = useInfiniteQuery({
    queryKey: ['messages', sessionVersion, user?.customerParty, 'list', category, unread],
    initialPageParam: 1,
    enabled: !!user,
    queryFn: ({ pageParam }) =>
      get<Inbox>(path, { pageSize: PAGE_SIZE, page: pageParam, category, unread }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.records.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
    staleTime: 15000,
  });

  const read = useMutation({
    mutationFn: (m?: Pick<Message, 'source' | 'id'>) =>
      m
        ? post<Message>(path + '/' + m.source + '/' + m.id + '/read', {}, { idempotencyKey: true })
        : post<void>(path + '/read-all', {}, { idempotencyKey: true }).then(() => undefined),
    onSuccess: (m) => {
      if (m) {
        show(m);
      } else {
        toast.success('已全部标为已读');
      }
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ['messages', sessionVersion] }),
  });

  const initial = React.useRef(open);
  const mutate = read.mutate;
  React.useEffect(() => {
    if (customer && initial.current && !isOffline) {
      const id = Number(initial.current);
      initial.current = undefined;
      if (id > 0) mutate({ source: 'settlement', id });
    }
  }, [customer, mutate, isOffline]);

  const follow = useMutation({
    mutationFn: async (target: string) => {
      const match = /^(ticket|payment)\/([1-9]\d*)$/.exec(target);
      if (customer && match) {
        const data = await ledger({});
        if (
          data.access.customer &&
          data.access.party === user?.customerParty &&
          (match[1] === 'ticket' ? data.tickets : data.payments)?.some(
            (t) => t.id === Number(match[2]),
          )
        )
          return (
            (match[1] === 'payment'
              ? '/customer-payment-detail?id='
              : '/customer-bills?ticket=') +
            match[2] +
            '&visit=' +
            Date.now()
          );
      } else if (!customer) {
        const csReq = /^\/customer-settlement\?requestId=([1-9]\d*)$/.exec(target);
        const req = /^\/finance\/(?:requests|approvals)\?requestId=([1-9]\d*)$/.exec(target);
        if (csReq && canOpenPath('customer-settlement', user?.moduleIds ?? [])) {
          return target;
        }
        const dest = req ? '/finance/requests/' + req[1] : target;
        if (!csReq && canOpenPath(dest.slice(1), user?.moduleIds ?? []) && dest.startsWith('/')) {
          if (req) await fetchPaymentRequestDetail(Number(req[1]));
          return dest;
        }
      }
      throw new Error('消息目标已失效或无权访问');
    },
    onSuccess: (href) => {
      if (useAuthStore.getState().sessionVersion === sessionVersion) {
        show(undefined);
        router.push(href as Href);
      }
    },
    onError: (e) => {
      show(undefined);
      toast.warning(e.message);
      if (!isOffline && useAuthStore.getState().sessionVersion === sessionVersion) {
        void refreshContext();
      }
    },
  });

  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.records) ?? [],
    [query.data],
  );
  const total = query.data?.pages[0]?.total ?? 0;
  const unreadCount = query.data?.pages[0]?.unreadCount ?? 0;

  const overflowActions = useMemo<OverflowAction[]>(
    () => [
      {
        key: 'read-all',
        label: '全部标为已读',
        icon: CheckCheck,
        disabled: !unreadCount || isOffline || read.isPending,
        onPress: () => mutate(undefined),
      },
    ],
    [unreadCount, isOffline, read.isPending, mutate],
  );

  const readScopeOptions = useMemo(
    () => [
      { value: 'all' as const, label: '全部消息' },
      {
        value: 'unread' as const,
        label: '仅看未读',
        badge: unreadCount > 0 ? (unreadCount > 99 ? '99+' : unreadCount) : undefined,
      },
    ],
    [unreadCount],
  );

  const renderMessageRow = ({ item: m }: { item: Message }) => {
    const icon =
      m.category === 'business' ? ReceiptText : m.category === 'system' ? ShieldCheck : Mail;
    const iconColor =
      m.category === 'business'
        ? colors.moduleSite
        : m.category === 'system'
          ? colors.moduleStats
          : colors.moduleFinance;

    return (
      <RecordRow
        icon={icon}
        iconColor={iconColor}
        title={m.title}
        badge={!m.isRead ? { label: '未读', tone: 'danger' } : undefined}
        subtitle={m.content}
        meta={!customer ? formatCategoryLabel(m.category) : undefined}
        metaRight={fmtDateTime(m.publishedAt)}
        onPress={() => {
          if (!read.isPending && !isOffline) mutate(m);
        }}
      />
    );
  };

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="消息中心"
          onBack={() => safeBack(router)}
          actions={overflowActions}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-1">
          <SegmentedControl
            variant="navy"
            size="sm"
            value={unread ? 'unread' : 'all'}
            options={readScopeOptions}
            onChange={(v) => setUnread(v === 'unread')}
          />
          {!customer ? (
            <FilterBar
              tone="navy"
              options={CATEGORY_TABS}
              value={category}
              onChange={setCategory}
            />
          ) : null}
        </View>
      }
      banner={isOffline ? <OfflineBanner message="离线，联网后可查看详情" /> : null}
    >
      <GroupedList
        data={items}
        keyExtractor={(item) => `${item.source}-${item.id}`}
        renderItem={renderMessageRow}
        loading={query.isLoading}
        error={
          query.isError
            ? query.error instanceof Error
              ? query.error.message
              : '请检查网络后重试'
            : null
        }
        errorTitle="加载消息失败"
        onRetry={() => void query.refetch()}
        refreshing={query.isRefetching && !query.isFetchingNextPage}
        onRefresh={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        fetchingNextPage={query.isFetchingNextPage}
        onEndReached={() => void query.fetchNextPage()}
        total={total}
        unit="条"
        emptyTitle={unread ? '暂无未读消息' : '暂无消息'}
        emptyActionLabel={category || unread ? '重置筛选' : undefined}
        onEmptyAction={
          category || unread
            ? () => {
                setCategory('');
                setUnread(false);
              }
            : undefined
        }
      />

      <BottomSheetModal
        visible={!!detail}
        title={detail?.title ?? ''}
        subtitle={detail ? fmtDateTime(detail.publishedAt) : undefined}
        onClose={() => show(undefined)}
        footer={
          detail?.target ? (
            <Button
              className="rounded-full"
              label="查看业务"
              disabled={isOffline}
              loading={follow.isPending}
              onPress={() => follow.mutate(detail.target!)}
            />
          ) : undefined
        }
      >
        {detail ? (
          <Text variant="body" className="pb-2 leading-6">
            {detail.content}
          </Text>
        ) : null}
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
