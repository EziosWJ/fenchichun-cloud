import { useEffect } from 'react';
import { fetch } from 'expo/fetch';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { queryClient } from '@/lib/query';
import { buildApiPrefixUrl } from '@/config/env';
import { useAuthStore } from '@/stores/auth';
import { messageFrames } from './stream';

export function useMessageEvents() {
  const { user, session, serverUrl, sessionVersion } = useAuthStore();
  useEffect(() => {
    if (!user || !session) return;
    const customer = user.appIdentity === 'customer';
    const endpoint =
      buildApiPrefixUrl(serverUrl) +
      (customer ? '/grain-settlement/messages/events' : '/system/notification/events');
    const token = session.tokenValue;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    function stop() {
      clearTimeout(timer);
      controller?.abort();
      controller = undefined;
    }
    async function connect() {
      if (!onlineManager.isOnline() || !focusManager.isFocused()) {
        stop();
        return;
      }
      if (controller || useAuthStore.getState().sessionVersion !== sessionVersion) return;
      controller = new AbortController();
      const { signal } = controller;
      try {
        const res = await fetch(endpoint, {
          signal,
          headers: {
            Accept: 'text/event-stream',
            Authorization: /^Bearer /i.test(token) ? token : 'Bearer ' + token,
          },
        });
        if (signal.aborted) return;
        if (res.status === 401) {
          await useAuthStore.getState().handleUnauthorized(sessionVersion);
          return;
        }
        if (res.status === 403) {
          await useAuthStore.getState().revalidateContext();
          return;
        }
        if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/event-stream'))
          return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const parse = messageFrames(async (type) => {
          if (type === 'ready' || type === 'notification') {
            await useAuthStore.getState().revalidateContext();
            if (signal.aborted || useAuthStore.getState().sessionVersion !== sessionVersion) return;
          }
          delay = 1000;
          void queryClient.invalidateQueries({ queryKey: ['messages', sessionVersion] });
          if (customer && (type === 'settlement' || type === 'ready'))
            void queryClient.invalidateQueries({ queryKey: ['grain-settlement', sessionVersion] });
          if (!customer && type === 'notification') {
            void queryClient.invalidateQueries({ queryKey: ['workspace', sessionVersion] });
            void queryClient.invalidateQueries({ queryKey: ['app-cs-requests'] });
            void queryClient.invalidateQueries({ queryKey: ['app-cs-request'] });
          }
        });
        try {
          while (!signal.aborted) {
            const { done, value } = await reader.read();
            if (done || signal.aborted) break;
            parse(decoder.decode(value, { stream: true }));
          }
        } finally {
          await reader.cancel();
        }
      } catch {
        // Reconnect only the event stream. On ready, always reconcile persisted messages.
      } finally {
        if (!signal.aborted) {
          stop();
          timer = setTimeout(() => void connect(), delay);
          delay = Math.min(30000, delay * 2);
        }
      }
    }
    const online = onlineManager.subscribe(() => void connect());
    const focus = focusManager.subscribe(() => void connect());
    void connect();
    return () => {
      online();
      focus();
      stop();
    };
  }, [user, session, sessionVersion, serverUrl]);
}
