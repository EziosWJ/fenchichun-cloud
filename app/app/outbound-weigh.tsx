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
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Lock,
  Printer,
  QrCode,
  Scale,
  Truck,
  User,
  UserRound,
} from 'lucide-react-native';
import { isDriverWeb } from '@/config/deploy';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text, cn } from '@/components/ui';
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
  fetchOutboundPlateCandidates,
  fetchOutboundPrintStatus,
  fetchOutboundProfile,
  fetchOutboundWeight,
} from '@/features/outbound-weigh/api';
import { HistoryTab } from '@/features/outbound-weigh/HistoryTab';
import { PlateSelectorSheet } from '@/features/outbound-weigh/PlateSelectorSheet';
import { PrintDialog } from '@/features/outbound-weigh/PrintDialog';
import { ProfileTab } from '@/features/outbound-weigh/ProfileTab';
import { QrCodeBox } from '@/features/outbound-weigh/QrCodeBox';
import {
  formatPlateDisplay,
  normalizePlate,
  pickInitialPlate,
  validatePlate,
} from '@/features/outbound-weigh/plate';
import type {
  OutboundAdmission,
  OutboundHold,
  OutboundPrintStatus,
  OutboundProfile,
  OutboundQr,
  OutboundTab,
  OutboundWeighing,
  PlateCandidate,
  PlateSource,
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
  getWeighStepIndex,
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

  // 动态车牌选择与地磅识别候选
  const [selectedPlate, setSelectedPlate] = useState('');
  const [plateSource, setPlateSource] = useState<PlateSource>('manual');
  const [plateSheetVisible, setPlateSheetVisible] = useState(false);
  const [plateCandidates, setPlateCandidates] = useState<PlateCandidate[]>([]);
  const [plateCandidatesAvailable, setPlateCandidatesAvailable] = useState(false);
  const [plateCandidatesMessage, setPlateCandidatesMessage] = useState('');
  const [recentPlates, setRecentPlates] = useState<string[]>([]);
  const [defaultPlate, setDefaultPlate] = useState('');
  const [refreshingCandidates, setRefreshingCandidates] = useState(false);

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

  // 取消占用二次确认弹窗（仅保留高风险操作确认）
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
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
  const selectedPlateRef = useRef('');
  const plateSourceRef = useRef<PlateSource>('manual');
  const userTouchedPlateRef = useRef(false);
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
    selectedPlateRef.current = selectedPlate;
  }, [selectedPlate]);
  useEffect(() => {
    plateSourceRef.current = plateSource;
  }, [plateSource]);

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
      setNoticeBanner(isSecond ? '核验成功，请点击下方大按钮生成回磅码' : '核验成功，请停稳后点击下方大按钮生成首磅码');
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
          setNoticeBanner('皮重已记好，装完酒糟后再回来过磅');
        } else if (next.status === 'first_scanning') {
          setNoticeBanner('正在称重拍照，请停稳别动');
        } else if (next.status === 'second_scanning') {
          setNoticeBanner('正在回磅出单，请停稳别动');
        } else if (next.status === 'completed') {
          setNoticeBanner('过磅完成，厂端已出单');
        } else if (next.status === 'terminated') {
          setNoticeBanner('本次过磅已被厂端终止');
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
        action === 'first'
          ? await createFirstWeighQR(selectedPlateRef.current || cur.plate)
          : await createSecondWeighQR();
      clearQRRefreshWait();
      setBusy(false);
      setAdmitted(false);
      admittedRef.current = false;
      applyCurrent(value);
      if (value.qr) {
        applyLocalHold(action, value.qr.expiresAt, value.plate);
        setQrFromServer(value.qr, action, value.id);
        setNoticeBanner('称重码已更新，请对准扫码器');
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
              ? '读数已稳，正在更新称重码'
              : '正在重新测重，请保持停稳'
            : stable
              ? '已停稳 · 可以操作'
              : waiting
                ? '重量还在晃动 · 请停稳'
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

  const refreshPlateCandidates = useCallback(async (manualRefresh = false) => {
    if (manualRefresh) {
      setRefreshingCandidates(true);
    }
    try {
      const res = await fetchOutboundPlateCandidates();
      setPlateCandidates(res.items ?? []);
      setPlateCandidatesAvailable(res.available);
      setPlateCandidatesMessage(res.message || '');
      setRecentPlates(res.recentPlates ?? []);
      setDefaultPlate(res.defaultPlate || '');

      const cur = currentRef.current;
      const inFirstFlow = !cur || TERMINAL_STATUSES.has(cur.status);
      if (inFirstFlow && !userTouchedPlateRef.current) {
        const picked = pickInitialPlate({
          manualPlate: '',
          manualSource: 'manual',
          scaleCandidatePlates: (res.items ?? []).map((item) => item.plate),
          defaultPlate: res.defaultPlate,
          recentPlates: res.recentPlates,
        });
        if (picked.plate && picked.plate !== selectedPlateRef.current) {
          setSelectedPlate(picked.plate);
          setPlateSource(picked.source);
          selectedPlateRef.current = picked.plate;
          plateSourceRef.current = picked.source;
        }
      }
    } catch {
      // 识别候选拉取失败不打断过磅主流程
    } finally {
      if (manualRefresh) {
        setRefreshingCandidates(false);
      }
    }
  }, []);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    setBusy(false);
    try {
      const next = await fetchOutboundProfile();
      setProfile(next);
      if (next.plate) {
        setDefaultPlate(normalizePlate(next.plate));
      }
      if (next.current && !TERMINAL_STATUSES.has(next.current.status)) {
        const lockedPlate = normalizePlate(next.current.plate);
        if (lockedPlate) {
          setSelectedPlate(lockedPlate);
          setPlateSource('locked');
          selectedPlateRef.current = lockedPlate;
          plateSourceRef.current = 'locked';
        }
      } else if (!userTouchedPlateRef.current && next.plate) {
        const fallback = normalizePlate(next.plate);
        setSelectedPlate(fallback);
        setPlateSource('default');
        selectedPlateRef.current = fallback;
        plateSourceRef.current = 'default';
      }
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
    let cancelled = false;
    fetchOutboundProfile()
      .then((next) => {
        if (cancelled) return;
        setProfile(next);
        if (next.plate) {
          setDefaultPlate(normalizePlate(next.plate));
        }
        if (next.current && !TERMINAL_STATUSES.has(next.current.status)) {
          const lockedPlate = normalizePlate(next.current.plate);
          if (lockedPlate) {
            setSelectedPlate(lockedPlate);
            setPlateSource('locked');
            selectedPlateRef.current = lockedPlate;
            plateSourceRef.current = 'locked';
          }
        } else if (!userTouchedPlateRef.current && next.plate) {
          const fallback = normalizePlate(next.plate);
          setSelectedPlate(fallback);
          setPlateSource('default');
          selectedPlateRef.current = fallback;
          plateSourceRef.current = 'default';
        }
        applyAdmission(next.admission);
        applyHold(next.hold);
        applyCurrent(next.current);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(normalizeApiError(err).message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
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

  const plateLockedByFlow = Boolean(
    current &&
      (current.status === 'first_scanning' ||
        current.status === 'first_recorded' ||
        current.status === 'second_qr_ready' ||
        current.status === 'second_scanning'),
  );

  // 首磅未锁定时每 3s 轮询地磅车牌识别候选
  useEffect(() => {
    if (!shouldPollWeigh || plateLockedByFlow || current?.status === 'completed') return;
    const initial = setTimeout(() => {
      void refreshPlateCandidates(false);
    }, 0);
    const timer = setInterval(() => {
      void refreshPlateCandidates(false);
    }, 3000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [shouldPollWeigh, plateLockedByFlow, current?.status, refreshPlateCandidates]);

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

  const startQRRefresh = (overridePlate?: string) => {
    if (busy) return;
    if (!current || (current.status !== 'first_qr_ready' && current.status !== 'second_qr_ready')) {
      return;
    }
    if (overridePlate) {
      const normalized = normalizePlate(overridePlate);
      setSelectedPlate(normalized);
      selectedPlateRef.current = normalized;
    }
    clearQRRefreshWait();
    qrRefreshPendingRef.current = true;
    qrRefreshTimeoutRef.current = setTimeout(() => {
      qrRefreshTimeoutRef.current = null;
      if (qrRefreshCommittingRef.current) return;
      clearQRRefreshWait();
      setBusy(false);
      setNoticeBanner('地磅读数还没稳，请停稳后重试');
    }, 15000);

    setBusy(true);
    setWeightLocked(false);
    setWeightText(liveWeightText);
    setReadingState('warn');
    setReadingHint('正在重新测重，请保持停稳');
    void refreshWeight();
  };

  const handleSelectPlate = (plate: string, source: PlateSource) => {
    const normalized = normalizePlate(plate);
    userTouchedPlateRef.current = true;
    setSelectedPlate(normalized);
    setPlateSource(source);
    selectedPlateRef.current = normalized;
    plateSourceRef.current = source;

    // 若已在首磅二维码待扫状态，原地修改车牌并刷新二维码（绝不释放称重台占用）
    if (current?.status === 'first_qr_ready') {
      startQRRefresh(normalized);
    }
  };

  const handleRequestFirst = async () => {
    if (busy) {
      setNoticeBanner('正在处理，请稍候');
      return;
    }
    const plateCheck = validatePlate(selectedPlateRef.current);
    if (!plateCheck.valid) {
      setNoticeBanner(plateCheck.message || '请先选择或输入车牌号');
      setPlateSheetVisible(true);
      return;
    }
    if (!admitted) {
      setNoticeBanner('请先让扫码器扫第 1 步的身份核验码');
      return;
    }
    if (hold && hold.active && !hold.mine) {
      setNoticeBanner(holdText || '前面有车正在过磅，请稍等');
      return;
    }
    if (!reading || !reading.available || !reading.stable) {
      const hint = !reading
        ? '地磅读数不可用'
        : !reading.available
          ? reading.message || '地磅读数不可用'
          : '重量还在晃动，请把车停稳';
      setNoticeBanner(hint);
      void refreshWeight();
      return;
    }

    setBusy(true);
    try {
      const next = await createFirstWeighQR(plateCheck.plate);
      setBusy(false);
      setAdmitted(false);
      admittedRef.current = false;
      applyCurrent(next);
      if (next.qr) {
        applyLocalHold('first', next.qr.expiresAt, next.plate);
        setQrFromServer(next.qr, 'first', next.id);
        setNoticeBanner('首磅码已生成，请对准扫码器');
      }
      void refreshWeight();
    } catch (err) {
      setBusy(false);
      showOperationError('生成首磅码失败', normalizeApiError(err).message);
      void refreshCurrent();
    }
  };

  const handleRequestSecond = async () => {
    if (busy || !current || current.status !== 'first_recorded') return;
    if (hold && hold.active && !hold.mine) {
      setNoticeBanner(holdText || '前面有车正在过磅，请稍等');
      return;
    }
    if (!reading || !reading.available || !reading.stable) {
      const hint = !reading
        ? '地磅读数不可用'
        : !reading.available
          ? reading.message || '地磅读数不可用'
          : '重量还在晃动，请把车停稳';
      setNoticeBanner(hint);
      void refreshWeight();
      return;
    }

    setBusy(true);
    try {
      const next = await createSecondWeighQR();
      setBusy(false);
      setAdmitted(false);
      admittedRef.current = false;
      applyCurrent(next);
      if (next.qr) {
        applyLocalHold('second', next.qr.expiresAt, next.plate);
        setQrFromServer(next.qr, 'second', next.id);
        setNoticeBanner('回磅码已生成，请对准扫码器');
      }
      void refreshWeight();
    } catch (err) {
      setBusy(false);
      showOperationError('生成回磅码失败', normalizeApiError(err).message);
      void refreshCurrent();
    }
  };

  const handleConfirmCancelHold = async () => {
    if (confirmLoading) return;
    setConfirmLoading(true);
    try {
      setBusy(true);
      await cancelPendingWeighing();
      applyHold(null);
      setBusy(false);
      setQr(null);
      setAdmitted(false);
      admittedRef.current = false;
      setWeightLocked(false);
      setNoticeBanner('已取消本次过磅，需要时请重新扫身份核验码');
      setConfirmCancelOpen(false);
      void refreshCurrent();
      void refreshWeight();
    } catch (err) {
      setBusy(false);
      setConfirmCancelOpen(false);
      showOperationError('取消失败', normalizeApiError(err).message);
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
    userTouchedPlateRef.current = false;
    setCurrent(null);
    setQr(null);
    setQrExpired(false);
    setQrExpiring(false);
    setCompletionPrintStatus(null);
    setCompletionPrintError('');
    setNoticeBanner('');
    void refreshPlateCandidates(false);
    void refreshWeight();
  };

  const activePlate = useMemo(() => {
    if (current && !TERMINAL_STATUSES.has(current.status) && current.plate) {
      return normalizePlate(current.plate);
    }
    if (current?.status === 'completed' && current.plate) {
      return normalizePlate(current.plate);
    }
    return normalizePlate(selectedPlate);
  }, [current, selectedPlate]);

  const plateCheck = useMemo(() => validatePlate(activePlate), [activePlate]);
  const hasValidPlate = plateCheck.valid;
  const canChangePlate = !plateLockedByFlow && current?.status !== 'completed';
  // mobile_direct 场景先称毛重、回磅称皮重，其余场景先称皮重、回磅称毛重。
  const firstWeighIsGross = current?.source === 'mobile_direct';
  const estimatedNetMilliTonne =
    current?.status === 'first_recorded'
      ? firstWeighIsGross
        ? current.firstWeightMilliTonne - (reading?.weightMilliTonne ?? 0)
        : (reading?.weightMilliTonne ?? 0) - current.firstWeightMilliTonne
      : 0;

  const admissionVisible = shouldShowAdmission({
    admitted,
    qr,
    hold,
    current,
  });
  const admissionStage = getAdmissionStage(current);
  const weighStep = getWeighStepIndex({
    hasPlate: hasValidPlate,
    admitted,
    qr,
    current,
  });

  const printDisplay = completionPrintStatus
    ? derivePrintDisplay(completionPrintStatus)
    : null;

  const readingStatusBadge = useMemo(() => {
    if (readingState === 'locked') return { label: readingHint, tone: 'info' as const };
    if (readingState === 'ok') return { label: readingHint, tone: 'success' as const };
    if (readingState === 'warn') return { label: readingHint, tone: 'warning' as const };
    return { label: readingHint, tone: 'danger' as const };
  }, [readingState, readingHint]);

  const plateSourceLabel = useMemo(() => {
    if (plateLockedByFlow || current?.status === 'completed') return '本趟已锁定';
    if (plateSource === 'scale') return '地磅识别 · 请核对';
    if (plateSource === 'history') return '常用车牌';
    if (plateSource === 'default') return '默认车牌';
    if (hasValidPlate) return '手动录入';
    return '待选车牌';
  }, [plateLockedByFlow, current?.status, plateSource, hasValidPlate]);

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
          {/* 客户名称与车牌号放大双行身份卡 */}
          <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
            <View className="flex-row items-start gap-2.5">
              <View className="mt-0.5">
                <User size={22} color={colors.brandText} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text variant="caption" tone="secondary">
                  客户名称
                </Text>
                <Text variant="title" numberOfLines={2} className="font-bold">
                  {profile?.partyName || '—'}
                </Text>
              </View>
            </View>

            <Separator />

            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 flex-row items-center gap-2.5">
                <Truck size={22} color={colors.brandText} />
                <View className="flex-1 gap-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <View
                      className={cn(
                        'rounded-xl border px-3 py-1',
                        hasValidPlate
                          ? 'border-brand-border bg-brand-subtle'
                          : 'border-warning-border bg-warning-subtle',
                      )}
                    >
                      <Text
                        variant="title-lg"
                        tabular
                        className={cn(
                          'font-bold',
                          hasValidPlate ? 'text-brand-text' : 'text-warning-foreground',
                        )}
                      >
                        {hasValidPlate ? formatPlateDisplay(activePlate) : '未选车牌'}
                      </Text>
                    </View>
                    <StatusBadge
                      label={plateSourceLabel}
                      tone={
                        plateLockedByFlow
                          ? 'info'
                          : plateSource === 'scale'
                            ? 'brand'
                            : hasValidPlate
                              ? 'neutral'
                              : 'warning'
                      }
                    />
                  </View>
                </View>
              </View>

              {canChangePlate ? (
                <Button
                  size="md"
                  variant={hasValidPlate ? 'secondary' : 'primary'}
                  onPress={() => setPlateSheetVisible(true)}
                >
                  <View className="flex-row items-center gap-1.5">
                    <Edit3
                      size={16}
                      color={hasValidPlate ? colors.foreground : colors.brandForeground}
                    />
                    <Text
                      variant="body-strong"
                      tone={hasValidPlate ? 'default' : 'brand-foreground'}
                    >
                      {hasValidPlate ? '换车牌' : '选车牌'}
                    </Text>
                  </View>
                </Button>
              ) : (
                <View className="flex-row items-center gap-1 rounded-xl bg-surface-secondary px-2.5 py-1.5">
                  <Lock size={14} color={colors.foregroundSecondary} />
                  <Text variant="caption" tone="secondary">
                    已锁定
                  </Text>
                </View>
              )}
            </View>

            {canChangePlate && plateCandidates.length > 0 ? (
              <Pressable
                onPress={() => setPlateSheetVisible(true)}
                className="flex-row items-center justify-between rounded-xl border border-brand-border bg-brand-subtle px-3 py-2 active:opacity-80"
              >
                <View className="flex-1 flex-row items-center gap-2">
                  <Camera size={15} color={colors.brandText} />
                  <Text variant="body-sm" tone="brand" className="flex-1 font-medium">
                    地磅识别到 {plateCandidates.slice(0, 2).map((c) => formatPlateDisplay(c.plate)).join('、')}
                  </Text>
                </View>
                <Text variant="body-sm" tone="brand" className="font-semibold">
                  点此切换 ›
                </Text>
              </Pressable>
            ) : null}
          </View>

          {/* 适老化 3 步进度条 */}
          <View className="flex-row items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-3.5 py-2.5">
            {[
              { step: 1, label: '1. 选车牌' },
              { step: 2, label: '2. 扫核验码' },
              { step: 3, label: '3. 扫称重码' },
            ].map((item) => {
              const done = weighStep > item.step;
              const active = weighStep === item.step;
              return (
                <View
                  key={item.step}
                  className={cn(
                    'flex-1 flex-row items-center justify-center gap-1 rounded-xl px-2 py-1.5',
                    active
                      ? 'bg-brand-subtle'
                      : done
                        ? 'bg-success-subtle'
                        : 'bg-surface-secondary',
                  )}
                >
                  {done ? <Check size={14} color={colors.success} /> : null}
                  <Text
                    variant="body-sm"
                    className="font-semibold"
                    tone={active ? 'brand' : done ? 'success' : 'secondary'}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* 实时地磅读数卡（全程常驻，仅完成态隐藏，方便上磅核对停稳） */}
          {!(current && current.status === 'completed') ? (
            <View className="rounded-2xl border border-border bg-surface p-5">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-row items-center gap-2">
                  <Scale size={20} color={colors.brandText} />
                  <Text variant="body-strong" tone="secondary">
                    {weightLocked ? '已锁定重量' : '当前地磅重量'}
                  </Text>
                </View>
                {reading?.mock ? <StatusBadge label="模拟" tone="warning" /> : null}
              </View>

              <View className="mt-2.5 flex-row items-baseline gap-2">
                <Text variant="display" tabular className="font-bold">
                  {weightLocked || reading ? weightText : '--.---'}
                </Text>
                <Text variant="title-sm" tone="secondary">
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

              <Button size="lg" label="完成，返回首页" onPress={handleFinishCompleted} />
            </View>
          ) : qr ? (
            <View className="items-center gap-4 rounded-2xl border-2 border-brand-border bg-surface p-5">
              <View className="w-full flex-row items-center justify-between gap-2">
                <View className="flex-1 flex-row items-center gap-2">
                  <QrCode size={22} color={colors.brandText} />
                  <Text variant="title" className="font-bold">
                    {qr.action === 'first' ? '第 2 步：首磅称重码' : '第 2 步：回磅称重码'}
                  </Text>
                </View>
                {qrExpiring && !qrExpired ? (
                  <StatusBadge label="即将过期" tone="warning" />
                ) : (
                  <StatusBadge label="请对准扫码器" tone="brand" />
                )}
              </View>

              <View className="w-full flex-row items-center justify-between rounded-xl border border-brand-border bg-brand-subtle px-4 py-2.5">
                <Text variant="body-strong" tone="brand" tabular>
                  {formatPlateDisplay(activePlate)} · {weightText} 吨
                </Text>
                {qr.action === 'first' ? (
                  <Pressable onPress={() => setPlateSheetVisible(true)} hitSlop={8}>
                    <Text variant="body-sm" tone="brand" className="font-bold underline">
                      改车牌
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <QrCodeBox
                uri={buildHandoffQrImageUrl(qr.value)}
                expired={qrExpired}
                expiring={qrExpiring}
                busy={busy}
                onPressRefresh={() => startQRRefresh()}
              />

              <Text variant="body" tone="secondary" className="text-center">
                请把此二维码对准扫码器，听到“滴”声后保持车停稳
              </Text>

              <View className="flex-row items-center gap-1.5">
                <Clock size={14} color={colors.foregroundSecondary} />
                <Text variant="body-sm" tone={qrExpired ? 'danger' : 'secondary'} tabular>
                  有效期至 {formatFullTime(qr.expiresAt)}
                </Text>
              </View>

              {hold && hold.mine && !qrExpired ? (
                <View className="w-full gap-2 rounded-xl border border-border bg-surface-secondary px-4 py-3">
                  <Text variant="body-sm" tone="secondary" tabular className="text-center">
                    {holdText}
                  </Text>
                  <Pressable
                    onPress={() => setConfirmCancelOpen(true)}
                    hitSlop={8}
                    className="items-center py-1"
                  >
                    <Text variant="caption" tone="danger" className="font-medium">
                      不称了？取消本次过磅
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {qrExpired ? (
                <Button
                  size="lg"
                  label={busy ? '正在重新生成…' : '重新生成二维码'}
                  loading={busy}
                  onPress={() => startQRRefresh()}
                  className="w-full"
                />
              ) : null}
            </View>
          ) : hold && hold.active && !hold.mine ? (
            <View className="items-center gap-3 rounded-2xl border border-warning-border bg-warning-subtle p-6">
              <Clock size={34} color={colors.warning} />
              <Text variant="title" className="font-bold">
                前面有车正在过磅
              </Text>
              <Text variant="title-sm" tone="warning" tabular className="font-semibold">
                {holdText}
              </Text>
              <Text variant="body" tone="secondary" className="text-center">
                {hold.plate ? formatPlateDisplay(hold.plate) : '其他车辆'} 正在
                {hold.action === 'second' ? '回磅' : '首磅'}
                ，请稍等一会，轮到您会自动提示。
              </Text>
            </View>
          ) : hold &&
            hold.active &&
            hold.mine &&
            current &&
            (current.status === 'first_qr_ready' || current.status === 'second_qr_ready') ? (
            <View className="gap-3.5 rounded-2xl border border-border bg-surface p-5">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={22} color={colors.warning} />
                <Text variant="title-sm" className="font-bold">
                  还有未扫的{current.status === 'first_qr_ready' ? '首磅码' : '回磅码'}
                </Text>
              </View>
              <Text variant="body-strong" tone="warning" tabular>
                {holdText}
              </Text>
              <Text variant="body" tone="secondary">
                点下面按钮重新显示二维码，不会影响本次车牌和占用。
              </Text>
              <Button
                size="lg"
                label={busy ? '正在重新测重…' : '重新显示二维码'}
                loading={busy}
                onPress={() => startQRRefresh()}
              />
              <Pressable
                onPress={() => setConfirmCancelOpen(true)}
                hitSlop={8}
                className="items-center py-2"
              >
                <Text variant="body-sm" tone="danger" className="font-medium">
                  取消本次过磅
                </Text>
              </Pressable>
            </View>
          ) : current &&
            (current.status === 'first_scanning' || current.status === 'second_scanning') ? (
            <View className="items-center gap-3 rounded-2xl border border-border bg-surface p-6">
              <ActivityIndicator size="large" color={colors.brand} />
              <Text variant="title" className="font-bold">
                {getWeighingStatusLabel(current.status)}
              </Text>
              <Text variant="body" tone="secondary" className="text-center">
                正在自动拍照和保存过磅单，请不要移动车辆。
              </Text>
              {current.message ? (
                <Text variant="caption" tone="secondary">
                  {current.message}
                </Text>
              ) : null}
            </View>
          ) : admissionVisible ? (
            !hasValidPlate && admissionStage === 'first' ? (
              <View className="items-center gap-4 rounded-2xl border-2 border-warning-border bg-surface p-6">
                <Truck size={36} color={colors.warning} />
                <Text variant="title" className="text-center font-bold">
                  第 1 步：请先选好本次车牌号
                </Text>
                <Text variant="body" tone="secondary" className="text-center">
                  选好车牌后再扫码过磅，地磅能自动识别或手动点选省份输入。
                </Text>
                <Button
                  size="lg"
                  label="点击选择或输入车牌"
                  onPress={() => setPlateSheetVisible(true)}
                  className="w-full"
                />
              </View>
            ) : (
              <View className="items-center gap-4 rounded-2xl border-2 border-info-border bg-surface p-5">
                <View className="w-full flex-row items-center justify-between gap-2">
                  <View className="flex-1 flex-row items-center gap-2">
                    <QrCode size={22} color={colors.info} />
                    <Text variant="title" className="font-bold">
                      第 1 步：身份核验码
                    </Text>
                  </View>
                  <StatusBadge
                    label={admissionStage === 'second' ? '回磅核验' : '首磅核验'}
                    tone="info"
                  />
                </View>

                <QrCodeBox
                  uri={
                    admission?.qrValue ? buildHandoffQrImageUrl(admission.qrValue) : ''
                  }
                />

                <Text variant="body" tone="secondary" className="text-center">
                  请把此码对准厂端扫码器，听到“滴”声后，屏幕会自动跳到下一步
                </Text>
              </View>
            )
          ) : current && current.status === 'first_recorded' ? (
            <View className="gap-4 rounded-2xl border-2 border-brand-border bg-surface p-5">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={22} color={colors.success} />
                <Text variant="title" className="font-bold">
                  核验成功 · 点击生成回磅码
                </Text>
              </View>

              <View className="gap-2 rounded-xl bg-surface-secondary p-4">
                <View className="flex-row justify-between">
                  <Text variant="body" tone="secondary">
                    车牌号
                  </Text>
                  <Text variant="body-strong" tabular>
                    {formatPlateDisplay(current.plate)}
                  </Text>
                </View>
                <View className="flex-row justify-between">
                  <Text variant="body" tone="secondary">
                    {firstWeighIsGross ? '首磅毛重' : '首磅皮重'}
                  </Text>
                  <Text variant="body-strong" tabular>
                    {formatOutboundWeight(current.firstWeightMilliTonne)} 吨
                  </Text>
                </View>
                <View className="flex-row justify-between">
                  <Text variant="body" tone="secondary">
                    {firstWeighIsGross ? '当前皮重' : '当前毛重'}
                  </Text>
                  <Text variant="body-strong" tabular>
                    {weightText} 吨
                  </Text>
                </View>
                {estimatedNetMilliTonne > 0 ? (
                  <View className="flex-row justify-between">
                    <Text variant="body" tone="secondary">
                      预计净重
                    </Text>
                    <Text variant="body-strong" tone="brand" tabular>
                      {formatOutboundWeight(estimatedNetMilliTonne)} 吨
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text variant="body-sm" tone="secondary">
                {firstWeighIsGross
                  ? '首磅毛重已锁定，请卸货后点击“回磅”称皮重。'
                  : '首磅皮重已锁定，请装货后点击“回磅”称毛重。'}
              </Text>
              {current.expiresAt ? (
                <Text variant="body-sm" tone="secondary">
                  请在 {formatFullTime(current.expiresAt)} 前完成回磅
                </Text>
              ) : null}

              <Button
                size="lg"
                label={busy ? '正在生成回磅码…' : '车辆已停稳，生成回磅码'}
                loading={busy}
                onPress={() => void handleRequestSecond()}
                className="min-h-[56px]"
              />
            </View>
          ) : current &&
            (current.status === 'first_qr_ready' || current.status === 'second_qr_ready') ? (
            <View className="gap-3.5 rounded-2xl border border-border bg-surface p-5">
              {current.message ? (
                <Text variant="body" tone="secondary">
                  {current.message}
                </Text>
              ) : null}
              <Button
                size="lg"
                label={
                  busy
                    ? '正在重新测重…'
                    : current.status === 'first_qr_ready'
                      ? '重新显示首磅码'
                      : '重新显示回磅码'
                }
                loading={busy}
                onPress={() => startQRRefresh()}
              />
            </View>
          ) : (
            <View className="gap-4 rounded-2xl border-2 border-brand-border bg-surface p-5">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={22} color={colors.success} />
                <Text variant="title" className="font-bold">
                  核验成功 · 点击生成首磅码
                </Text>
              </View>

              <View className="gap-2 rounded-xl bg-surface-secondary p-4">
                <View className="flex-row justify-between">
                  <Text variant="body" tone="secondary">
                    本次车牌
                  </Text>
                  <Text variant="body-strong" tabular>
                    {hasValidPlate ? formatPlateDisplay(activePlate) : '未选择'}
                  </Text>
                </View>
                <View className="flex-row justify-between">
                  <Text variant="body" tone="secondary">
                    当前皮重
                  </Text>
                  <Text variant="body-strong" tabular>
                    {weightText} 吨
                  </Text>
                </View>
              </View>

              <Button
                size="lg"
                label={busy ? '正在生成首磅码…' : '空车已停稳，生成首磅码'}
                loading={busy}
                onPress={() => void handleRequestFirst()}
                className="min-h-[56px]"
              />
            </View>
          )}
        </ScrollView>
      )}

      {plateSheetVisible ? (
        <PlateSelectorSheet
          visible
          currentPlate={activePlate}
          candidates={plateCandidates}
          candidatesAvailable={plateCandidatesAvailable}
          candidatesMessage={plateCandidatesMessage}
          recentPlates={recentPlates}
          defaultPlate={defaultPlate}
          refreshing={refreshingCandidates}
          inPlaceRefreshMode={current?.status === 'first_qr_ready'}
          onRefreshCandidates={() => void refreshPlateCandidates(true)}
          onSelectPlate={handleSelectPlate}
          onClose={() => setPlateSheetVisible(false)}
        />
      ) : null}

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
        visible={confirmCancelOpen}
        title="取消本次过磅"
        description="取消后当前二维码会立即作废，称重台也会释放给其他车辆使用。确定要取消吗？"
        confirmLabel="确定取消"
        destructive
        loading={confirmLoading}
        onConfirm={() => void handleConfirmCancelHold()}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </ScreenScaffold>
  );
}
