import { useEffect, useMemo, useState } from 'react';
import { Camera, Check, RefreshCw, Truck, X } from 'lucide-react';
import type { PlateCandidate, PlateSource } from '../types';
import {
  PROVINCE_ABBRS,
  formatPlateDisplay,
  isProvinceChar,
  normalizePlate,
  validatePlate,
} from '../plate';
import { formatTime } from '../format';
import { StatusBadge, Sheet } from './ui';

export function PlateSheet({
  open,
  currentPlate,
  candidates,
  candidatesAvailable,
  candidatesMessage,
  recentPlates,
  refreshing,
  onRefresh,
  onSelect,
  onClose,
}: {
  open: boolean;
  currentPlate: string;
  candidates: PlateCandidate[];
  candidatesAvailable: boolean;
  candidatesMessage: string;
  recentPlates: string[];
  refreshing: boolean;
  onRefresh: () => void;
  onSelect: (plate: string, source: PlateSource) => void;
  onClose: () => void;
}) {
  const initialNormalized = normalizePlate(currentPlate);
  const initialProvince =
    initialNormalized && isProvinceChar(initialNormalized.slice(0, 1))
      ? initialNormalized.slice(0, 1)
      : '晋';
  const initialRest =
    initialNormalized && isProvinceChar(initialNormalized.slice(0, 1))
      ? initialNormalized.slice(1)
      : initialNormalized;

  const [province, setProvince] = useState(initialProvince);
  const [rest, setRest] = useState(initialRest);

  useEffect(() => {
    if (!open) return;
    const normalized = normalizePlate(currentPlate);
    const nextProvince =
      normalized && isProvinceChar(normalized.slice(0, 1)) ? normalized.slice(0, 1) : '晋';
    setProvince(nextProvince);
    setRest(
      normalized && isProvinceChar(normalized.slice(0, 1))
        ? normalized.slice(1)
        : normalized,
    );
  }, [open, currentPlate]);

  const manualRaw = `${province}${rest}`;
  const validation = useMemo(() => validatePlate(manualRaw), [manualRaw]);
  const normalizedCurrent = normalizePlate(currentPlate);

  const handleConfirmManual = () => {
    if (!validation.valid) return;
    onSelect(validation.plate, 'manual');
  };

  return (
    <Sheet
      open={open}
      title="选择或输入车牌"
      subtitle="优先点选地磅刚识别的车牌，也可以手动输入"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn btn-primary btn-lg btn-block"
          disabled={!validation.valid}
          onClick={handleConfirmManual}
        >
          {validation.valid
            ? `确认使用 ${formatPlateDisplay(validation.plate)}`
            : '请先输入完整车牌号'}
        </button>
      }
    >
      <div className="stack-lg">
        <section className="stack-sm">
          <div className="section-title-row">
            <div className="section-title">
              <Camera size={18} />
              <span>地磅刚刚识别</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onRefresh}
              disabled={refreshing}
            >
              <RefreshCw size={15} />
              {refreshing ? '识别中…' : '重新识别'}
            </button>
          </div>
          {candidates.length > 0 ? (
            <div className="stack-sm">
              {candidates.map((item) => {
                const normalized = normalizePlate(item.plate);
                const selected = normalized === normalizedCurrent;
                const latestEvent = item.sourceEvents?.[item.sourceEvents.length - 1];
                return (
                  <button
                    type="button"
                    key={item.id || normalized}
                    className={`plate-option ${selected ? 'selected' : ''}`}
                    onClick={() => onSelect(normalized, 'scale')}
                  >
                    <span>
                      <span className="plate-option-value">{formatPlateDisplay(normalized)}</span>
                      <span className="plate-option-meta">
                        <StatusBadge tone="brand">地磅识别</StatusBadge>
                        <span>
                          {latestEvent?.cameraName || '地磅抓拍'}
                          {formatTime(latestEvent?.recognizedAt || item.lastReceivedAt)
                            ? ` · ${formatTime(latestEvent?.recognizedAt || item.lastReceivedAt)}`
                            : ''}
                        </span>
                      </span>
                    </span>
                    {selected ? <Check size={22} /> : <span className="text-brand">使用</span>}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted-box">
              {candidatesAvailable
                ? '暂无地磅新识别车牌，请在下方选择常用车牌或手动输入'
                : candidatesMessage || '地磅车牌识别暂未连接，请点选常用车牌或手动输入'}
            </p>
          )}
        </section>

        {recentPlates.length > 0 ? (
          <section className="stack-sm">
            <div className="section-title">
              <Truck size={18} />
              <span>最近使用</span>
            </div>
            <div className="chip-row">
              {recentPlates.map((plate) => {
                const normalized = normalizePlate(plate);
                return (
                  <button
                    type="button"
                    key={normalized}
                    className={`chip ${normalized === normalizedCurrent ? 'selected' : ''}`}
                    onClick={() => onSelect(normalized, 'recent')}
                  >
                    {formatPlateDisplay(normalized)}
                    {normalized === normalizedCurrent ? <Check size={16} /> : null}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="stack-sm">
          <div className="section-title">手动输入车牌</div>
          <div className="plate-input-row">
            <span className="province-display">{province}</span>
            <input
              className="plate-input"
              value={rest}
              onChange={(event) => {
                const cleaned = normalizePlate(event.target.value);
                if (cleaned && isProvinceChar(cleaned.slice(0, 1))) {
                  setProvince(cleaned.slice(0, 1));
                  setRest(cleaned.slice(1, 8));
                  return;
                }
                setRest(cleaned.slice(0, 7));
              }}
              placeholder="输入字母和数字（如 A88888）"
              autoCapitalize="characters"
              autoCorrect="off"
              maxLength={8}
              inputMode="text"
            />
            {rest ? (
              <button
                type="button"
                className="icon-button"
                aria-label="清空车牌输入"
                onClick={() => setRest('')}
              >
                <X size={18} />
              </button>
            ) : null}
          </div>
          {rest && !validation.valid ? (
            <p className="error-text">{validation.message}</p>
          ) : (
            <p className="caption">先点下方省份简称，再输入后面的字母和数字即可</p>
          )}
          <div className="province-grid">
            {PROVINCE_ABBRS.map((abbr) => (
              <button
                type="button"
                key={abbr}
                className={`province-button ${abbr === province ? 'selected' : ''}`}
                onClick={() => setProvince(abbr)}
              >
                {abbr}
              </button>
            ))}
          </div>
        </section>
      </div>
    </Sheet>
  );
}
