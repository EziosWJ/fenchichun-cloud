/**
 * 统一本地与服务端同步状态契约（在线优先模式）
 * 本地保存成功绝不能展示为正式业务提交成功。
 */
export type SyncState = 'local-only' | 'pending' | 'syncing' | 'synced' | 'failed';

export type SyncBadgeTone = 'offline' | 'warning' | 'info' | 'success' | 'danger';

export const SYNC_STATE_META: Record<
  SyncState,
  { label: string; tone: SyncBadgeTone; description: string }
> = {
  'local-only': {
    label: '本地草稿',
    tone: 'offline',
    description: '仅保存在本机，尚未提交至服务端',
  },
  pending: {
    label: '待同步',
    tone: 'warning',
    description: '等待网络连接后提交至服务端',
  },
  syncing: {
    label: '同步中',
    tone: 'info',
    description: '正在向服务端提交并等待确认',
  },
  synced: {
    label: '已确认',
    tone: 'success',
    description: '服务端已确认接收并落库',
  },
  failed: {
    label: '同步失败',
    tone: 'danger',
    description: '提交未成功，请查看原因并重试',
  },
};
