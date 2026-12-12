import { BrandLogo } from './generated/branding/BrandLogo';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  History,
  Printer,
  Scale,
  Truck,
  UserRound,
  WifiOff,
} from 'lucide-react';
import {
  ApiError,
  bootstrapSession,
  cancelPending,
  createFirstQR,
  createSecondQR,
  getCurrent,
  getCustomers,
  getPlateCandidates,
  getPrintStatus,
  getWeighing,
  getWeight,
  loadStoredSession,
  resolveEntryKey,
  startHistoryReprint,
  startPrint,
} from './api';
import type {
  Customer,
  Phase,
  PlateCandidate,
  PlateSource,
  PrintStatus,
  ScaleHold,
  ScaleReading,
  View,
  WebHistoryItem,
  WebSession,
  Weighing,
} from './types';
import { formatPlateDisplay, normalizePlate, validatePlate } from './plate';
import {
  formatRemaining,
  formatTime,
  formatWeight,
  loadRecentPlates,
  phaseFromWeighing,
  printStatusLabel,
  rememberRecentPlate,
} from './format';
import { clearTrip, loadTrip, updateTripFromWeighing } from './storage';
import { PlateSheet } from './components/PlateSheet';
import { CustomerSheet } from './components/CustomerSheet';
import { PrintSheet } from './components/PrintSheet';
import { WeighQrCard } from './components/WeighQrCard';
import { HistorySheet } from './components/HistorySheet';
import {
  ConfirmDialog,
  Spinner,
  StatusBadge,
  type BadgeTone,
} from './components/ui';

const TOTAL_STEPS = 4;

function stepForView(view: View): number {
  switch (view) {
    case 'vehicle':
      return 1;
    case 'first':
      return 2;
    case 'first_success':
    case 'return':
      return 3;
    case 'ticket':
      return 4;
  }
}

function IdentityStrip({ customer, plate }: { customer: string; plate: string }) {
  return (
    <div className="identity-strip">
      <div>
        <span className="caption">客户</span>
        <strong>{customer}</strong>
      </div>
      <div>
        <span className="caption">车牌</span>
        <strong className="plate-text">{formatPlateDisplay(plate)}</strong>
      </div>
    </div>
  );
}

