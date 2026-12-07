import { Platform } from 'react-native';
import { env } from '@/config/env';
import { fileLogTransport } from './fileTransport';
import { redactSensitiveData } from './redact';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  appVersion: string;
  platform: string;
  module: string;
  message: string;
  requestId?: string;
  errorCode?: string | number;
  context?: unknown;
}

export interface LogMeta {
  requestId?: string;
  errorCode?: string | number;
  context?: unknown;
}

function shouldEmit(level: LogLevel): boolean {
  if (env.appEnv === 'production' && level === 'DEBUG') {
    return false;
  }
  return true;
}

async function emit(level: LogLevel, module: string, message: string, meta?: LogMeta): Promise<void> {
  if (!shouldEmit(level)) return;

  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    appVersion: env.appVersion,
    platform: Platform.OS,
    module,
    message,
    ...(meta?.requestId ? { requestId: meta.requestId } : {}),
    ...(meta?.errorCode !== undefined ? { errorCode: meta.errorCode } : {}),
    ...(meta?.context !== undefined ? { context: redactSensitiveData(meta.context) } : {}),
  };

  const serialized = JSON.stringify(entry);
  if (env.appEnv !== 'production') {
    if (level === 'ERROR' || level === 'FATAL') {
      console.error(serialized);
    } else if (level === 'WARN') {
      console.warn(serialized);
    } else {
      console.log(serialized);
    }
  }

  await fileLogTransport.writeLine(serialized);
}

export const logger = {
  debug: (module: string, message: string, meta?: LogMeta) => void emit('DEBUG', module, message, meta),
  info: (module: string, message: string, meta?: LogMeta) => void emit('INFO', module, message, meta),
  warn: (module: string, message: string, meta?: LogMeta) => void emit('WARN', module, message, meta),
  error: (module: string, message: string, meta?: LogMeta) => void emit('ERROR', module, message, meta),
  fatal: (module: string, message: string, meta?: LogMeta) => void emit('FATAL', module, message, meta),
  readRecent: (limit?: number) => fileLogTransport.readRecent(limit),
  clearAll: () => fileLogTransport.clearAll(),
};
