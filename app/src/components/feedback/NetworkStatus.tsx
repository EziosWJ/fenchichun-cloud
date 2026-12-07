import React from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { StatusBadge } from '@/components/shared';
import { SYNC_STATE_META, type SyncState } from '@/types';

export interface NetworkStatusProps {
  isOffline: boolean;
  syncState?: SyncState;
}

export function NetworkStatus({ isOffline, syncState }: NetworkStatusProps) {
  const colors = useThemeColors();

  if (syncState) {
    const meta = SYNC_STATE_META[syncState];
    const iconColor =
      meta.tone === 'success'
        ? colors.successForeground
        : meta.tone === 'warning'
          ? colors.warningForeground
          : meta.tone === 'danger'
            ? colors.dangerForeground
            : meta.tone === 'info'
              ? colors.infoForeground
              : colors.offlineForeground;

    const Icon = syncState === 'syncing' ? RefreshCw : syncState === 'local-only' ? CloudOff : Cloud;
    return <StatusBadge label={meta.label} tone={meta.tone} icon={<Icon size={12} color={iconColor} />} />;
  }

  return isOffline ? (
    <StatusBadge
      label="离线"
      tone="offline"
      icon={<CloudOff size={12} color={colors.offlineForeground} />}
    />
  ) : (
    <StatusBadge
      label="在线"
      tone="success"
      icon={<Cloud size={12} color={colors.successForeground} />}
    />
  );
}