function QrWeightStrip({
  items,
}: {
  items: Array<{ label: string; value: string; emphasis?: boolean }>;
}) {
  return (
    <div className={`qr-weight-strip${items.length > 1 ? ' split' : ''}`}>
      {items.map((item) => (
        <div key={item.label} className={item.emphasis ? 'emphasis' : undefined}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

function WeightPanel({
  reading,
  locked,
  lockedText,
  badge,
  hint,
}: {
  reading: ScaleReading | null;
  locked: boolean;
  lockedText: string;
  badge: { label: string; tone: BadgeTone };
  hint?: string;
}) {
  return (
    <section className="weight-panel">
      <div className="panel-heading">
        <span>
          <Scale size={18} />
          {locked ? '已锁定重量' : '当前地磅重量'}
        </span>
        {reading?.mock ? <StatusBadge tone="warning">模拟</StatusBadge> : null}
      </div>
      <div className="weight-value">
        <strong>{locked || reading ? lockedText : '--.---'}</strong>
        <span>吨</span>
      </div>
      <div className="panel-foot">
        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
        {hint ? <span className="caption">{hint}</span> : null}
      </div>
    </section>
  );
}

function InlineError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="inline-error" role="alert">
      <AlertCircle size={16} />
      {message}
    </p>
  );
}

export default function App() {
  const [session, setSession] = useState<WebSession | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerSheetOpen, setCustomerSheetOpen] = useState(false);
  const [plateSheetOpen, setPlateSheetOpen] = useState(false);

  const [plate, setPlate] = useState('');
  const [party, setParty] = useState<Customer | null>(null);
  const [phase, setPhase] = useState<Phase>('select');
  const [view, setView] = useState<View>('vehicle');
  const [weighing, setWeighing] = useState<Weighing | null>(null);
  const [hold, setHold] = useState<ScaleHold | null>(null);
  const [weight, setWeight] = useState<ScaleReading | null>(null);
  const [candidates, setCandidates] = useState<PlateCandidate[]>([]);
  const [candidatesAvailable, setCandidatesAvailable] = useState(false);
  const [candidatesMessage, setCandidatesMessage] = useState('');
  const [refreshingCandidates, setRefreshingCandidates] = useState(false);
  const [recentPlates, setRecentPlates] = useState<string[]>(() => loadRecentPlates());

  const [qr, setQr] = useState<{ value: string; expiresAt: string } | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [qrRemaining, setQrRemaining] = useState(0);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);

  const [actionError, setActionError] = useState('');
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPrintOpen, setHistoryPrintOpen] = useState(false);
  const [historyPrintTarget, setHistoryPrintTarget] = useState<Weighing | null>(null);
  const [printSummary, setPrintSummary] = useState<PrintStatus | null>(null);
  const [printSummaryError, setPrintSummaryError] = useState('');
  const [printCompleted, setPrintCompleted] = useState(false);
  const [completionCountdown, setCompletionCountdown] = useState(0);
  const [printStarting, setPrintStarting] = useState(false);
  const [printRequested, setPrintRequested] = useState(false);
  const [offline, setOffline] = useState(() => !navigator.onLine);

  const sessionRef = useRef<WebSession | null>(null);
  const customersRef = useRef<Customer[]>([]);
  const weighingRef = useRef<Weighing | null>(null);
  const partyRef = useRef<Customer | null>(null);
  const viewRef = useRef<View>('vehicle');
  const partyFromRecordRef = useRef(false);
  const lookupSeqRef = useRef(0);
  const printStartedRef = useRef(false);
  const printStartStatusRef = useRef('');
  const printStartAttemptRef = useRef<number | null>(null);
  const printCompletedRef = useRef(false);

  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);
  useEffect(() => {
    weighingRef.current = weighing;
  }, [weighing]);
  useEffect(() => {
    partyRef.current = party;
  }, [party]);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const ensureSession = useCallback(async (force = false): Promise<WebSession> => {
    let stored = force ? null : loadStoredSession();
    if (!stored) {
      const entryKey = resolveEntryKey();
      if (!entryKey) {
        throw new Error('入口链接无效，请联系管理员获取新的酒糟过磅网址');
      }
      stored = await bootstrapSession(entryKey);
    }
    sessionRef.current = stored;
    setSession(stored);
    return stored;
  }, []);

  const withAuth = useCallback(
    async <T,>(fn: (token: string) => Promise<T>): Promise<T> => {
      let current = sessionRef.current ?? (await ensureSession());
      try {
        return await fn(current.token);
      } catch (error) {
        if (error instanceof ApiError && error.unauthorized) {
          current = await ensureSession(true);
          return fn(current.token);
        }
        throw error;
      }
    },
    [ensureSession],
  );

  const partyFromWeighing = useCallback((next: Weighing): Customer => {
    const found = customersRef.current.find((item) => item.code === next.partyCode);
    return (
      found || {
        code: next.partyCode,
        name: next.partyName,
        shortName: next.partyName,
      }
    );
  }, []);

  const setRecordParty = useCallback(
    (next: Weighing) => {
      const customer = partyFromWeighing(next);
      partyRef.current = customer;
      partyFromRecordRef.current = true;
      setParty(customer);
    },
    [partyFromWeighing],
  );

  const applyWeighing = useCallback(
    (
      next: Weighing,
      options?: { hold?: ScaleHold | null; preserveView?: boolean; setCustomer?: boolean },
    ) => {
      const previous = weighingRef.current;
      const previousStatus = previous?.status;
      weighingRef.current = next;
      setWeighing(next);
      setPlate(next.plate);
      if (options?.setCustomer !== false) {
        setRecordParty(next);
      }
      if (options && Object.prototype.hasOwnProperty.call(options, 'hold')) {
        setHold(options.hold ?? null);
      }
      const nextPhase = phaseFromWeighing(next);
      setPhase(nextPhase);
      if (nextPhase !== 'first_qr' && nextPhase !== 'second_qr') {
        setQr(null);
      }
      updateTripFromWeighing(next, nextPhase);

      if (!options?.preserveView) {
        if (next.status === 'first_qr_ready' || next.status === 'first_scanning') {
          if (viewRef.current !== 'first') setView('first');
        } else if (next.status === 'first_recorded') {
          if (previousStatus !== 'first_recorded' && viewRef.current !== 'return') {
            setView('first_success');
          }
        } else if (
          next.status === 'second_qr_ready' ||
          next.status === 'second_scanning'
        ) {
          if (viewRef.current !== 'return') setView('return');
        } else if (next.status === 'completed') {
          if (viewRef.current !== 'ticket') setView('ticket');
        } else if (
          next.status === 'expired' ||
          next.status === 'terminated' ||
          next.status === 'cancelled'
        ) {
          weighingRef.current = null;
          setWeighing(null);
          setQr(null);
          setHold(null);
          clearTrip();
          setView('vehicle');
          setPhase('select');
        }
      }

      if (previousStatus && previousStatus !== next.status && !options?.preserveView) {
        if (next.status === 'terminated') {
          setActionError('本次过磅已被厂端终止，请重新选择车辆');
        } else if (next.status === 'expired') {
          setActionError(next.message || '本趟过磅已过期，请重新选择车辆');
        }
      }
    },
    [setRecordParty],
  );

  const resetToSelect = useCallback(() => {
    clearTrip();
    weighingRef.current = null;
    partyRef.current = null;
    partyFromRecordRef.current = false;
    setWeighing(null);
    setPlate('');
    setParty(null);
    setQr(null);
    setHold(null);
    setPhase('select');
    setView('vehicle');
    setPrintSummary(null);
    setPrintSummaryError('');
    setPrintOpen(false);
    setHistoryOpen(false);
    setHistoryPrintOpen(false);
    setHistoryPrintTarget(null);
    setPrintCompleted(false);
    setCompletionCountdown(0);
    setPrintStarting(false);
    setPrintRequested(false);
    printStartedRef.current = false;
    printStartStatusRef.current = '';
    printStartAttemptRef.current = null;
    printCompletedRef.current = false;
    setActionError('');
  }, []);

  const restoreTrip = useCallback(async () => {
    const stored = loadTrip();
    if (!stored) return;
    try {
      const result = await withAuth((token) => getWeighing(token, stored.weighingId));
      if (result.current) {
        applyWeighing(result.current, { hold: result.hold, preserveView: true });
        setView(
          result.current.status === 'completed'
            ? 'ticket'
            : result.current.status === 'first_recorded'
              ? 'first_success'
              : result.current.status === 'second_qr_ready' ||
                  result.current.status === 'second_scanning'
                ? 'return'
                : 'first',
        );
        return;
      }
    } catch {
      // fall through to plate lookup
    }
    try {
      const result = await withAuth((token) => getCurrent(token, stored.plate));
      if (result.current) {
        applyWeighing(result.current, { hold: result.hold, preserveView: true });
        setView(
          result.current.status === 'first_recorded'
            ? 'first_success'
            : result.current.status === 'second_qr_ready' ||
                result.current.status === 'second_scanning'
              ? 'return'
              : 'first',
        );
        return;
      }
    } catch {
      // ignore stale local trip
    }
    clearTrip();
  }, [applyWeighing, withAuth]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await ensureSession();
        const customerResponse = await withAuth((token) => getCustomers(token));
        if (cancelled) return;
        customersRef.current = customerResponse.items;
        setCustomers(customerResponse.items);
        await restoreTrip();
      } catch (error) {
        if (!cancelled) {
          setBootError(
            error instanceof Error ? error.message : '页面初始化失败，请重新打开链接',
          );
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ensureSession, restoreTrip, withAuth]);

  useEffect(() => {
    const online = () => setOffline(false);
    const offlineHandler = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', offlineHandler);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offlineHandler);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Live weight polling.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const reading = await withAuth((token) => getWeight(token));
        if (!cancelled) setWeight(reading);
      } catch {
        if (!cancelled) {
          setWeight((previous) =>
            previous
              ? { ...previous, available: false, stable: false, message: '地磅服务连接失败' }
              : null,
          );
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, withAuth]);

  // Plate recognition only on the vehicle/customer step.
  useEffect(() => {
    if (!session || view !== 'vehicle') return;
    let cancelled = false;
    let inFlight = false;
    const tick = async (manual = false) => {
      if (document.hidden || inFlight) return;
      if (manual) setRefreshingCandidates(true);
      inFlight = true;
      try {
        const result = await withAuth((token) => getPlateCandidates(token));
        if (!cancelled) {
          setCandidates(result.items ?? []);
          setCandidatesAvailable(result.available);
          setCandidatesMessage(result.message || '');
        }
      } catch {
        if (!cancelled) {
          setCandidatesAvailable(false);
          setCandidatesMessage('地磅车牌识别暂未连接');
        }
      } finally {
        inFlight = false;
        if (manual) setRefreshingCandidates(false);
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, view, withAuth]);

  // On the vehicle step, keep the scale hold and active record fresh without
  // forcing the page to advance.
  useEffect(() => {
    if (!session || view !== 'vehicle' || !plate) return;
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const result = await withAuth((token) => getCurrent(token, plate));
        if (cancelled) return;
        if (result.current) {
          applyWeighing(result.current, { hold: result.hold, preserveView: true });
        } else {
          setHold(result.hold ?? null);
        }
      } catch {
        // retry next tick
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = window.setInterval(tick, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, view, plate, applyWeighing, withAuth]);

  const weighingId = weighing?.id ?? 0;

  // Poll the active weighing while a step page is open.
  useEffect(() => {
    if (!session || !weighingId || view === 'ticket' || view === 'vehicle') return;
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const result = await withAuth((token) => getWeighing(token, weighingId));
        if (cancelled) return;
        if (result.current) {
          applyWeighing(result.current, { hold: result.hold });
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 404) {
          resetToSelect();
          setActionError('这趟过磅记录已结束，请重新选择车辆');
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = window.setInterval(tick, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, weighingId, view, applyWeighing, resetToSelect, withAuth]);

  // QR expiry countdown.
  useEffect(() => {
    if (!qr?.expiresAt) {
      setQrExpired(false);
      setQrRemaining(0);
      return;
    }
    const expires = new Date(qr.expiresAt).getTime();
    const remaining = Math.max(0, Math.ceil((expires - clockNow) / 1000));
    setQrRemaining(remaining);
    setQrExpired(remaining <= 0);
  }, [qr, clockNow]);

  // Print status on the ticket page.
  useEffect(() => {
    if (!session || view !== 'ticket' || !weighingId) return;
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const result = await withAuth((token) => getPrintStatus(token, weighingId));
        if (!cancelled) {
          setPrintSummary(result);
          setPrintSummaryError('');
          if (
            result.activeCommand ||
            result.needsVerify ||
            result.printStatus === 'printed' ||
            result.printStatus === 'failed'
          ) {
            setPrintRequested(false);
          }
          const attemptId = result.lastAttempt?.id ?? null;
          const changedAttempt = attemptId !== printStartAttemptRef.current;
          const startedFromUnprinted = printStartStatusRef.current !== 'printed';
          if (
            result.printStatus === 'printed' &&
            printStartedRef.current &&
            !printCompletedRef.current &&
            (changedAttempt || startedFromUnprinted)
          ) {
            printCompletedRef.current = true;
            setPrintCompleted(true);
            setCompletionCountdown(8);
            setPrintOpen(false);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setPrintSummaryError(error instanceof Error ? error.message : '读取打印状态失败');
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = window.setInterval(tick, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session, view, weighingId, withAuth]);

  // After the factory confirms the print, show a short completion state and
  // automatically return to the first step for the next driver.
  useEffect(() => {
    if (!printCompleted) return;
    if (completionCountdown <= 0) {
      resetToSelect();
      return;
    }
    const timer = window.setTimeout(() => {
      setCompletionCountdown((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [completionCountdown, printCompleted, resetToSelect]);

  const handlePrintStarted = useCallback(() => {
    printStartedRef.current = true;
    printStartStatusRef.current = printSummary?.printStatus ?? '';
    printStartAttemptRef.current = printSummary?.lastAttempt?.id ?? null;
  }, [printSummary]);

  const startInitialPrint = useCallback(async () => {
    if (!weighing || printStarting || printRequested || printCompleted) return;
    setPrintStarting(true);
    setPrintSummaryError('');
    try {
      await withAuth((token) => startPrint(token, weighing.id));
      printStartedRef.current = true;
      printStartStatusRef.current = printSummary?.printStatus ?? '';
      printStartAttemptRef.current = printSummary?.lastAttempt?.id ?? null;
      setPrintRequested(true);
    } catch (error) {
      setPrintSummaryError(
        error instanceof Error ? error.message : '提交打印失败，请稍后重试',
      );
    } finally {
      setPrintStarting(false);
    }
  }, [
    printCompleted,
    printRequested,
    printStarting,
    printSummary,
    weighing,
    withAuth,
  ]);

  const handleHistorySelect = useCallback(
    async (item: WebHistoryItem) => {
      if (!session) throw new Error('网页会话已失效，请重新进入');
      await startHistoryReprint(session.token, item.id);
      const target: Weighing = {
        id: item.id,
        status: 'completed',
        source: 'web',
        plate: item.plate,
        partyCode: item.partyCode,
        partyName: item.partyName,
        siteCode: session.siteCode,
        siteName: session.siteName,
        scaleCode: session.scaleCode,
        firstWeightMilliTonne: item.firstWeightMilliTonne,
        firstAt: item.firstAt,
        secondWeightMilliTonne: item.secondWeightMilliTonne,
        secondAt: item.secondAt,
        netMilliTonne: item.netMilliTonne,
        ticketNo: item.ticketNo,
        factoryTaskNo: '',
        captureStatus: '',
        message: '',
      };
      setHistoryOpen(false);
      setHistoryPrintTarget(target);
      setHistoryPrintOpen(true);
    },
    [session],
  );

  const lookupPlate = useCallback(
    async (nextPlate: string) => {
      const normalized = normalizePlate(nextPlate);
      if (!normalized) return;
      const seq = ++lookupSeqRef.current;
      setPlate(normalized);
      setQr(null);
      setActionError('');
      setLookupBusy(true);
      if (partyFromRecordRef.current) {
        partyRef.current = null;
        partyFromRecordRef.current = false;
        setParty(null);
      }
      try {
        const result = await withAuth((token) => getCurrent(token, normalized));
        if (seq !== lookupSeqRef.current) return;
        if (result.current) {
          applyWeighing(result.current, { hold: result.hold, preserveView: true });
          setRecordParty(result.current);
        } else {
          clearTrip();
          weighingRef.current = null;
          setWeighing(null);
          setHold(result.hold ?? null);
          setPhase('select');
          setView('vehicle');
          setPrintSummary(null);
        }
      } catch (error) {
        if (seq === lookupSeqRef.current) {
          setActionError(
            error instanceof Error ? error.message : '查询车牌状态失败，请重试',
          );
        }
      } finally {
        if (seq === lookupSeqRef.current) setLookupBusy(false);
      }
    },
    [applyWeighing, setRecordParty, withAuth],
  );

  const handleSelectPlate = useCallback(
    (nextPlate: string, source: PlateSource) => {
      const normalized = normalizePlate(nextPlate);
      if (!normalized) return;
      // Plate-first flow: a different plate invalidates the previously chosen
      // customer. An active trip will immediately bring its own customer back.
      if (normalizePlate(plate) !== normalized) {
        partyRef.current = null;
        partyFromRecordRef.current = false;
        setParty(null);
      }
      if (source === 'scale' || source === 'manual' || source === 'recent') {
        setRecentPlates(rememberRecentPlate(normalized));
      }
      setPlateSheetOpen(false);
      void lookupPlate(normalized);
    },
    [lookupPlate, plate],
  );

  const handleSelectCustomer = useCallback((customer: Customer) => {
    partyRef.current = customer;
    partyFromRecordRef.current = false;
    setParty(customer);
    setCustomerSheetOpen(false);
    setActionError('');
  }, []);

  const plateCheck = useMemo(() => validatePlate(plate), [plate]);
  const stableWeight = !!weight?.available && weight.stable && weight.weightMilliTonne > 0;
  const otherHold = !!hold?.active && !hold.mine;
  const secondWeightValid =
    !!weighing &&
    !!weight &&
    weight.weightMilliTonne > weighing.firstWeightMilliTonne;
  const hasActiveWeighing =
    !!weighing &&
    [
      'first_qr_ready',
      'first_scanning',
      'first_recorded',
      'second_qr_ready',
      'second_scanning',
    ].includes(weighing.status);

  const lockedWeightText = useMemo(() => {
    if (!weighing) return formatWeight(weight?.weightMilliTonne ?? 0);
    if (phase === 'first_qr' || phase === 'first_scanning') {
      return formatWeight(weighing.firstWeightMilliTonne);
    }
    if (phase === 'second_qr' || phase === 'second_scanning') {
      return formatWeight(weighing.secondWeightMilliTonne);
    }
    return formatWeight(weight?.weightMilliTonne ?? 0);
  }, [phase, weighing, weight]);

  const weightLocked =
    phase === 'first_qr' ||
    phase === 'first_scanning' ||
    phase === 'second_qr' ||
    phase === 'second_scanning';

  const weightBadge = useMemo<{ label: string; tone: BadgeTone }>(() => {
    if (weightLocked) {
      return {
        label: phase === 'first_qr' ? '首磅皮重已锁定' : '回磅毛重已锁定',
        tone: 'info',
      };
    }
    if (!weight) return { label: '正在读取地磅', tone: 'warning' };
    if (!weight.available) return { label: weight.message || '地磅读数不可用', tone: 'danger' };
    if (!weight.stable) return { label: '重量还在晃动 · 请停稳', tone: 'warning' };
    if (weight.weightMilliTonne <= 0) return { label: '等待车辆上磅', tone: 'warning' };
    return { label: '已停稳 · 可以操作', tone: 'success' };
  }, [phase, weight, weightLocked]);

  const holdText = useMemo(() => {
    if (!hold?.active) return '';
    if (hold.status === 'claimed') {
      const claimedAt = hold.claimedAt ? new Date(hold.claimedAt).getTime() : clockNow;
      const elapsed = Math.max(0, Math.floor((clockNow - claimedAt) / 1000));
      return `厂端正在处理，已等待 ${formatRemaining(elapsed)}`;
    }
    const expiresAt = hold.expiresAt ? new Date(hold.expiresAt).getTime() : 0;
    const remaining =
      expiresAt > 0 ? Math.max(0, Math.ceil((expiresAt - clockNow) / 1000)) : hold.remainingSeconds;
    return hold.mine
      ? `请在 ${formatRemaining(remaining)}内让扫码器扫下方二维码`
      : `前面有车正在过磅，大约还需 ${formatRemaining(remaining)}`;
  }, [clockNow, hold]);

  const goNext = useCallback(() => {
    if (!plateCheck.valid || !party) {
      setActionError('请先同时选择客户和车牌');
      return;
    }
    setActionError('');
    if (!hasActiveWeighing) {
      setView('first');
      return;
    }
    if (weighing?.status === 'first_recorded') {
      setView('first_success');
    } else if (
      weighing?.status === 'second_qr_ready' ||
      weighing?.status === 'second_scanning'
    ) {
      setView('return');
    } else {
      setView('first');
    }
  }, [hasActiveWeighing, party, plateCheck.valid, weighing?.status]);

  const handleGenerateFirst = useCallback(async () => {
    if (busy) return;
    if (!plateCheck.valid) {
      setActionError('请先选择或输入车牌号');
      return;
    }
    if (!party) {
      setActionError('请先选择客户');
      return;
    }
    if (otherHold) {
      setActionError(holdText || '前面有车正在过磅，请稍等');
      return;
    }
    if (!stableWeight) {
      setActionError(weight?.message || '重量还在晃动，请把车停稳');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const next = await withAuth((token) =>
        createFirstQR(token, plateCheck.plate, party.code),
      );
      applyWeighing(next, { setCustomer: true });
      setView('first');
      if (next.qr) setQr(next.qr);
      setRecentPlates(rememberRecentPlate(next.plate));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '生成首磅码失败');
    } finally {
      setBusy(false);
    }
  }, [
    applyWeighing,
    busy,
    holdText,
    otherHold,
    party,
    plateCheck,
    stableWeight,
    weight,
    withAuth,
  ]);

  const handleGenerateSecond = useCallback(async () => {
    if (busy || !weighing) return;
    if (otherHold) {
      setActionError(holdText || '前面有车正在过磅，请稍等');
      return;
    }
    if (!stableWeight) {
      setActionError(weight?.message || '重量还在晃动，请把车停稳');
      return;
    }
    if (!secondWeightValid) {
      setActionError('当前重量不满足回磅条件，请确认车辆已完全上磅');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const next = await withAuth((token) => createSecondQR(token, weighing.plate));
      applyWeighing(next);
      setView('return');
      if (next.qr) setQr(next.qr);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '生成回磅码失败');
    } finally {
      setBusy(false);
    }
  }, [
    applyWeighing,
    busy,
    holdText,
    otherHold,
    secondWeightValid,
    stableWeight,
    weighing,
    weight,
    withAuth,
  ]);

  const handleRegenerateQR = useCallback(() => {
    if (phase === 'first_qr') {
      void handleGenerateFirst();
    } else if (phase === 'second_qr') {
      void handleGenerateSecond();
    }
  }, [handleGenerateFirst, handleGenerateSecond, phase]);

  // Dev-only: send the QR through the real factory serial-agent bridge so the
  // factory creates its local task/ticket instead of bypassing the factory.
  const handleSimulateFactoryScan = useCallback(async () => {
    if (!import.meta.env.DEV || !qr) return;
    setBusy(true);
    setActionError('');
    try {
      const response = await fetch('/dev/factory-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: qr.value }),
      });
      const result = (await response.json()) as { ok?: boolean; message?: string };
      if (!response.ok || !result.ok) {
        throw new Error(result.message || '厂端扫码失败');
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '厂端扫码失败');
    } finally {
      setBusy(false);
    }
  }, [qr]);

  const handleCancel = useCallback(async () => {
    if (!weighing) return;
    setBusy(true);
    setActionError('');
    try {
      await withAuth((token) => cancelPending(token, weighing.plate));
      setConfirmCancelOpen(false);
      if (phase === 'second_qr') {
        const result = await withAuth((token) => getWeighing(token, weighing.id));
        if (result.current) {
          applyWeighing(result.current, { hold: result.hold, preserveView: true });
        }
        setView('first_success');
      } else {
        const keptPlate = plate;
        const keptParty = party;
        resetToSelect();
        setPlate(keptPlate);
        setParty(keptParty);
      }
    } catch (error) {
      setConfirmCancelOpen(false);
      setActionError(error instanceof Error ? error.message : '取消失败');
    } finally {
      setBusy(false);
    }
  }, [applyWeighing, party, phase, plate, resetToSelect, weighing, withAuth]);

  const cancelDescription =
    phase === 'second_qr'
      ? '取消后回磅码立即作废，但首磅记录保留；车辆停稳后可以重新生成回磅码。'
      : '取消后首磅码立即作废，称重台也会释放给其他车辆使用。';

  if (booting) {
    return (
      <div className="loading-screen">
        <Spinner label="正在进入酒糟过磅页面…" />
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="loading-screen">
        <div className="card boot-error">
          <AlertCircle size={36} />
          <h1>无法进入过磅页面</h1>
          <p>{bootError}</p>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => window.location.reload()}
          >
            重新打开
          </button>
        </div>
      </div>
    );
  }

  const currentStep = stepForView(view);
  const printLabel = printSummary?.activeCommand
    ? '打印中'
    : printSummary?.needsVerify
      ? '待核实'
      : printStatusLabel(printSummary?.printStatus);
  const printTone: BadgeTone =
    printSummary?.activeCommand || printSummary?.needsVerify
      ? 'warning'
      : printSummary?.printStatus === 'printed'
        ? 'success'
        : printSummary?.printStatus === 'failed'
          ? 'danger'
          : printSummary?.printStatus === 'unprinted'
            ? 'warning'
            : 'neutral';
  const printProgress =
    !!printSummary?.activeCommand ||
    !!printSummary?.needsVerify ||
    printSummary?.printStatus === 'printing';
  const printBusy =
    printStarting ||
    (printRequested &&
      !printProgress &&
      printSummary?.printStatus !== 'printed' &&
      printSummary?.printStatus !== 'failed');
  const printDirect =
    !printCompleted &&
    !printBusy &&
    !printProgress &&
    printSummary?.printStatus !== 'printed' &&
    printSummary?.printStatus !== 'failed';

  const activeBanner = (() => {
    if (!weighing || !hasActiveWeighing) return '';
    switch (weighing.status) {
      case 'first_recorded':
        return `该车牌有待回磅记录，客户为 ${weighing.partyName}，请继续回磅`;
      case 'first_qr_ready':
        return '该车牌有未扫描的首磅码，可继续显示首磅码';
      case 'second_qr_ready':
        return '该车牌有未扫描的回磅码，可继续显示回磅码';
      case 'first_scanning':
      case 'second_scanning':
        return '厂端正在处理该车牌的过磅，请稍候';
      default:
        return '';
    }
  })();

  const nextLabel =
    weighing?.status === 'first_recorded'
      ? '去回磅'
      : weighing?.status === 'second_qr_ready'
        ? '继续回磅'
        : weighing?.status === 'first_qr_ready'
          ? '继续首磅'
          : '下一步：首磅称重';

  const pageTitle =
    view === 'vehicle'
      ? '车牌与客户'
      : view === 'first'
        ? '首磅称重'
        : view === 'first_success'
          ? '等待回磅'
          : view === 'return'
            ? '回磅称重'
            : '过磅出单';

  return (
    <div className="app">
      <header className="flow-head">
        <h1>
          <BrandLogo placement="outbound.header" background="light" fallbackClassName="flow-brand-fallback" />
          {pageTitle}
        </h1>
        <div className="flow-track" aria-hidden="true">
          {Array.from({ length: TOTAL_STEPS }, (_, index) => {
            const step = index + 1;
            return (
              <span
                key={step}
                className={step < currentStep ? 'done' : step === currentStep ? 'active' : ''}
              />
            );
          })}
        </div>
      </header>

      {offline ? (
        <div className="offline-banner">
          <WifiOff size={15} />
          网络已断开
        </div>
      ) : null}

      <main className="stage">
        {view === 'vehicle' ? (
          <section className="step-page vehicle-step">
            <div className="vehicle-body">
              <button
                type="button"
                className="select-row"
                onClick={() => setPlateSheetOpen(true)}
              >
                <span className="select-icon">
                  <Truck size={20} />
                </span>
                <span className="select-copy">
                  <small>车牌</small>
                  <strong className={plateCheck.valid ? 'plate-text' : 'placeholder-text'}>
                    {plateCheck.valid ? formatPlateDisplay(plate) : '请选择或输入车牌'}
                  </strong>
                </span>
                <span className="select-action">
                  {plateCheck.valid ? '更换' : '选择'}
                  <ChevronRight size={17} />
                </span>
              </button>

              <button
                type="button"
                className="select-row"
                onClick={() => setCustomerSheetOpen(true)}
                disabled={hasActiveWeighing}
              >
                <span className="select-icon">
                  <UserRound size={20} />
                </span>
                <span className="select-copy">
                  <small>客户</small>
                  <strong>{party?.name || '请选择客户'}</strong>
                </span>
                <span className="select-action">
                  {hasActiveWeighing ? '已带出' : party ? '更换' : '选择'}
                  <ChevronRight size={17} />
                </span>
              </button>

              {activeBanner ? <p className="active-banner">{activeBanner}</p> : null}
              {otherHold ? (
                <p className="active-banner warning">
                  <Clock size={15} />
                  {holdText}
                </p>
              ) : null}
              <InlineError message={actionError} />
              <button
                type="button"
                className="btn btn-primary btn-xl btn-block"
                disabled={!plateCheck.valid || !party || lookupBusy}
                onClick={goNext}
              >
                {lookupBusy ? '正在查询车牌状态…' : nextLabel}
              </button>
            </div>
            <button
              type="button"
              className="btn btn-secondary history-entry"
              onClick={() => setHistoryOpen(true)}
            >
              <History size={16} />
              历史补打
            </button>
          </section>
        ) : view === 'first' ? (
          <section className="step-page">
            {qr ? (
              <>
                <IdentityStrip customer={party?.name || weighing?.partyName || '—'} plate={plate} />
                <QrWeightStrip
                  items={[
                    {
                      label: '首磅皮重',
                      value: `${formatWeight(weighing?.firstWeightMilliTonne ?? 0)} 吨`,
                    },
                  ]}
                />
                <WeighQrCard
                  title="首磅称重码"
                  qr={qr}
                  expired={qrExpired}
                  remaining={qrRemaining}
                  busy={busy}
                  canRegenerate={stableWeight}
                  onRegenerate={handleRegenerateQR}
                  onCancel={() => setConfirmCancelOpen(true)}
                  onDevScan={() => void handleSimulateFactoryScan()}
                />
              </>
            ) : phase === 'first_scanning' ? (
              <>
                <IdentityStrip customer={party?.name || weighing?.partyName || '—'} plate={plate} />
                <div className="scanning-panel">
                  <Spinner />
                  <h2>正在称重拍照</h2>
                </div>
              </>
            ) : (
              <>
                <IdentityStrip customer={party?.name || weighing?.partyName || '—'} plate={plate} />
                <div className="weigh-body">
                  <WeightPanel
                    reading={weight}
                    locked={phase === 'first_qr'}
                    lockedText={
                      phase === 'first_qr'
                        ? formatWeight(weighing?.firstWeightMilliTonne ?? 0)
                        : lockedWeightText
                    }
                    badge={
                      phase === 'first_qr'
                        ? { label: '首磅皮重已锁定', tone: 'info' }
                        : weightBadge
                    }
                  />
                  {phase === 'first_qr' ? (
                    <p className="active-banner">该车牌有未扫描的首磅码，可重新生成</p>
                  ) : null}
                  {otherHold ? (
                    <p className="active-banner warning">
                      <Clock size={15} />
                      {holdText}
                    </p>
                  ) : null}
                  <InlineError message={actionError} />
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-xl btn-block"
                  disabled={busy || otherHold || !stableWeight}
                  onClick={() => void handleGenerateFirst()}
                >
                  {busy
                    ? '正在生成首磅码…'
                    : phase === 'first_qr'
                      ? '重新生成首磅码'
                      : '空车已停稳，生成首磅码'}
                </button>
              </>
            )}
          </section>
        ) : view === 'first_success' && weighing ? (
          <section className="step-page">
            <div className="success-wrap">
              <div className="success-card">
                <span className="success-icon">
                  <CheckCircle2 size={44} />
                </span>
                <h2>首磅成功</h2>
                <div className="success-rows">
                  <div className="success-row">
                    <span>客户</span>
                    <strong>{weighing.partyName}</strong>
                  </div>
                  <div className="success-row">
                    <span>车牌</span>
                    <strong className="plate-text">{formatPlateDisplay(weighing.plate)}</strong>
                  </div>
                  <div className="success-row">
                    <span>首磅皮重</span>
                    <strong>{formatWeight(weighing.firstWeightMilliTonne)} 吨</strong>
                  </div>
                  <div className="success-row">
                    <span>首磅时间</span>
                    <strong>{formatTime(weighing.firstAt)}</strong>
                  </div>
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-xl btn-block"
              onClick={() => {
                setActionError('');
                setView('return');
              }}
            >
              去回磅
            </button>
          </section>
        ) : view === 'return' && weighing ? (
          <section className="step-page">
            {qr ? (
              <>
                <IdentityStrip customer={weighing.partyName} plate={weighing.plate} />
                <QrWeightStrip
                  items={[
                    {
                      label: '首磅皮重',
                      value: `${formatWeight(weighing.firstWeightMilliTonne)} 吨`,
                    },
                    {
                      label: '回磅毛重',
                      value: `${formatWeight(weighing.secondWeightMilliTonne)} 吨`,
                      emphasis: true,
                    },
                  ]}
                />
                <WeighQrCard
                  title="回磅称重码"
                  qr={qr}
                  expired={qrExpired}
                  remaining={qrRemaining}
                  busy={busy}
                  canRegenerate={stableWeight && secondWeightValid}
                  onRegenerate={handleRegenerateQR}
                  onCancel={() => setConfirmCancelOpen(true)}
                  onDevScan={() => void handleSimulateFactoryScan()}
                />
              </>
            ) : phase === 'second_scanning' ? (
              <>
                <IdentityStrip customer={weighing.partyName} plate={weighing.plate} />
                <div className="scanning-panel">
                  <Spinner />
                  <h2>正在回磅出单</h2>
                </div>
              </>
            ) : (
              <>
                <IdentityStrip customer={weighing.partyName} plate={weighing.plate} />
                <div className="weigh-body">
                  <WeightPanel
                    reading={weight}
                    locked={phase === 'second_qr'}
                    lockedText={
                      phase === 'second_qr'
                        ? formatWeight(weighing?.secondWeightMilliTonne ?? 0)
                        : lockedWeightText
                    }
                    badge={
                      phase === 'second_qr'
                        ? { label: '回磅毛重已锁定', tone: 'info' }
                        : weightBadge
                    }
                  />
                  <div className="first-summary">
                    <div>
                      <span className="caption">首磅皮重</span>
                      <strong>{formatWeight(weighing.firstWeightMilliTonne)} 吨</strong>
                    </div>
                    <div>
                      <span className="caption">首磅时间</span>
                      <strong>{formatTime(weighing.firstAt)}</strong>
                    </div>
                  </div>
                  {phase === 'second_qr' ? (
                    <p className="active-banner">该车牌有未扫描的回磅码，可重新生成</p>
                  ) : null}
                  {otherHold ? (
                    <p className="active-banner warning">
                      <Clock size={15} />
                      {holdText}
                    </p>
                  ) : null}
                  <InlineError message={actionError} />
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-xl btn-block"
                  disabled={busy || otherHold || !stableWeight || !secondWeightValid}
                  onClick={() => void handleGenerateSecond()}
                >
                  {busy
                    ? '正在生成回磅码…'
                    : phase === 'second_qr'
                      ? '重新生成回磅码'
                      : '车辆已停稳，生成回磅码'}
                </button>
              </>
            )}
          </section>
        ) : view === 'ticket' && weighing ? (
          <section className="step-page">
            <div className="ticket-wrap">
              <section className="ticket-sheet">
                <header className="ticket-head">
                  <span className="ticket-brand">汾</span>
                  <div className="ticket-title">
                    <strong>酒糟过磅单</strong>
                    <span>NO. {weighing.ticketNo || '待同步'}</span>
                  </div>
                  <span className="ticket-done">
                    <CheckCircle2 size={15} />
                    已完成
                  </span>
                </header>

                <div className="ticket-net">
                  <span>净重</span>
                  <div>
                    <strong>{formatWeight(weighing.netMilliTonne)}</strong>
                    <span>吨</span>
                  </div>
                </div>

                <div className="ticket-rows">
                  <div className="ticket-row">
                    <span>车牌</span>
                    <strong className="plate-text">{formatPlateDisplay(weighing.plate)}</strong>
                  </div>
                  <div className="ticket-row">
                    <span>客户</span>
                    <strong>{weighing.partyName}</strong>
                  </div>
                  <div className="ticket-row">
                    <span>首磅皮重</span>
                    <strong>{formatWeight(weighing.firstWeightMilliTonne)} 吨</strong>
                  </div>
                  <div className="ticket-row">
                    <span>回磅毛重</span>
                    <strong>{formatWeight(weighing.secondWeightMilliTonne)} 吨</strong>
                  </div>
                  <div className="ticket-row">
                    <span>首磅时间</span>
                    <strong>{formatTime(weighing.firstAt)}</strong>
                  </div>
                  <div className="ticket-row">
                    <span>回磅时间</span>
                    <strong>{formatTime(weighing.secondAt)}</strong>
                  </div>
                </div>
              </section>

              <div
                className={`print-card print-${printTone}${
                  printCompleted ? ' is-complete' : ''
                }`}
              >
                <div className="print-card-head">
                  <span className="print-card-icon">
                    {printCompleted ? <CheckCircle2 size={21} /> : <Printer size={21} />}
                  </span>
                  <div className="print-card-copy">
                    <strong>{printCompleted ? '打印完成' : '打印状态'}</strong>
                    {printCompleted ? (
                      <span>{completionCountdown} 秒后返回首页</span>
                    ) : null}
                  </div>
                  {printCompleted ? (
                    <StatusBadge tone="success">已打印</StatusBadge>
                  ) : printBusy ? (
                    <StatusBadge tone="warning">提交中</StatusBadge>
                  ) : (
                    <StatusBadge tone={printTone}>{printLabel}</StatusBadge>
                  )}
                </div>
                {printSummaryError && !printCompleted ? (
                  <p className="error-text">{printSummaryError}</p>
                ) : null}
                {!printCompleted ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    disabled={printBusy}
                    onClick={() => {
                      if (printDirect) {
                        void startInitialPrint();
                      } else {
                        setPrintOpen(true);
                      }
                    }}
                  >
                    <Printer size={17} />
                    {printBusy
                      ? printStarting
                        ? '正在提交打印…'
                        : '已提交，等待打印机状态…'
                      : printDirect
                        ? '打印过磅单'
                        : printProgress
                          ? '查看打印进度'
                          : printSummary?.printStatus === 'printed'
                            ? '查看打印记录'
                            : printSummary?.printStatus === 'failed'
                              ? '重新打印'
                              : '打印过磅单'}
                  </button>
                ) : null}
              </div>
              {import.meta.env.DEV && !printCompleted ? (
                <button
                  type="button"
                  className="dev-reset-button"
                  onClick={resetToSelect}
                >
                  本地测试：开始新的一趟
                </button>
              ) : null}
            </div>
          </section>
        ) : (
          <section className="step-page vehicle-step">
            <button
              type="button"
              className="btn btn-primary btn-xl btn-block bottom-action"
              onClick={resetToSelect}
            >
              返回选择车辆
            </button>
          </section>
        )}
      </main>

      <PlateSheet
        open={plateSheetOpen}
        currentPlate={plate}
        candidates={candidates}
        candidatesAvailable={candidatesAvailable}
        candidatesMessage={candidatesMessage}
        recentPlates={recentPlates}
        refreshing={refreshingCandidates}
        onRefresh={() => {
          setRefreshingCandidates(true);
          void withAuth((token) => getPlateCandidates(token))
            .then((result) => {
              setCandidates(result.items ?? []);
              setCandidatesAvailable(result.available);
              setCandidatesMessage(result.message || '');
            })
            .catch(() => setActionError('重新识别失败，请稍后重试'))
            .finally(() => setRefreshingCandidates(false));
        }}
        onSelect={handleSelectPlate}
        onClose={() => setPlateSheetOpen(false)}
      />

      <CustomerSheet
        open={customerSheetOpen}
        customers={customers}
        currentCode={party?.code || ''}
        onSelect={handleSelectCustomer}
        onClose={() => setCustomerSheetOpen(false)}
      />

      <HistorySheet
        open={historyOpen}
        token={session?.token || ''}
        customers={customers}
        initialPlate={plate}
        onSelect={handleHistorySelect}
        onClose={() => setHistoryOpen(false)}
      />

      {weighing && session ? (
        <PrintSheet
          open={printOpen}
          token={session.token}
          weighing={weighing}
          onClose={() => setPrintOpen(false)}
          onPrintStarted={handlePrintStarted}
        />
      ) : null}

      {historyPrintTarget && session ? (
        <PrintSheet
          open={historyPrintOpen}
          token={session.token}
          weighing={historyPrintTarget}
          history
          onClose={() => setHistoryPrintOpen(false)}
          onPrintStarted={() => undefined}
        />
      ) : null}

      <ConfirmDialog
        open={confirmCancelOpen}
        title={phase === 'second_qr' ? '取消回磅码' : '取消本次过磅'}
        description={cancelDescription}
        confirmLabel="确定取消"
        danger
        loading={busy}
        onConfirm={() => void handleCancel()}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </div>
  );
}
