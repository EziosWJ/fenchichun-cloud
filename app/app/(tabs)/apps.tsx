import React, { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useBreakpoint } from '@/design-system';
import { PageHeader, ScreenScaffold, SearchBar } from '@/components/shared';
import { EmptyState, OfflineBanner } from '@/components/feedback';
import { ModuleGrid, WorkspaceGroup } from '@/features/workspace/ModuleGrid';
import {
  getAccessibleModules,
  getGroupedAccessibleModules,
  orderedModules,
} from '@/features/workspace/modules';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';

export default function AppsScreen() {
  const user = useAuthStore((state) => state.user);
  const recentIds = useWorkspaceStore((state) => state.recent);
  const { isOffline } = useNetworkStatus();
  const { isCompact } = useBreakpoint();
  const { fontScale } = useWindowDimensions();
  const [keyword, setKeyword] = useState('');
  const allowed = getAccessibleModules(user);
  const groups = getGroupedAccessibleModules(user, keyword);
  const recent = orderedModules(recentIds, allowed);
  const twoColumns = !isCompact && fontScale <= 1.3;

  return (
    <ScreenScaffold scroll maxWidth="workspace" banner={isOffline ? <OfflineBanner /> : null}>
      <PageHeader title="应用" />
      <SearchBar
        value={keyword}
        onChangeText={setKeyword}
        placeholder="搜索应用或功能"
        className="mb-3 min-h-12"
      />
      {!allowed.length ? (
        <EmptyState title="暂无可用应用" />
      ) : !groups.length ? (
        <EmptyState title="没有找到匹配的应用" actionLabel="清空搜索" onAction={() => setKeyword('')} />
      ) : (
        <View className="gap-3">
          {!keyword.trim() && recent.length ? (
            <WorkspaceGroup title="最近使用">
              <ModuleGrid modules={recent} />
            </WorkspaceGroup>
          ) : null}
          <View className="-mx-1.5 flex-row flex-wrap gap-y-3">
            {groups.map((group) => (
              <View key={group.key} className={twoColumns ? 'w-1/2 px-1.5' : 'w-full px-1.5'}>
                <WorkspaceGroup title={group.label}>
                  <ModuleGrid modules={group.modules} />
                </WorkspaceGroup>
              </View>
            ))}
          </View>
        </View>
      )}
    </ScreenScaffold>
  );
}
