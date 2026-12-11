import { AlertCircle, Clock, QrCode } from 'lucide-react';
import { StatusBadge as Badge } from './ui';
import { formatRemaining, formatTime } from '../format';
import { qrImageUrl } from '../api';

export function WeighQrCard({
  title,
  qr,
  expired,
  remaining,
  busy,
  canRegenerate,
  onRegenerate,
  onCancel,
  onDevScan,
}: {
  title: string;
  qr: { value: string; expiresAt: string };
  expired: boolean;
  remaining: number;
  busy: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onCancel: () => void;
  onDevScan: () => void;
}) {
  return (
    <div className="qr-body">
      <section className={`qr-card${expired ? ' is-expired' : ''}`}>
        <header className="qr-card-head">
          <div className="qr-card-heading">
            <span className="qr-card-icon">
              <QrCode size={21} />
            </span>
            <strong>{title}</strong>
          </div>
          {expired ? (
            <Badge tone="danger">已过期</Badge>
          ) : remaining <= 120 ? (
            <Badge tone="warning">即将过期</Badge>
          ) : (
            <Badge tone="brand">待扫码</Badge>
          )}
        </header>

        <div className="qr-box">
          <img src={qrImageUrl(qr.value)} alt={title} />
          <i className="qr-corner tl" aria-hidden="true" />
          <i className="qr-corner tr" aria-hidden="true" />
          <i className="qr-corner bl" aria-hidden="true" />
          <i className="qr-corner br" aria-hidden="true" />
          {expired ? (
            <div className="qr-expired-overlay">
              <AlertCircle size={28} />
              二维码已过期
            </div>
          ) : null}
        </div>

        <div className="qr-card-foot">
          <Clock size={13} />
          <span>
            有效期至 {formatTime(qr.expiresAt)}
            {remaining > 0 ? ` · 剩余 ${formatRemaining(remaining)}` : ''}
          </span>
        </div>
      </section>

      <div className="qr-actions">
        {import.meta.env.DEV && !expired ? (
          <button
            type="button"
            className="btn btn-secondary btn-block dev-scan-button"
            disabled={busy}
            onClick={onDevScan}
          >
            本地模拟厂端扫码（仅开发环境）
          </button>
        ) : null}
        {expired ? (
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={busy || !canRegenerate}
            onClick={onRegenerate}
          >
            {busy ? '正在重新生成…' : `重新生成${title.includes('回磅') ? '回磅码' : '首磅码'}`}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-block"
            disabled={busy}
            onClick={onCancel}
          >
            {title.includes('回磅') ? '取消回磅码' : '取消本次过磅'}
          </button>
        )}
      </div>
    </div>
  );
}
