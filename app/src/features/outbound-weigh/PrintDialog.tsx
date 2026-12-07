import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Separator, Text } from '@/components/ui';
import { BottomSheetModal, StatusBadge } from '@/components/shared';
import { ErrorState } from '@/components/feedback';
import { normalizeApiError } from '@/services/api';
import {
  buildHandoffQrImageUrl,
  createOutboundPrintScan,
  fetchOutboundPrintStatus,
  startOutboundPrint,
  verifyOutboundPrint,
} from './api';
import { QrCodeBox } from './QrCodeBox';
import type { OutboundPrintStatus } from './types';
import { derivePrintDisplay, formatFullTime, formatOutboundWeight, toPrintAttemptView } from './utils';

export interface PrintDialogProps {
  visible: boolean;
  weighingId: number;
  context: 'completion' | 'history';
  onClose: () => void;
}

function PrintDialogBody({
  weighingId,
  context,
}: {
  weighingId: number;
  context: 'completion' | 'history';
}) {
  const colors = useThemeColors();
  const [status, setStatus] = useState<OutboundPrintStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reason, setReason] = useState('');
  const [qrValue, setQrValue] = useState('');
  const [qrHint, setQrHint] = useState('');
  const [notice, setNotice] = useState('');
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const requestIdRef = useRef(0);
  const qrValueRef = useRef('');

  useEffect(() => {
    qrValueRef.current = qrValue;
  }, [qrValue]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
    });
    return () => sub.remove();
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!weighingId) return;
    const reqId = ++requestIdRef.current;
    try {
      const next = await fetchOutboundPrintStatus(weighingId, context);
      if (reqId !== requestIdRef.current) return;
      setStatus(next);
      setLoading(false);
      setError('');

      const scanAwaiting = !!next.pendingScan;
      if (
        !scanAwaiting &&
        qrValueRef.current &&
        (next.activeCommand ||
          next.printStatus === 'printing' ||
          next.printStatus === 'printed' ||
          next.printStatus === 'failed')
      ) {
        setQrValue('');
        setQrHint('');
        setNotice(
          next.activeCommand
            ? '已扫码，正在等待厂端打印机…'
            : next.printStatus === 'printed'
              ? '打印已完成'
              : '打印失败，请重新生成补打二维码',
        );
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setLoading(false);
      setError(normalizeApiError(err).message);
    }
  }, [weighingId, context]);

  useEffect(() => {
    if (!weighingId || !appActive) return;
    const poll = () => {
      void refreshStatus();
    };
    const initial = setTimeout(poll, 0);
    const timer = setInterval(poll, 2000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [weighingId, appActive, refreshStatus]);

  const display = useMemo(
    () => (status ? derivePrintDisplay(status) : null),
    [status],
  );
  const attempts = useMemo(
    () => (status ? status.attempts.map(toPrintAttemptView) : []),
    [status],
  );

  const handleStartInitialPrint = async () => {
    if (!status || submitting || !status.canPrint || status.scanRequired) return;
    setSubmitting(true);
    setError('');
    setNotice('正在提交打印任务…');
    try {
      await startOutboundPrint(weighingId);
      setNotice('打印任务已提交，等待厂端打印机…');
      await refreshStatus();
    } catch (err) {
      setError(normalizeApiError(err).message);
      setNotice('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGeneratePrintScan = async () => {
    if (!status || submitting || !status.canPrint) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(
        status.lastAttempt || status.retryAsReprint
          ? '请填写补打原因'
          : '请填写打印原因',
      );
      return;
    }
    setSubmitting(true);
    setError('');
    setNotice('正在生成二维码…');
    try {
      const result = await createOutboundPrintScan(weighingId, trimmed);
      const isReprint = !!status.lastAttempt || status.retryAsReprint;
      setQrValue(result.value);
      setQrHint(
        `${isReprint ? '扫码成功后自动补打' : '扫码成功后自动打印'}，有效期至 ${formatFullTime(result.expiresAt)}`,
      );
      setNotice('二维码已生成');
      await refreshStatus();
    } catch (err) {
      setError(normalizeApiError(err).message);
      setNotice('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPrint = async (result: 'printed' | 'not_printed') => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setNotice(result === 'printed' ? '正在核实为已出纸…' : '正在核实为未出纸…');
    try {
      await verifyOutboundPrint(weighingId, result);
      setNotice('核实已提交，正在更新打印状态…');
      await refreshStatus();
    } catch (err) {
      setError(normalizeApiError(err).message);
      setNotice('');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !status) {
    return (
      <View className="items-center justify-center py-8">
        <ActivityIndicator size="small" color={colors.brand} />
        <Text variant="body-sm" tone="secondary" className="mt-3">
          正在查询厂端打印状态…
        </Text>
      </View>
    );
  }

  if (error && !status) {
    return <ErrorState message={error} onRetry={() => void refreshStatus()} />;
  }

  if (!status) return null;

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between rounded-xl border border-border bg-surface p-4">
        <View>
          <Text variant="caption" tone="secondary">
            净重
          </Text>
          <View className="mt-1 flex-row items-baseline gap-1">
            <Text variant="title" tabular className="font-bold">
              {formatOutboundWeight(status.netMilliTonne)}
            </Text>
            <Text variant="caption" tone="secondary">
              吨
            </Text>
          </View>
        </View>
        <View className="items-end">
          <Text variant="caption" tone="secondary" className="mb-1">
            打印状态
          </Text>
          <StatusBadge
            label={display?.statusLabel ?? status.printStatus}
            tone={display?.statusTone ?? 'neutral'}
          />
        </View>
      </View>

      {notice ? (
        <View className="rounded-xl border border-info-border bg-info-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="info">
            {notice}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View className="rounded-xl border border-danger-border bg-danger-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="danger">
            {error}
          </Text>
        </View>
      ) : null}

      {status.activeCommand ? (
        <View className="flex-row items-center gap-3 rounded-xl border border-warning-border bg-warning-subtle p-4">
          <ActivityIndicator size="small" color={colors.warning} />
          <Text variant="body-sm" tone="warning" className="flex-1">
            打印任务已提交，正在等待厂端打印机…
          </Text>
        </View>
      ) : status.needsVerify ? (
        <View className="gap-3 rounded-xl border border-border bg-surface p-4">
          <Text variant="body-strong">核实上次打印结果</Text>
          <Text variant="body-sm" tone="secondary">
            请检查打印机出口是否出纸。未出纸时才能继续补打。
          </Text>
          <View className="flex-row gap-3">
            <Button
              label="已出纸"
              variant="secondary"
              loading={submitting}
              onPress={() => void handleVerifyPrint('printed')}
              className="flex-1"
            />
            <Button
              label="未出纸"
              variant="destructive"
              loading={submitting}
              onPress={() => void handleVerifyPrint('not_printed')}
              className="flex-1"
            />
          </View>
        </View>
      ) : qrValue ? (
        <View className="items-center gap-3 rounded-xl border border-border bg-surface p-4">
          <Text variant="body-strong">请将二维码对准厂端扫码器</Text>
          <QrCodeBox uri={buildHandoffQrImageUrl(qrValue)} size={196} />
          <Text variant="caption" tone="secondary" className="text-center">
            {qrHint}
          </Text>
        </View>
      ) : status.canPrint ? (
        <View className="gap-3 rounded-xl border border-border bg-surface p-4">
          {status.scanRequired ? (
            <>
              <Text variant="body-strong">{display?.scanTitle ?? '打印原因'}</Text>
              <Input
                value={reason}
                onChangeText={setReason}
                placeholder={display?.scanPlaceholder ?? '请填写打印原因'}
                maxLength={200}
              />
              <Button
                label={display?.scanButton ?? '生成打印二维码'}
                loading={submitting}
                onPress={() => void handleGeneratePrintScan()}
              />
              <Text variant="caption" tone="secondary">
                历史记录打印必须到厂端扫码，扫码成功后才出纸。
              </Text>
            </>
          ) : (
            <>
              <Text variant="body-strong">首次打印</Text>
              <Text variant="body-sm" tone="secondary">
                确认后将通过云端通知厂端打印机出纸。
              </Text>
              <Button
                label="打印过磅单"
                loading={submitting}
                onPress={() => void handleStartInitialPrint()}
              />
            </>
          )}
        </View>
      ) : (
        <View className="rounded-xl border border-border bg-surface p-4">
          <Text variant="body-sm" tone="secondary">
            {status.reprintCount >= status.maxReprints
              ? `补打次数已达上限，最多补打 ${status.maxReprints} 次。`
              : status.printStatus === 'printed'
                ? '本单已打印。'
                : '当前暂不可打印。'}
          </Text>
        </View>
      )}

      {attempts.length > 0 ? (
        <View className="gap-2">
          <Text variant="body-strong">打印记录</Text>
          <View className="overflow-hidden rounded-xl border border-border bg-surface">
            {attempts.map((item, idx) => (
              <React.Fragment key={item.id}>
                {idx > 0 ? <Separator /> : null}
                <View className="gap-1 px-3.5 py-3">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text variant="body-sm" className="font-medium">
                      {item.sourceLabel} · {item.intentLabel}
                    </Text>
                    <StatusBadge label={item.statusLabel} tone={item.statusTone} />
                  </View>
                  {item.actorText || item.scanLabel ? (
                    <Text variant="caption" tone="secondary">
                      {[item.actorText, item.scanLabel].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                  <Text variant="caption" tone="tertiary" tabular>
                    {item.timeText}
                  </Text>
                  {item.reason ? (
                    <Text variant="caption" tone="secondary">
                      原因：{item.reason}
                    </Text>
                  ) : null}
                </View>
              </React.Fragment>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function PrintDialog({ visible, weighingId, context, onClose }: PrintDialogProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title={context === 'history' ? '打印 / 补打单据' : '打印过磅单'}
      onClose={onClose}
      footer={<Button label="关闭" variant="secondary" onPress={onClose} />}
    >
      {visible ? (
        <PrintDialogBody weighingId={weighingId} context={context} />
      ) : null}
    </BottomSheetModal>
  );
}
