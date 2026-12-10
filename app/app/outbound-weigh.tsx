import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckCircle2,
  Clock,
  History,
  Printer,
  QrCode,
  Scale,
  Truck,
  User,
  UserRound,
} from 'lucide-react-native';
import { isDriverWeb } from '@/config/deploy';
import { useThemeColors } from '@/design-system';
import { Button, cn, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { OutboundTabBar, type OutboundTabItem } from '@/components/navigation';
import {
  ConfirmDialog,
  ErrorState,
  LoadingState,
  OfflineBanner,
} from '@/components/feedback';
import {
  buildHandoffQrImageUrl,
  cancelPendingWeighing,
  createFirstWeighQR,
  createSecondWeighQR,
  fetchOutboundCurrent,
  fetchOutboundPrintStatus,
  fetchOutboundProfile,
  fetchOutboundWeight,
} from '@/features/outbound-weigh/api';
import { HistoryTab } from '@/features/outbound-weigh/HistoryTab';
import { PrintDialog } from '@/features/outbound-weigh/PrintDialog';
import { ProfileTab } from '@/features/outbound-weigh/ProfileTab';
import { QrCodeBox } from '@/features/outbound-weigh/QrCodeBox';
import type {
  OutboundAdmission,
  OutboundHold,
  OutboundPrintStatus,
  OutboundProfile,
  OutboundQr,
  OutboundTab,
  OutboundWeighing,
  QrView,
  ScaleReading,
} from '@/features/outbound-weigh/types';
import {
  derivePrintDisplay,
  formatFullTime,
  formatHoldCountdown,
  formatOutboundWeight,
  getAdmissionStage,
  getLockedReading,
  getWeighingStatusLabel,
  shouldShowAdmission,
} from '@/features/outbound-weigh/utils';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { normalizeApiError } from '@/services/api';
import { isOutboundOnlyUser } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';

type ReadingState = 'ok' | 'warn' | 'bad' | 'locked';

const TERMINAL_STATUSES = new Set(['completed', 'terminated', 'expired', 'cancelled']);

export default function OutboundWeighScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { isOffline } = useNetworkStatus();
  const user = useAuthStore((state) => state.user);

  const isDriverOnly = useMemo(() => isDriverWeb || isOutboundOnlyUser(user), [user]);
  const outboundTabs = useMemo<OutboundTabItem<OutboundTab>[]>(() => {
    const items: OutboundTabItem<OutboundTab>[] = [
      { key: 'weigh', label: '过磅', icon: Scale },
      { key: 'history', label: '历史记录', icon: History },
    ];
    if (isDriverOnly) {
      items.push({ key: 'profile', label: '我的', icon: UserRound });
    }
    return items;
  }, [isDriverOnly]);

  const [tab, setTab] = useState<OutboundTab>('weigh');
  const [isFocused, setIsFocused] = useState(true);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [profile, setProfile] = useState<OutboundProfile | null>(null);
  const [reading, setReading] = useState<ScaleReading | null>(null);
  const [liveWeightText, setLiveWeightText] = useState('0.000');
  const [weightText, setWeightText] = useState('0.000');
  const [weightLocked, setWeightLocked] = useState(false);
  const [readingState, setReadingState] = useState<ReadingState>('warn');
  const [readingHint, setReadingHint] = useState('正在读取地磅');

  const [current, setCurrent] = useState<OutboundWeighing | null>(null);
  const [admission, setAdmission] = useState<OutboundAdmission | null>(null);
  const [admitted, setAdmitted] = useState(false);
  const [hold, setHold] = useState<OutboundHold | null>(null);
  const [holdText, setHoldText] = useState('');
  const [qr, setQr] = useState<QrView | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [qrExpiring, setQrExpiring] = useState(false);

  const [noticeBanner, setNoticeBanner] = useState('');

  // react-native-web 的 Alert.alert 是空实现，Web 下改用页面内提示。
  const showOperationError = useCallback((title: string, message: string) => {
    if (Platform.OS === 'web') {
      setNoticeBanner(`${title}：${message}`);
      return;
    }
    Alert.alert(title, message);
  }, []);

  // 完成态内嵌打印摘要
  const [completionPrintStatus, setCompletionPrintStatus] = useState<OutboundPrintStatus | null>(null);
  const [completionPrintError, setCompletionPrintError] = useState('');

  // 打印弹窗
  const [printDialog, setPrintDialog] = useState<{
    visible: boolean;
    weighingId: number;
    context: 'completion' | 'history';
  }>({ visible: false, weighingId: 0, context: 'completion' });

  // 二次确认弹窗
  const [confirmKind, setConfirmKind] = useState<
    null | 'first' | 'second' | 'cancelHold'
  >(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Refs 用于同步防竞态与定时器协调
  const ignoredCurrentIdRef = useRef(0);
  const lastStatusRef = useRef('');
  const admissionKnownRef = useRef(false);
  const admittedRef = useRef(false);
  const currentRef = useRef<OutboundWeighing | null>(null);
  const qrRef = useRef<QrView | null>(null);
  const weightLockedRef = useRef(false);
  const liveWeightTextRef = useRef('0.000');
  const qrRefreshPendingRef = useRef(false);
  const qrRefreshCommittingRef = useRef(false);
  const qrRefreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdBaseRef = useRef({ at: 0, remaining: 0, claimElapsed: 0 });

  useEffect(() => {
    admittedRef.current = admitted;
  }, [admitted]);
  useEffect(() => {
    currentRef.current = current;
  }, [current]);
  useEffect(() => {
    qrRef.current = qr;
  }, [qr]);
  useEffect(() => {
    weightLockedRef.current = weightLocked;
  }, [weightLocked]);
  useEffect(() => {
    liveWeightTextRef.current = liveWeightText;
  }, [liveWeightText]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
    });
    return () => sub.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => {
        setIsFocused(false);
      };
    }, []),
  );

  const clearQRRefreshWait = useCallback(() => {
    if (qrRefreshTimeoutRef.current) {
      clearTimeout(qrRefreshTimeoutRef.current);
      qrRefreshTimeoutRef.current = null;
    }
    qrRefreshPendingRef.current = false;
    qrRefreshCommittingRef.current = false;
  }, []);

  useEffect(() => () => clearQRRefreshWait(), [clearQRRefreshWait]);

  const applyAdmission = useCallback((next?: OutboundAdmission | null) => {
    if (!next) return;
    const wasAdmitted = admittedRef.current;
    const isAdmitted = !!next.admitted;
    const firstObservation = !admissionKnownRef.current;
    admissionKnownRef.current = true;
    setAdmission(next);
    setAdmitted(isAdmitted);
    admittedRef.current = isAdmitted;

    if (!firstObservation && isAdmitted && !wasAdmitted) {
      const cur = currentRef.current;
      const isSecond =
        !!cur &&
        (cur.status === 'first_recorded' ||
          cur.status === 'second_qr_ready' ||
          cur.status === 'second_scanning');
      setNoticeBanner(isSecond ? '扫码成功，可以继续回磅' : '扫码成功，可以开始首磅');
    }
  }, []);

  const applyHold = useCallback((next?: OutboundHold | null) => {
    if (!next || !next.active) {
      setHold(null);
      setHoldText('');
      return;
    }
    holdBaseRef.current = {
      at: Date.now(),
      remaining: Math.max(0, next.remainingSeconds || 0),
      claimElapsed: Math.max(0, next.claimElapsedSeconds || 0),
    };
    setHold(next);
    const initial = formatHoldCountdown(
      next,
      0,
      holdBaseRef.current.remaining,
      holdBaseRef.current.claimElapsed,
    );
    setHoldText(initial.text);
  }, []);

  const applyLocalHold = useCallback(
    (action: 'first' | 'second', expiresAt: string, plate: string) => {
      const expiresMs = new Date(expiresAt).getTime();
      const remaining = Number.isFinite(expiresMs)
        ? Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000))
        : 0;
      applyHold({
        active: true,
        mine: true,
        action,
        status: 'held',
        plate,
        expiresAt,
        remainingSeconds: remaining,
        claimElapsedSeconds: 0,
      });
    },
    [applyHold],
  );

  const setQrFromServer = useCallback(
    (nextQr: OutboundQr, action: 'first' | 'second', weighingId: number) => {
      const view: QrView = { ...nextQr, action, weighingId };
      qrRef.current = view;
      setQr(view);
      setQrExpired(false);
      setQrExpiring(false);
    },
    [],
  );

  const applyCurrent = useCallback(
    (next?: OutboundWeighing | null) => {
      if (next && next.id === ignoredCurrentIdRef.current) {
        clearQRRefreshWait();
        if (currentRef.current) {
          setCurrent(null);
          setQr(null);
          setWeightLocked(false);
          setBusy(false);
        }
        return;
      }

      const prevStatus = lastStatusRef.current;
      lastStatusRef.current = next ? next.status : '';

      const qrActive =
        !!next &&
        (next.status === 'first_qr_ready' || next.status === 'second_qr_ready');
      const refreshInvalidated = qrRefreshPendingRef.current && !qrActive;
      if (refreshInvalidated) {
        clearQRRefreshWait();
      }

      const pendingRefresh = qrRefreshPendingRef.current;
      const lock = pendingRefresh ? null : getLockedReading(next);
      const wasLocked = weightLockedRef.current;
      const curQr = qrRef.current;
      const keepQR =
        !!curQr &&
        !!next &&
        curQr.weighingId === next.id &&
        ((next.status === 'first_qr_ready' && curQr.action === 'first') ||
          (next.status === 'second_qr_ready' && curQr.action === 'second'));
      const terminal = !!next && TERMINAL_STATUSES.has(next.status);

      setCurrent(next ?? null);
      if (!keepQR) {
        setQr(null);
        setQrExpired(false);
        setQrExpiring(false);
      }
      if (terminal || refreshInvalidated) {
        setBusy(false);
      }

      if (!pendingRefresh) {
        setWeightLocked(!!lock);
        if (lock) {
          setWeightText(lock.text);
          setReadingState('locked');
          setReadingHint(lock.hint);
        } else if (wasLocked) {
          setWeightText(liveWeightTextRef.current);
          setReadingState('warn');
          setReadingHint('正在读取地磅');
        }
      }

      if (next && prevStatus !== next.status) {
        if (next.status === 'first_recorded') {
          setNoticeBanner('厂端首磅已确认，请装货后回磅');
        } else if (next.status === 'first_scanning') {
          setNoticeBanner('厂端正在采集首磅');
        } else if (next.status === 'second_scanning') {
          setNoticeBanner('厂端正在采集回磅');
        } else if (next.status === 'completed') {
          setNoticeBanner('厂端已出单');
        } else if (next.status === 'terminated') {
          setNoticeBanner('首磅任务已被厂端终止');
        } else if (next.status === 'expired') {
          setNoticeBanner(
            next.message || '首磅已超过回磅有效期，请联系厂端处理；当前已恢复首磅流程',
          );
        }
      }
    },
    [clearQRRefreshWait],
  );

  const commitQRRefresh = useCallback(async () => {
    if (!qrRefreshPendingRef.current || qrRefreshCommittingRef.current) return;
    const cur = currentRef.current;
    if (!cur || (cur.status !== 'first_qr_ready' && cur.status !== 'second_qr_ready')) {
      clearQRRefreshWait();
      setBusy(false);
      setNoticeBanner('二维码状态已变化，请重新操作');
      return;
    }
    qrRefreshCommittingRef.current = true;
    if (qrRefreshTimeoutRef.current) {
      clearTimeout(qrRefreshTimeoutRef.current);
      qrRefreshTimeoutRef.current = null;
    }
    const action: 'first' | 'second' = cur.status === 'first_qr_ready' ? 'first' : 'second';
    try {
      const value =
        action === 'first' ? await createFirstWeighQR() : await createSecondWeighQR();
      clearQRRefreshWait();
      setBusy(false);
      setAdmitted(false);
      admittedRef.current = false;
      applyCurrent(value);
      if (value.qr) {
        applyLocalHold(action, value.qr.expiresAt, value.plate);
        setQrFromServer(value.qr, action, value.id);
        setNoticeBanner('二维码已刷新');
      }
    } catch (err) {
      clearQRRefreshWait();
      setBusy(false);
      showOperationError('刷新失败', normalizeApiError(err).message);
    }
  }, [applyCurrent, applyLocalHold, clearQRRefreshWait, setQrFromServer, showOperationError]);

  const refreshWeight = useCallback(async () => {
    try {
      const next = await fetchOutboundWeight();
      const stable = next.available && next.stable;
      const waiting = next.available && !next.stable;
      const nextText = formatOutboundWeight(next.weightMilliTonne);
      setReading(next);
      setLiveWeightText(nextText);
      liveWeightTextRef.current = nextText;

      if (!weightLockedRef.current) {
        setWeightText(nextText);
        setReadingState(stable ? 'ok' : waiting ? 'warn' : 'bad');
        setReadingHint(
          qrRefreshPendingRef.current
            ? stable
              ? '读数已稳定，正在刷新二维码'
              : '正在重新读取地磅，请保持停稳'
            : stable
              ? '读数稳定 · 可用'
              : waiting
                ? '读数可用 · 等待稳定'
                : next.message || '读数不可用',
        );
      }

      if (qrRefreshPendingRef.current && !qrRefreshCommittingRef.current && stable) {
        void commitQRRefresh();
      }
    } catch {
      setReading((prev) => (prev ? { ...prev, available: false } : null));
      if (!weightLockedRef.current) {
        setReadingState('bad');
        setReadingHint('地磅服务连接失败');
      }
    }
  }, [commitQRRefresh]);

  const refreshCurrent = useCallback(async () => {
    try {
      const value = await fetchOutboundCurrent();
      applyAdmission(value.admission);
      applyHold(value.hold);
      applyCurrent(value.current);
    } catch {
      // 轮询失败不打断界面，下一次轮询继续
    }
  }, [applyAdmission, applyCurrent, applyHold]);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    setBusy(false);
    try {
      const next = await fetchOutboundProfile();
      setProfile(next);
      applyAdmission(next.admission);
      applyHold(next.hold);
      applyCurrent(next.current);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [applyAdmission, applyCurrent, applyHold]);

  useEffect(() => {
    fetchOutboundProfile()
      .then((next) => {
        setProfile(next);
        applyAdmission(next.admission);
        applyHold(next.hold);
        applyCurrent(next.current);
      })
      .catch((err) => {
        setError(normalizeApiError(err).message);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [applyAdmission, applyCurrent, applyHold]);

  const shouldPollWeigh =
    isFocused && appActive && tab === 'weigh' && !loading && !error;

  // 1s 地磅读数轮询 & 2s 当前状态轮询
  useEffect(() => {
    if (!shouldPollWeigh) return;
    const pollWeight = () => {
      void refreshWeight();
    };
    const initial = setTimeout(pollWeight, 0);
    const weightTimer = setInterval(pollWeight, 1000);
    const currentTimer = setInterval(() => {
      void refreshCurrent();
    }, 2000);
    return () => {
      clearTimeout(initial);
      clearInterval(weightTimer);
      clearInterval(currentTimer);
    };
  }, [shouldPollWeigh, refreshWeight, refreshCurrent]);

  // 1s 租约倒计时
  useEffect(() => {
    if (!shouldPollWeigh || !hold || !hold.active) return;
    const tick = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - holdBaseRef.current.at) / 1000));
      const { text } = formatHoldCountdown(
        hold,
        elapsed,
        holdBaseRef.current.remaining,
        holdBaseRef.current.claimElapsed,
      );
      setHoldText(text);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [shouldPollWeigh, hold]);

  // 1s 二维码过期倒计时监听
  useEffect(() => {
    if (!shouldPollWeigh || !qr?.expiresAt) return;
    const expiresMs = new Date(qr.expiresAt).getTime();
    if (!Number.isFinite(expiresMs)) return;

    const update = () => {
      const remaining = expiresMs - Date.now();
      const expired = remaining <= 0;
      const expiring = !expired && remaining <= 2 * 60 * 1000;
      setQrExpired((prev) => {
        if (expired && !prev) {
          void refreshCurrent();
        }
        return expired;
      });
      setQrExpiring(expiring);
    };

    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [shouldPollWeigh, qr?.expiresAt, refreshCurrent]);

  // 完成态内嵌打印状态轮询（历史弹窗打开时不重复轮询）
  const completionWeighingId =
    current?.status === 'completed' ? current.id : 0;
  const shouldPollCompletionPrint =
    shouldPollWeigh &&
    completionWeighingId > 0 &&
    !(printDialog.visible && printDialog.context === 'history');

  useEffect(() => {
    if (!completionWeighingId || !shouldPollCompletionPrint) return;

    let cancelled = false;
    const poll = () => {
      fetchOutboundPrintStatus(completionWeighingId, 'completion')
        .then((next) => {
          if (!cancelled) {
            setCompletionPrintStatus(next);
            setCompletionPrintError('');
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setCompletionPrintError(normalizeApiError(err).message);
          }
        });
    };
    const initial = setTimeout(poll, 0);
    const timer = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [completionWeighingId, shouldPollCompletionPrint]);

  const startQRRefresh = () => {
    if (busy) return;
    if (!current || (current.status !== 'first_qr_ready' && current.status !== 'second_qr_ready')) {
      return;
    }
    clearQRRefreshWait();
    qrRefreshPendingRef.current = true;
    qrRefreshTimeoutRef.current = setTimeout(() => {
      qrRefreshTimeoutRef.current = null;
      if (qrRefreshCommittingRef.current) return;
      clearQRRefreshWait();
      setBusy(false);
      setNoticeBanner('地磅读数未稳定，请重试');
    }, 15000);

    setBusy(true);
    setWeightLocked(false);
    setWeightText(liveWeightText);
    setReadingState('warn');
    setReadingHint('正在重新读取地磅，请保持停稳');
    void refreshWeight();
  };

  const handleRequestFirst = () => {
    if (busy) {
      setNoticeBanner('正在处理，请稍候');
      return;
    }
    if (!admitted) {
      setNoticeBanner('请先扫描称重二维码');
      return;
    }
    if (hold && hold.active && !hold.mine) {
      setNoticeBanner(holdText || '称重台使用中');
      return;
    }
    if (!reading || !reading.available || !reading.stable) {
      const hint = !reading
        ? '地磅读数不可用'
        : !reading.available
          ? reading.message || '地磅读数不可用'
          : '读数尚未稳定，请稍候';
      setNoticeBanner(hint);
      void refreshWeight();
      return;
    }
    setConfirmKind('first');
  };

  const handleRequestSecond = () => {
    if (busy || !current || current.status !== 'first_recorded') return;
    if (hold && hold.active && !hold.mine) {
      setNoticeBanner(holdText || '称重台使用中');
      return;
    }
    if (!reading || !reading.available || !reading.stable) {
      const hint = !reading
        ? '地磅读数不可用'
        : !reading.available
          ? reading.message || '地磅读数不可用'
          : '读数尚未稳定，请稍候';
      setNoticeBanner(hint);
      void refreshWeight();
      return;
    }
    setConfirmKind('second');
  };

  const handleConfirmAction = async () => {
    if (!confirmKind || confirmLoading) return;
    setConfirmLoading(true);
    try {
      if (confirmKind === 'first') {
        setBusy(true);
        const next = await createFirstWeighQR();
        setBusy(false);
        setAdmitted(false);
        admittedRef.current = false;
        applyCurrent(next);
        if (next.qr) {
          applyLocalHold('first', next.qr.expiresAt, next.plate);
          setQrFromServer(next.qr, 'first', next.id);
          setNoticeBanner('首磅二维码已生成，请让厂端扫码');
        }
        void refreshWeight();
      } else if (confirmKind === 'second') {
        setBusy(true);
        const next = await createSecondWeighQR();
        setBusy(false);
        setAdmitted(false);
        admittedRef.current = false;
        applyCurrent(next);
        if (next.qr) {
          applyLocalHold('second', next.qr.expiresAt, next.plate);
          setQrFromServer(next.qr, 'second', next.id);
          setNoticeBanner('回磅二维码已生成，请让厂端扫码');
        }
        void refreshWeight();
      } else if (confirmKind === 'cancelHold') {
        setBusy(true);
        await cancelPendingWeighing();
        applyHold(null);
        setBusy(false);
        setQr(null);
        setAdmitted(false);
        admittedRef.current = false;
        setWeightLocked(false);
        setNoticeBanner('已释放称重台，请重新扫描称重二维码');
        void refreshCurrent();
        void refreshWeight();
      }
      setConfirmKind(null);
    } catch (err) {
      setBusy(false);
      setConfirmKind(null);
      showOperationError('操作未完成', normalizeApiError(err).message);
      void refreshCurrent();
    } finally {
      setConfirmLoading(false);
    }
  };

  const handleFinishCompleted = () => {
    if (current) {
      ignoredCurrentIdRef.current = current.id;
    }
    lastStatusRef.current = '';
    setCurrent(null);
    setQr(null);
    setQrExpired(false);
    setQrExpiring(false);
    setCompletionPrintStatus(null);
    setCompletionPrintError('');
    setNoticeBanner('');
    void refreshWeight();
  };

  const admissionVisible = shouldShowAdmission({
    admitted,
    qr,
    hold,
    current,
  });
  const admissionStage = getAdmissionStage(current);

  const printDisplay = completionPrintStatus
    ? derivePrintDisplay(completionPrintStatus)
    : null;

  const confirmDialogProps = useMemo(() => {
    if (confirmKind === 'first') {
      return {
        title: '确认首磅（皮重）',
        description: `当前重量 ${weightText} 吨，确认后生成首磅二维码，由厂端扫码采集并生成待回磅任务。`,
        confirmLabel: '确认',
        destructive: false,
      };
    }
    if (confirmKind === 'second') {
      const tare = current?.firstWeightMilliTonne ?? 0;
      const gross = reading?.weightMilliTonne ?? 0;
      const net = gross > tare ? formatOutboundWeight(gross - tare) : '0.000';
      return {
        title: '确认回磅（毛重）',
        description: `首磅皮重 ${formatOutboundWeight(tare)} 吨，当前毛重 ${weightText} 吨，预计净重 ${net} 吨。确认后生成回磅二维码，由厂端扫码采集并出单。`,
        confirmLabel: '确认',
        destructive: false,
      };
    }
    if (confirmKind === 'cancelHold') {
      return {
        title: '取消称重台占用',
        description: '取消后本次二维码立即失效，需要重新扫描称重二维码后才能再次称重。',
        confirmLabel: '取消占用',
        destructive: true,
      };
    }
    return {
      title: '',
      description: '',
      confirmLabel: '确定',
      destructive: false,
    };
  }, [confirmKind, weightText, current?.firstWeightMilliTonne, reading?.weightMilliTonne]);

  const readingStatusBadge = useMemo(() => {
    if (readingState === 'locked') return { label: readingHint, tone: 'info' as const };
    if (readingState === 'ok') return { label: readingHint, tone: 'success' as const };
    if (readingState === 'warn') return { label: readingHint, tone: 'warning' as const };
    return { label: readingHint, tone: 'danger' as const };
  }, [readingState, readingHint]);

  const hasPendingQr = Boolean(qr && !qrExpired);
  const hasActiveWeighing = Boolean(current && !TERMINAL_STATUSES.has(current.status));
  const noticeWarning = /过期|终止|失败|未完成|不可用/.test(noticeBanner);

  return (
    <ScreenScaffold
      banner={isOffline ? <OfflineBanner /> : null}
      contentClassName="pb-0"
      footer={
        <View style={{ paddingBottom: Math.max(insets.bottom - 12, 0) }}>
          <OutboundTabBar items={outboundTabs} activeKey={tab} onChange={setTab} />
        </View>
      }
    >
      <PageHeader
        title={tab === 'history' ? '过磅历史' : tab === 'profile' ? '我的' : '酒糟过磅'}
        subtitle={
          tab === 'profile'
            ? '账号与运行信息'
            : profile
              ? `${profile.siteName || profile.siteCode}${profile.scaleCode ? ` · ${profile.scaleCode}` : ''}`
              : '自助扫码过磅与打单'
        }
        onBack={!isDriverOnly ? () => router.back() : undefined}
      />

      {tab === 'history' ? (
        <HistoryTab
          onOpenPrint={(weighingId) =>
            setPrintDialog({ visible: true, weighingId, context: 'history' })
          }
        />
      ) : tab === 'profile' && isDriverOnly ? (
        <ProfileTab
          profile={profile}
          hasActiveWeighing={hasActiveWeighing}
          hasPendingQr={hasPendingQr}
        />
      ) : loading ? (
        <LoadingState message="正在加载出库信息..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadProfile()} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="gap-4 pb-6"
          showsVerticalScrollIndicator={false}
        >
          {/* 司机与车牌身份条 */}
          <View className="flex-row items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
            <View className="flex-1 flex-row items-center gap-2">
              <User size={16} color={colors.brandText} />
              <Text variant="body-strong" numberOfLines={1} className="flex-1">
                {profile?.partyName || '—'}
              </Text>
            </View>
            <View className="h-4 w-px bg-border" />
            <View className="flex-row items-center gap-1.5">
              <Truck size={16} color={colors.foregroundSecondary} />
              <Text variant="body-strong" tabular>
                {profile?.plate || '—'}
              </Text>
            </View>
          </View>

          {/* 实时地磅读数卡（完成态与入场二维码态隐藏） */}
          {!(current && current.status === 'completed') && !admissionVisible ? (
            <View className="rounded-2xl border border-border bg-surface p-5">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-row items-center gap-2">
                  <Scale size={18} color={colors.brandText} />
                  <Text variant="body-sm" tone="secondary">
                    {weightLocked ? '地磅读数已锁定' : '当前地磅读数'}
                  </Text>
                </View>
                {reading?.mock ? <StatusBadge label="模拟" tone="warning" /> : null}
              </View>

              <View className="mt-3 flex-row items-baseline gap-1.5">
                <Text variant="display" tabular className="font-bold">
                  {weightLocked || reading ? weightText : '--.---'}
                </Text>
                <Text variant="body" tone="secondary">
                  吨
                </Text>
              </View>

              <View className="mt-3">
                <StatusBadge
                  label={readingStatusBadge.label}
                  tone={readingStatusBadge.tone}
                />
              </View>
            </View>
          ) : null}

          {/* 主状态卡片 */}
          {current && current.status === 'completed' ? (
            <View className="gap-4">
              <View className="rounded-2xl border border-success-border bg-surface p-5">
                <View className="flex-row items-center gap-2">
                  <CheckCircle2 size={20} color={colors.success} />
                  <Text variant="title-sm" className="font-semibold">
                    厂端已出单
                  </Text>
                </View>

                <View className="mt-4 flex-row items-baseline justify-between">
                  <Text variant="body-sm" tone="secondary">
                    净重
                  </Text>
                  <View className="flex-row items-baseline gap-1">
                    <Text variant="display" tabular className="font-bold text-brand-text">
                      {formatOutboundWeight(current.netMilliTonne)}
                    </Text>
                    <Text variant="body" tone="secondary">
                      吨
                    </Text>
                  </View>
                </View>

                <Separator className="my-4" />

                <View className="gap-2.5">
                  <View className="flex-row justify-between">
                    <Text variant="body-sm" tone="secondary">
                      正式磅单号
                    </Text>
                    <Text variant="body-sm" tabular className="font-medium">
                      {current.ticketNo || '待同步'}
                    </Text>
                  </View>
                  <View className="flex-row justify-between">
                    <Text variant="body-sm" tone="secondary">
                      {current.source === 'mobile_direct' ? '首磅毛重' : '首磅皮重'}
                    </Text>
                    <Text variant="body-sm" tabular className="font-medium">
                      {formatOutboundWeight(current.firstWeightMilliTonne)} 吨
                    </Text>
                  </View>
                  <View className="flex-row justify-between">
                    <Text variant="body-sm" tone="secondary">
                      {current.source === 'mobile_direct' ? '回磅皮重' : '回磅毛重'}
                    </Text>
                    <Text variant="body-sm" tabular className="font-medium">
                      {formatOutboundWeight(current.secondWeightMilliTonne)} 吨
                    </Text>
                  </View>
                </View>

                {current.message ? (
                  <Text variant="caption" tone="secondary" className="mt-3">
                    {current.message}
                  </Text>
                ) : null}
              </View>

              {/* 打印状态摘要卡 */}
              <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
                <View className="flex-row items-center justify-between">
                  <View className="flex-row items-center gap-2">
                    <Printer size={18} color={colors.foregroundSecondary} />
                    <Text variant="body-strong">打印状态</Text>
                  </View>
                  <StatusBadge
                    label={printDisplay?.statusLabel ?? '未查询'}
                    tone={printDisplay?.statusTone ?? 'neutral'}
                  />
                </View>
                {completionPrintError ? (
                  <Text variant="caption" tone="danger">
                    {completionPrintError}
                  </Text>
                ) : null}
                <Button
                  variant="secondary"
                  onPress={() =>
                    setPrintDialog({
                      visible: true,
                      weighingId: current.id,
                      context: 'completion',
                    })
                  }
                >
                  <View className="flex-row items-center gap-2">
                    <Printer size={16} color={colors.foreground} />
                    <Text variant="body" className="font-semibold">
                      {printDisplay?.actionLabel ?? '打印单据'}
                    </Text>
                  </View>
                </Button>
              </View>

              <Button label="结束并返回" onPress={handleFinishCompleted} />
            </View>
          ) : qr ? (
            <View className="items-center gap-4 rounded-2xl border border-border bg-surface p-5">
              <View className="w-full flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <QrCode size={18} color={colors.brandText} />
                  <Text variant="title-sm" className="font-semibold">
                    {qr.action === 'first' ? '首磅二维码' : '回磅二维码'}
                  </Text>
                </View>
                {qrExpiring && !qrExpired ? (
                  <StatusBadge label="即将过期" tone="warning" />
                ) : null}
              </View>

              <QrCodeBox
                uri={buildHandoffQrImageUrl(qr.value)}
                expired={qrExpired}
                expiring={qrExpiring}
                busy={busy}
                onPressRefresh={startQRRefresh}
              />

              <View className="flex-row items-center gap-1.5">
                <Clock size={14} color={colors.foregroundSecondary} />
                <Text variant="caption" tone={qrExpired ? 'danger' : 'secondary'} tabular>
                  有效期至 {formatFullTime(qr.expiresAt)}
                </Text>
              </View>

              {hold && hold.mine && !qrExpired ? (
                <View className="w-full flex-row items-center justify-between rounded-xl border border-border bg-surface-secondary px-3.5 py-2.5">
                  <Text variant="caption" tone="secondary" tabular>
                    {holdText}
                  </Text>
                  <Pressable onPress={() => setConfirmKind('cancelHold')} hitSlop={8}>
                    <Text variant="caption" tone="danger" className="font-medium">
                      取消占用
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {qrExpired ? (
                <Button
                  label={busy ? '正在刷新…' : '刷新二维码'}
                  loading={busy}
                  onPress={startQRRefresh}
                  className="w-full"
                />
              ) : null}
            </View>
          ) : hold && hold.active && !hold.mine ? (
            <View className="items-center gap-3 rounded-2xl border border-warning-border bg-warning-subtle p-5">
              <Clock size={28} color={colors.warning} />
              <Text variant="title-sm" className="font-semibold">
                称重台使用中
              </Text>
              <Text variant="body-strong" tone="warning" tabular>
                {holdText}
              </Text>
              <Text variant="body-sm" tone="secondary" className="text-center">
                {hold.plate || '其他车辆'} 正在
                {hold.action === 'second' ? '回磅' : '首磅'}
                ，请等待对方完成或到期释放。
              </Text>
            </View>
          ) : hold &&
            hold.active &&
            hold.mine &&
            current &&
            (current.status === 'first_qr_ready' || current.status === 'second_qr_ready') ? (
            <View className="gap-3 rounded-2xl border border-border bg-surface p-5">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={20} color={colors.warning} />
                <Text variant="title-sm" className="font-semibold">
                  称重台已占用
                </Text>
              </View>
              <Text variant="body-strong" tone="warning" tabular>
                {holdText}
              </Text>
              <Text variant="body-sm" tone="secondary">
                重新打开页面后需刷新二维码；锁定重量和到期时间不会改变。
              </Text>
              <Button
                label={busy ? '正在重新读取地磅…' : '刷新二维码'}
                loading={busy}
                onPress={startQRRefresh}
              />
              <Button
                label="取消占用"
                variant="ghost"
                onPress={() => setConfirmKind('cancelHold')}
              />
            </View>
          ) : current &&
            (current.status === 'first_scanning' || current.status === 'second_scanning') ? (
            <View className="items-center gap-3 rounded-2xl border border-border bg-surface p-6">
              <ActivityIndicator size="large" color={colors.brand} />
              <Text variant="title-sm" className="font-semibold">
                {getWeighingStatusLabel(current.status)}
              </Text>
              <Text variant="body-sm" tone="secondary" className="text-center">
                厂端正在采集重量和抓拍，请保持车辆停稳。
              </Text>
              {current.message ? (
                <Text variant="caption" tone="secondary">
                  {current.message}
                </Text>
              ) : null}
            </View>
          ) : admissionVisible ? (
            <View className="items-center gap-4 rounded-2xl border border-border bg-surface p-5">
              <View className="w-full flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <QrCode size={18} color={colors.brandText} />
                  <Text variant="title-sm" className="font-semibold">
                    称重二维码
                  </Text>
                </View>
                <StatusBadge
                  label={`下一步：${admissionStage === 'second' ? '回磅' : '首磅'}`}
                  tone={admissionStage === 'second' ? 'info' : 'brand'}
                />
              </View>

              <QrCodeBox
                uri={
                  admission?.qrValue ? buildHandoffQrImageUrl(admission.qrValue) : ''
                }
              />

              <Text variant="body-sm" tone="secondary" className="text-center">
                {admissionStage === 'second'
                  ? '请将此码对准厂端扫码器，扫码后生成回磅二维码'
                  : '请将此码对准厂端扫码器，扫码后生成首磅二维码'}
              </Text>
            </View>
          ) : current && current.status === 'first_recorded' ? (
            <View className="gap-3 rounded-2xl border border-border bg-surface p-5">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={20} color={colors.success} />
                <Text variant="title-sm" className="font-semibold">
                  首磅已确认
                </Text>
              </View>

              <View className="flex-row items-center justify-between rounded-xl border border-border bg-surface-secondary px-4 py-3">
                <Text variant="body-sm" tone="secondary">
                  {current.source === 'mobile_direct' ? '首磅毛重' : '首磅皮重'}
                </Text>
                <View className="flex-row items-baseline gap-1">
                  <Text variant="title" tabular className="font-bold text-brand-text">
                    {formatOutboundWeight(current.firstWeightMilliTonne)}
                  </Text>
                  <Text variant="body-sm" tone="secondary">
                    吨
                  </Text>
                </View>
              </View>

              <Text variant="body-sm" tone="secondary">
                首磅重量已锁定，请装货后点击“回磅”生成回磅二维码。
              </Text>
              {current.expiresAt ? (
                <Text variant="caption" tone="secondary">
                  回磅有效期至 {formatFullTime(current.expiresAt)}
                </Text>
              ) : null}
              <Button label="回磅" loading={busy} onPress={handleRequestSecond} />
            </View>
          ) : current &&
            (current.status === 'first_qr_ready' || current.status === 'second_qr_ready') ? (
            <View className="gap-3 rounded-2xl border border-border bg-surface p-5">
              {current.message ? (
                <Text variant="body-sm" tone="secondary">
                  {current.message}
                </Text>
              ) : null}
              <Button
                label={
                  busy
                    ? '正在重新读取地磅…'
                    : current.status === 'first_qr_ready'
                      ? '生成首磅二维码'
                      : '生成回磅二维码'
                }
                loading={busy}
                onPress={startQRRefresh}
              />
            </View>
          ) : (
            <View className="gap-3 rounded-2xl border border-border bg-surface p-5">
              <Text variant="title-sm" className="font-semibold">
                开始首磅
              </Text>
              <Text variant="body-sm" tone="secondary">
                已扫码 · 空车停稳后生成首磅二维码
              </Text>
              <Button label="首磅" loading={busy} onPress={handleRequestFirst} />
            </View>
          )}
        </ScrollView>
      )}

      {/* 提示消息统一改为弹窗，避免占用司机/车牌下方的页面空间。 */}
      <Modal
        visible={Boolean(noticeBanner)}
        transparent
        animationType="fade"
        onRequestClose={() => setNoticeBanner('')}
      >
        <View className="flex-1 items-center justify-center bg-black/50 px-5">
          <View
            className={cn(
              'w-full max-w-form rounded-2xl border bg-surface-elevated p-5',
              noticeWarning ? 'border-warning-border' : 'border-info-border',
            )}
          >
            <Text variant="title-sm" className="font-semibold">
              {noticeWarning ? '提示' : '通知'}
            </Text>
            <Text
              variant="body-sm"
              tone={noticeWarning ? 'warning' : 'secondary'}
              className="mt-2"
            >
              {noticeBanner}
            </Text>
            <Button
              label="知道了"
              className="mt-5"
              onPress={() => setNoticeBanner('')}
            />
          </View>
        </View>
      </Modal>

      <PrintDialog
        visible={printDialog.visible}
        weighingId={printDialog.weighingId}
        context={printDialog.context}
        onClose={() =>
          setPrintDialog((prev) => ({ ...prev, visible: false }))
        }
      />

      <ConfirmDialog
        visible={confirmKind !== null}
        title={confirmDialogProps.title}
        description={confirmDialogProps.description}
        confirmLabel={confirmDialogProps.confirmLabel}
        destructive={confirmDialogProps.destructive}
        loading={confirmLoading}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmKind(null)}
      />
    </ScreenScaffold>
  );
}
