export { expoUpdatesDriver } from './driver';
export {
  compareSemver,
  evaluateApkUpdate,
  formatApkSize,
  formatRuntimeDiagnostic,
  parseApkReleaseMetadata,
  parseRuntimeVersion,
  resolveSafeApkUrl,
} from './apkRelease';
export type { ApkUrlPolicy, ParsedRuntimeVersion } from './apkRelease';
export type {
  ApkAvailableInfo,
  ApkDownloadProgress,
  ApkReleaseMetadata,
  ApkUpdatePhase,
  ApkUpdateStatus,
  NativeUpdateSnapshot,
  RuntimeSnapshot,
  UpdatesDriver,
  UpdateStatus,
} from './types';
