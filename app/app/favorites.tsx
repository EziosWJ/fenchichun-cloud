import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, Check, RotateCcw, Star, X } from 'lucide-react-native';
import { cn, Separator, Text } from '@/components/ui';
import {
  FloatingActionDock,
  FormRow,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SectionCard,
  type OverflowAction,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useThemeColors } from '@/design-system';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useAuthStore } from '@/stores/auth';
import { preferencesKey, savePreferences, usePreferences } from '@/features/workspace/api';
import { ModuleIcon } from '@/features/workspace/ModuleIcon';
import {
  defaultFavorites,
  getAccessibleModules,
  MODULE_DOMAINS,
  resolvePreferences,
  type Preferences,
} from '@/features/workspace/modules';

const MAX_FAVORITES = 8;

export default function Favorites() {
  const q = usePreferences();
  const router = useRouter();

  if (q.data) {
    return <Editor initial={q.data} />;
  }

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      contentClassName="pt-3"
      header={
        <PageHeader variant="sticky" bordered title="管理常用应用" onBack={() => safeBack(router)} />
      }
    >
      {q.error ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : (
        <LoadingState />
      )}
    </ScreenScaffold>
  );
}

function Editor({ initial }: { initial: Preferences }) {
  const user = useAuthStore((s) => s.user)!;
  const version = useAuthStore((s) => s.sessionVersion);
  const router = useRouter();
  const colors = useThemeColors();
  const client = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const allowed = useMemo(() => getAccessibleModules(user), [user]);
  const initialResolved = useMemo(() => resolvePreferences(user, initial), [user, initial]);
  const initialIds = useMemo(
    () => initialResolved.favorites.map((m) => m.id),
    [initialResolved.favorites],
  );
  const initialPrimary = initialResolved.primary?.id ?? null;

  const [ids, setIds] = useState<string[]>(initialIds);
  const [primary, setPrimary] = useState<string | null>(initialPrimary);

  const dirty =
    primary !== initialPrimary ||
    ids.length !== initialIds.length ||
    ids.some((id, index) => id !== initialIds[index]);

  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty,
    onLeave: () => safeBack(router),
  });

  const save = useMutation({
    mutationFn: savePreferences,
    onSuccess: (data) => {
      if (useAuthStore.getState().sessionVersion !== version) return;
      client.setQueryData(preferencesKey(version), data);
      toast.success('已保存常用应用');
      safeBack(router);
    },
    onError: (err: Error) => toast.error('保存失败', err.message),
  });

  const domainGroups = useMemo(
    () =>
      MODULE_DOMAINS.map((domain) => ({
        ...domain,
        modules: allowed.filter((mod) => mod.domain === domain.key),
      })).filter((group) => group.modules.length > 0),
    [allowed],
  );

  const selectedModules = useMemo(
    () => ids.flatMap((id) => allowed.filter((mod) => mod.id === id)),
    [ids, allowed],
  );
  const selectedPrimary = allowed.find((m) => m.id === primary);

  const overflowActions = useMemo<OverflowAction[]>(
    () => [
      {
        key: 'reset-default',
        label: '恢复默认',
        icon: RotateCcw,
        disabled: save.isPending,
        onPress: () => {
          setIds(defaultFavorites(user).map((m) => m.id));
          setPrimary(null);
        },
      },
    ],
    [save.isPending, user],
  );

  const toggleModule = (id: string) => {
    if (ids.includes(id)) {
      setIds(ids.filter((v) => v !== id));
      return;
    }
    if (ids.length >= MAX_FAVORITES) {
      toast.warning(`最多选择 ${MAX_FAVORITES} 个常用应用`);
      return;
    }
    setIds([...ids, id]);
  };

  const moveUp = (index: number) => {
    if (index <= 0) return;
    const next = [...ids];
    const [moved] = next.splice(index, 1);
    if (moved) next.splice(index - 1, 0, moved);
    setIds(next);
  };

  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      footerStyle="dock"
      contentClassName="gap-3 pt-3"
      header={
        <PageHeader
          variant="sticky"
          bordered
          title="管理常用应用"
          onBack={requestLeave}
          actions={overflowActions}
        />
      }
      banner={isOffline ? <OfflineBanner message="离线，联网后可保存" /> : null}
      footer={
        <FloatingActionDock
          primary={{
            label: '保存设置',
            icon: 'check',
            disabled: isOffline || save.isPending,
            loading: save.isPending,
            onPress: () => save.mutate({ moduleIds: ids, primaryAction: primary }),
          }}
        />
      }
    >
      {save.error ? (
        <View className="rounded-xl bg-danger-subtle px-3.5 py-3">
          <Text variant="body-sm" tone="danger">
            {save.error.message}
          </Text>
        </View>
      ) : null}

      <SectionCard contentPadding="none">
        <SearchableSelect
          title="选择首选操作"
          clearable
          value={primary ?? undefined}
          placeholder="按岗位自动选择"
          options={allowed.map((m) => ({ value: m.id, label: m.title }))}
          onChange={(v) => setPrimary(v ?? null)}
          renderTrigger={({ open }) => (
            <FormRow
              label="首选操作"
              value={selectedPrimary?.title}
              placeholder="按岗位自动选择"
              onPress={open}
            />
          )}
        />
      </SectionCard>

      <SectionCard
        title="已选应用"
        icon={Star}
        meta={`${ids.length} / ${MAX_FAVORITES}`}
        contentPadding="none"
      >
        {selectedModules.length === 0 ? (
          <View className="px-4 py-4">
            <Text variant="body-sm" tone="secondary">
              暂未选择常用应用
            </Text>
          </View>
        ) : (
          selectedModules.map((mod, index) => (
            <React.Fragment key={mod.id}>
              {index > 0 ? <Separator /> : null}
              <View className="min-h-[60px] flex-row items-center gap-3 px-4 py-2.5">
                <ModuleIcon module={mod} />
                <Text variant="body-strong" className="flex-1 font-medium" numberOfLines={1}>
                  {mod.title}
                </Text>
                <View className="flex-row items-center gap-1">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'上移' + mod.title}
                    accessibilityState={{ disabled: index === 0 }}
                    disabled={index === 0}
                    hitSlop={6}
                    onPress={() => moveUp(index)}
                    className={cn(
                      'h-9 w-9 items-center justify-center rounded-full bg-surface-secondary',
                      index === 0 ? 'opacity-35' : 'active:opacity-70',
                    )}
                  >
                    <ArrowUp size={16} color={colors.foregroundSecondary} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'移除' + mod.title}
                    hitSlop={6}
                    onPress={() => setIds(ids.filter((v) => v !== mod.id))}
                    className="h-9 w-9 items-center justify-center rounded-full bg-surface-secondary active:opacity-70"
                  >
                    <X size={16} color={colors.foregroundSecondary} />
                  </Pressable>
                </View>
              </View>
            </React.Fragment>
          ))
        )}
      </SectionCard>

      {domainGroups.map((group) => (
        <SectionCard key={group.key} title={group.label} contentPadding="none">
          {group.modules.map((mod, index) => {
            const checked = ids.includes(mod.id);
            const atLimit = !checked && ids.length >= MAX_FAVORITES;
            return (
              <React.Fragment key={mod.id}>
                {index > 0 ? <Separator /> : null}
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={mod.title}
                  accessibilityState={{ checked, disabled: atLimit }}
                  onPress={() => toggleModule(mod.id)}
                  className={cn(
                    'min-h-[60px] flex-row items-center gap-3 px-4 py-2.5',
                    atLimit ? 'opacity-45' : 'active:bg-surface-secondary',
                  )}
                >
                  <ModuleIcon module={mod} />
                  <Text variant="body-strong" className="flex-1 font-medium" numberOfLines={1}>
                    {mod.title}
                  </Text>
                  <View
                    className={cn(
                      'h-6 w-6 items-center justify-center rounded-full',
                      checked ? 'bg-brand' : 'border border-border-strong bg-surface',
                    )}
                  >
                    {checked ? <Check size={14} color={colors.brandForeground} /> : null}
                  </View>
                </Pressable>
              </React.Fragment>
            );
          })}
        </SectionCard>
      ))}

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
