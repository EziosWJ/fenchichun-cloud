import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Printer, RefreshCw } from 'lucide-react';
import {
  createPrintScan,
  getPrintStatus,
  qrImageUrl,
  startHistoryReprint,
  startPrint,
  verifyPrint,
} from '../api';
import type { PrintStatus, Weighing } from '../types';
import {
  formatTime,
  formatWeight,
  printAttemptStatusLabel,
  printSourceLabel,
  printStatusLabel,
} from '../format';
import { Sheet, Spinner, StatusBadge } from './ui';

export function PrintSheet({
  open,
  token,
  weighing,
  onClose,
  onPrintStarted,
  history = false,
}: {
  open: boolean;
  token: string;
  weighing: Weighing;
  onClose: () => void;
  onPrintStarted: () => void;
  history?: boolean;
}) {
  const [status, setStatus] = useState<PrintStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [qrValue, setQrValue] = useState('');
  const [qrExpiresAt, setQrExpiresAt] = useState('');
  const requestIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    try {
      const next = await getPrintStatus(
        token,
        weighing.id,
        history ? 'history' : 'completion',
      );
      if (reqId !== requestIdRef.current) return;
      setStatus(next);
      setLoading(false);
      setError('');
      if (
        qrValue &&
        !next.pendingScan &&
        (next.activeCommand || ['printing', 'printed', 'failed'].includes(next.printStatus))
      ) {
        setQrValue('');
        setQrExpiresAt('');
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
      setError(err instanceof Error ? err.message : '读取打印状态失败');
    }
  }, [token, weighing.id, qrValue, history]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError('');
    setNotice('');
    setQrValue('');
    setQrExpiresAt('');
    setReason('');
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [open, refresh]);

  const displayStatus = useMemo(() => {
    if (!status) return { label: '未查询', tone: 'neutral' as const };
    if (status.activeCommand) return { label: '打印中', tone: 'warning' as const };
    switch (status.printStatus) {
      case 'printed':
        return { label: '已打印', tone: 'success' as const };
      case 'failed':
        return { label: '打印失败', tone: 'danger' as const };
      case 'unknown':
        return { label: '结果未知', tone: 'warning' as const };
      case 'printing':
        return { label: '打印中', tone: 'warning' as const };
      case 'unprinted':
        return { label: '未打印', tone: 'warning' as const };
      default:
        return { label: printStatusLabel(status.printStatus), tone: 'neutral' as const };
    }
  }, [status]);

  const handleInitialPrint = async () => {
    if (!status || submitting) return;
    setSubmitting(true);
    setError('');
    setNotice(history ? '正在提交补打任务…' : '正在提交打印任务…');
    try {
      if (history) {
        await startHistoryReprint(token, weighing.id);
      } else {
        await startPrint(token, weighing.id);
      }
      onPrintStarted();
      setNotice(history ? '补打任务已提交，等待厂端打印机…' : '打印任务已提交，等待厂端打印机…');
      await refresh();
    } catch (err) {
      setNotice('');
      setError(err instanceof Error ? err.message : '提交打印失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateScan = async () => {
    if (!status || submitting) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(status.lastAttempt || status.retryAsReprint ? '请填写补打原因' : '请填写打印原因');
      return;
    }
    setSubmitting(true);
    setError('');
    setNotice('正在生成二维码…');
    try {
      const result = await createPrintScan(token, weighing.id, trimmed);
      onPrintStarted();
      setQrValue(result.value);
      setQrExpiresAt(result.expiresAt);
      setNotice('二维码已生成，请对准厂端扫码器');
      await refresh();
    } catch (err) {
      setNotice('');
      setError(err instanceof Error ? err.message : '生成二维码失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (result: 'printed' | 'not_printed') => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setNotice(result === 'printed' ? '正在核实为已出纸…' : '正在核实为未出纸…');
    try {
      await verifyPrint(
        token,
        weighing.id,
        result,
        history ? 'history' : 'completion',
      );
      setNotice('核实已提交，正在更新打印状态…');
      await refresh();
    } catch (err) {
      setNotice('');
      setError(err instanceof Error ? err.message : '核实失败');
    } finally {
      setSubmitting(false);
    }
  };

  const isReprint = !!status?.lastAttempt || !!status?.retryAsReprint;

  return (
    <Sheet
      open={open}
      title={history ? '历史单据补打' : '打印过磅单'}
      subtitle={history ? '补打由厂端打印机执行' : '打印由厂端打印机执行'}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={onClose}>
          关闭
        </button>
      }
    >
      {loading && !status ? (
        <Spinner label="正在查询厂端打印状态…" />
      ) : error && !status ? (
        <div className="stack-md">
          <p className="error-box">{error}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void refresh()}>
            <RefreshCw size={16} />
            重试
          </button>
        </div>
      ) : status ? (
        <div className="stack-lg">
          <div className="summary-strip">
            <div>
              <span className="caption">净重</span>
              <strong>{formatWeight(status.netMilliTonne)} 吨</strong>
            </div>
            <div className="summary-strip-right">
              <span className="caption">打印状态</span>
              <StatusBadge tone={displayStatus.tone}>{displayStatus.label}</StatusBadge>
            </div>
          </div>

          {notice ? <p className="info-box">{notice}</p> : null}
          {error ? <p className="error-box">{error}</p> : null}

          {status.activeCommand ? (
            <div className="waiting-box">
              <Spinner />
              <span>打印任务已提交，正在等待厂端打印机…</span>
            </div>
          ) : status.needsVerify ? (
            <div className="stack-md">
              <h3>核实上次打印结果</h3>
              <p className="caption">请检查打印机出口是否出纸。未出纸时才能继续补打。</p>
              <div className="split-buttons">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={submitting}
                  onClick={() => void handleVerify('printed')}
                >
                  已出纸
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={submitting}
                  onClick={() => void handleVerify('not_printed')}
                >
                  未出纸
                </button>
              </div>
            </div>
          ) : history && status.canPrint ? (
            <div className="stack-md">
              <h3>{status.printStatus === 'unprinted' ? '首次打印' : '再次补打'}</h3>
              <button
                type="button"
                className="btn btn-primary btn-lg btn-block"
                disabled={submitting}
                onClick={() => void handleInitialPrint()}
              >
                <Printer size={20} />
                {submitting
                  ? '正在提交…'
                  : status.printStatus === 'unprinted'
                    ? '打印过磅单'
                    : '补打'}
              </button>
            </div>
          ) : !history && qrValue ? (
            <div className="stack-md qr-print">
              <h3>请将二维码对准厂端扫码器</h3>
              <img className="qr-image" src={qrImageUrl(qrValue)} alt="打印二维码" />
              <p className="caption">
                扫码成功后自动{isReprint ? '补打' : '打印'}
                {qrExpiresAt ? `，有效期至 ${formatTime(qrExpiresAt)}` : ''}
              </p>
            </div>
          ) : status.canPrint ? (
            <div className="stack-md">
              {status.scanRequired ? (
                <>
                  <h3>{isReprint ? '补打原因' : '打印原因'}</h3>
                  <input
                    className="text-input"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder={isReprint ? '请填写补打原因' : '请填写打印原因'}
                    maxLength={200}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-lg btn-block"
                    disabled={submitting}
                    onClick={() => void handleGenerateScan()}
                  >
                    {submitting
                      ? '正在生成…'
                      : isReprint
                        ? '生成补打二维码'
                        : '生成打印二维码'}
                  </button>
                  <p className="caption">需要到厂端扫码，扫码成功后才出纸。</p>
                </>
              ) : (
                <>
                  <h3>首次打印</h3>
                  <p className="caption">确认后将通过云端通知厂端打印机出纸。</p>
                  <button
                    type="button"
                    className="btn btn-primary btn-lg btn-block"
                    disabled={submitting}
                    onClick={() => void handleInitialPrint()}
                  >
                    <Printer size={20} />
                    {submitting ? '正在提交…' : '打印过磅单'}
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="muted-box">
              {status.reprintCount >= status.maxReprints
                ? `补打次数已达上限，最多补打 ${status.maxReprints} 次。`
                : status.printStatus === 'printed'
                  ? '本单已打印。'
                  : '当前暂不可打印。'}
            </div>
          )}

          {status.attempts.length > 0 ? (
            <section className="stack-sm">
              <h3>打印记录</h3>
              <div className="attempt-list">
                {status.attempts.map((attempt) => (
                  <div className="attempt-row" key={attempt.id}>
                    <div className="attempt-head">
                      <strong>
                        {printSourceLabel(attempt.source)} ·{' '}
                        {attempt.intent === 'reprint' ? '补打' : '正常打印'}
                      </strong>
                      <StatusBadge
                        tone={
                          attempt.status === 'printed'
                            ? 'success'
                            : attempt.status === 'failed'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {printAttemptStatusLabel(attempt.status)}
                      </StatusBadge>
                    </div>
                    {attempt.actorName || attempt.scanVerified ? (
                      <p className="caption">
                        {[attempt.actorName, attempt.scanVerified ? '已扫码' : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    ) : null}
                    <p className="caption">{formatTime(attempt.initiatedAt)}</p>
                    {attempt.closeReason ? (
                      <p className="caption">{attempt.closeReason}</p>
                    ) : null}
                    {attempt.reason ? <p className="caption">原因：{attempt.reason}</p> : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <p className="caption footer-note">
            {status.printStatus === 'printed' ? (
              <>
                <CheckCircle2 size={14} /> 如已出纸，请取走磅单。
              </>
            ) : (
              <>
                <AlertCircle size={14} /> 打印异常时，请确认打印机纸张和状态后重试。
              </>
            )}
          </p>
        </div>
      ) : null}
    </Sheet>
  );
}
