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
  ApkReleaseMetadata,
  NativeUpdateSnapshot,
  RuntimeSnapshot,
  UpdatesDriver,
  UpdateStatus,
} from './types';
