import { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw, Search } from 'lucide-react';
import type { Customer, WebHistoryItem } from '../types';
import { getWebHistory } from '../api';
import { formatPlateDisplay, normalizePlate } from '../plate';
import { formatTime, formatWeight } from '../format';
import { Sheet, Spinner } from './ui';

export function HistorySheet({
  open,
  token,
  customers,
  initialPlate,
  onClose,
  onSelect,
}: {
  open: boolean;
  token: string;
  customers: Customer[];
  initialPlate: string;
  onClose: () => void;
  onSelect: (item: WebHistoryItem) => Promise<void>;
}) {
  const [days, setDays] = useState(3);
  const [plate, setPlate] = useState(initialPlate);
  const [partyCode, setPartyCode] = useState('');
  const [items, setItems] = useState<WebHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setPlate(initialPlate);
    setDays(3);
    setPartyCode('');
    setError('');
  }, [open, initialPlate]);

  useEffect(() => {
    if (!open || !token) return;
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await getWebHistory(token, {
          days,
          plate: normalizePlate(plate),
          partyCode,
        });
        if (!cancelled) {
          setItems(result.items ?? []);
          setError('');
        }
      } catch (failure) {
        if (!cancelled) {
          setItems([]);
          setError(failure instanceof Error ? failure.message : '读取历史过磅单失败');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, token, days, plate, partyCode]);

  const customerOptions = useMemo(
    () => customers.filter((item) => item.name || item.shortName),
    [customers],
  );

  async function handleSelect(item: WebHistoryItem) {
    if (busyId === item.id) return;
    setBusyId(item.id);
    setError('');
    try {
      await onSelect(item);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '发起补打失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Sheet
      open={open}
      title="历史过磅单补打"
      subtitle="查看最近几天的酒糟过磅单，选择后可直接补打"
      onClose={onClose}
      full
    >
      <div className="history-sheet">
        <div className="history-filters">
          <div className="chip-row history-range">
            {[
              { value: 1, label: '今天' },
              { value: 3, label: '近 3 天' },
              { value: 7, label: '近 7 天' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip ${days === option.value ? 'selected' : ''}`}
                onClick={() => setDays(option.value)}
                disabled={loading}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="search-box history-plate-filter">
            <Search size={17} />
            <input
              value={plate}
              onChange={(event) => setPlate(event.target.value)}
              placeholder="车牌筛选，留空查看全部"
              autoCapitalize="characters"
              autoCorrect="off"
            />
          </label>
          <select
            className="text-input history-customer-filter"
            value={partyCode}
            onChange={(event) => setPartyCode(event.target.value)}
            disabled={loading}
          >
            <option value="">全部客户</option>
            {customerOptions.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="history-loading">
            <Spinner label="正在读取历史过磅单…" />
          </div>
        ) : error ? (
          <p className="error-box">{error}</p>
        ) : items.length === 0 ? (
          <p className="muted-box">没有找到符合条件的过磅单。</p>
        ) : (
          <div className="history-list">
            {items.map((item) => {
              const atLimit = item.reprintCount >= 5;
              const busy = busyId === item.id;
              return (
                <section className="history-item" key={item.id}>
                  <div className="history-item-head">
                    <strong className="plate-text">{formatPlateDisplay(item.plate)}</strong>
                  </div>
                  <div className="history-item-meta">
                    <span>{item.partyName || '—'}</span>
                    <span>{item.ticketNo}</span>
                  </div>
                  <div className="history-item-foot">
                    <span>
                      净重 <strong>{formatWeight(item.netMilliTonne)} 吨</strong>
                    </span>
                    <span>{formatTime(item.secondAt || item.firstAt)}</span>
                  </div>
                  <div className="history-item-actions">
                    <span className="caption">已补打 {item.reprintCount} 次</span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy || atLimit}
                      onClick={() => void handleSelect(item)}
                    >
                      {busy ? (
                        '正在提交…'
                      ) : atLimit ? (
                        '已达上限'
                      ) : (
                        <>
                          <RotateCcw size={15} /> 补打
                        </>
                      )}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        )}

        <p className="history-tip">
          <History size={14} /> 历史补打会直接发送到厂端打印机，请确认单号后再操作。
        </p>
      </div>
    </Sheet>
  );
}
