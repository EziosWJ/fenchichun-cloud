import React, { useMemo, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SearchBar, SectionHeader } from '@/components/shared';
import { EmptyState, OfflineBanner } from '@/components/feedback';
import { ModuleIcon } from '@/features/workspace/ModuleIcon';
import {
  getGroupedAccessibleModules,
  getModuleDomainVisual,
  type AppModuleDefinition,
} from '@/features/workspace/modules';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';

export default function AppsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const user = useAuthStore((state) => state.user);
  const permissions = useAuthStore((state) => state.permissions);
  const { isOffline } = useNetworkStatus();
  const [keyword, setKeyword] = useState('');

  const groups = useMemo(
    () => getGroupedAccessibleModules(user, permissions),
    [user, permissions],
  );

  const filteredGroups = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((group) => ({
        ...group,
        modules: group.modules.filter(
          (mod) =>
            mod.title.toLowerCase().includes(q) || mod.subtitle.toLowerCase().includes(q),
        ),
      }))
      .filter((group) => group.modules.length > 0);
  }, [groups, keyword]);

  const handleModulePress = (mod: AppModuleDefinition) => {
    if (mod.route) {
      router.push(mod.route);
      return;
    }
    Alert.alert(mod.title, `${mod.subtitle}\n\n后台接口接入后即可使用。`);
  };

  return (
    <ScreenScaffold scroll banner={isOffline ? <OfflineBanner /> : null}>
      <PageHeader title="应用" subtitle="按业务域划分的日常工作入口" />

      <SearchBar
        value={keyword}
        onChangeText={setKeyword}
        placeholder="搜索应用名称或功能说明"
        className="mb-5"
      />

      {groups.length === 0 ? (
        <EmptyState
          title="暂无可用应用"
          description="请联系管理员在后台分配角色或权限。"
        />
      ) : filteredGroups.length === 0 ? (
        <EmptyState
          title="没有找到匹配的应用"
          description={`未找到与「${keyword.trim()}」相关的应用入口。`}
          actionLabel="清空搜索"
          onAction={() => setKeyword('')}
        />
      ) : (
        <View className="gap-6">
          {filteredGroups.map((group) => {
            const domainVisual = getModuleDomainVisual(group.key);
            return (
              <View key={group.key}>
                <SectionHeader title={group.label} description={group.description} />

                <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                  {group.modules.map((mod, index) => {
                    const isReady = mod.status === 'ready';
                    return (
                      <React.Fragment key={mod.id}>
                        {index > 0 ? <Separator /> : null}
                        <Pressable
                          onPress={() => handleModulePress(mod)}
                          accessibilityRole="button"
                          accessibilityLabel={mod.title}
                          className="min-h-[64px] flex-row items-center justify-between px-4 py-3 active:bg-surface-secondary"
                        >
                          <View className="flex-1 flex-row items-center gap-3 pr-3">
                            <View
                              className={`h-10 w-10 items-center justify-center rounded-xl ${
                                isReady ? domainVisual.iconBgClass : 'bg-surface-secondary'
                              }`}
                            >
                              <ModuleIcon
                                name={mod.iconName}
                                color={
                                  isReady
                                    ? domainVisual.getIconColor(colors)
                                    : colors.foregroundTertiary
                                }
                              />
                            </View>
                            <View className="flex-1">
                              <Text variant="body-strong" tone={isReady ? 'default' : 'secondary'}>
                                {mod.title}
                              </Text>
                              <Text variant="body-sm" tone="secondary" className="mt-0.5">
                                {mod.subtitle}
                              </Text>
                            </View>
                          </View>
                          {isReady ? (
                            <ChevronRight size={18} color={colors.foregroundTertiary} />
                          ) : (
                            <Text variant="caption" tone="tertiary">
                              即将开放
                            </Text>
                          )}
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </ScreenScaffold>
  );
}
