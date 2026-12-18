import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Bell, Mail, ShieldCheck, ReceiptText } from 'lucide-react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Text, SegmentedControl } from '@/components/ui';
import { ScreenScaffold, PageHeader, BottomSheetModal } from '@/components/shared';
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
  const { open } = useLocalSearchParams<{ open?: string }>();
  const client = useQueryClient();
  const { user, sessionVersion, refreshContext } = useAuthStore();
  const { isOffline } = useNetworkStatus();
  const [category, select] = useState('');
  const [unread, toggle] = useState(false);
  const [page, turn] = useState(1);
  const [detail, show] = useState<Message>();
  const { query: q, path, customer } = useInbox(20, page, category, unread);
  const read = useMutation({
    mutationFn: (m?: Pick<Message, 'source' | 'id'>) =>
      m
        ? post<Message>(path + '/' + m.source + '/' + m.id + '/read', {}, { idempotencyKey: true })
        : post<void>(path + '/read-all', {}, { idempotencyKey: true }).then(() => undefined),
    onSuccess: (m) => {
      if (m) show(m);
      else turn(1);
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
          (match[1] === 'ticket' ? data.tickets : data.payments)?.some((t) => t.id === Number(match[2]))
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
        const req = /^\/finance\/(?:requests|approvals)\?requestId=([1-9]\d*)$/.exec(target);
        const dest = req ? '/finance/requests/' + req[1] : target;
        if (canOpenPath(dest.slice(1), user?.moduleIds ?? []) && dest.startsWith('/')) {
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
      if (!isOffline && useAuthStore.getState().sessionVersion === sessionVersion) void refreshContext();
    },
  });
  const tabs = [
    { value: '', label: '全部' },
    { value: 'business', label: '业务消息' },
    { value: 'notice', label: '通知公告' },
    { value: 'system', label: '系统消息' },
  ];
  return (
    <ScreenScaffold
      scroll
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
      contentClassName="gap-2"
    >
      <PageHeader
        title="消息中心"
        onBack={() => safeBack(router)}
        rightSlot={
          <Button
            variant="ghost"
            disabled={!q.data?.unreadCount || isOffline || read.isPending}
            label="全部已读"
            onPress={() => mutate(undefined)}
          />
        }
      />
      {isOffline ? <OfflineBanner message="离线，联网后可查看详情" /> : null}
      {!customer ? (
        <SegmentedControl
          scrollable
          value={category}
          options={tabs}
          onChange={(v) => {
            select(v);
            turn(1);
          }}
        />
      ) : null}
      <Button
        label={unread ? '显示全部' : '仅看未读'}
        variant="ghost"
        onPress={() => {
          toggle(!unread);
          turn(1);
        }}
      />
      {q.error ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : q.data ? (
        <View className="bg-surface rounded-2xl px-4">
          <Rows
            list={q.data.records}
            open={(m) => {
              if (!read.isPending && !isOffline) mutate(m);
            }}
          />
        </View>
      ) : q.isLoading ? (
        <LoadingState />
      ) : null}
      {page > 1 ? <Button label="上一页" variant="ghost" onPress={() => turn(page - 1)} /> : null}
      {page * 20 < (q.data?.total ?? 0) ? (
        <Button label="下一页" variant="ghost" onPress={() => turn(page + 1)} />
      ) : null}
      <BottomSheetModal visible={!!detail} title={detail?.title ?? ''} onClose={() => show(undefined)}>
        {detail ? (
          <View className="gap-4 pb-6">
            <Text tone="secondary">{fmtDateTime(detail.publishedAt)}</Text>
            <Text>{detail.content}</Text>
            {detail.target ? (
              <Button
                label="查看业务"
                disabled={isOffline}
                loading={follow.isPending}
                onPress={() => follow.mutate(detail.target!)}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
