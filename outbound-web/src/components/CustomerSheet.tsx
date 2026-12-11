import { useMemo, useState } from 'react';
import { Check, Search, UserRound } from 'lucide-react';
import type { Customer } from '../types';
import { Sheet } from './ui';

export function CustomerSheet({
  open,
  customers,
  currentCode,
  onSelect,
  onClose,
}: {
  open: boolean;
  customers: Customer[];
  currentCode: string;
  onSelect: (customer: Customer) => void;
  onClose: () => void;
}) {
  const [keyword, setKeyword] = useState('');

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    if (!query) return customers;
    return customers.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.code.toLowerCase().includes(query) ||
        item.shortName.toLowerCase().includes(query),
    );
  }, [customers, keyword]);

  return (
    <Sheet
      open={open}
      title="选择客户"
      subtitle="请选择本次酒糟出库对应的已有客户"
      onClose={onClose}
    >
      <div className="stack-md">
        <label className="search-box">
          <Search size={18} />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索客户名称或编码"
            autoComplete="off"
          />
        </label>
        {filtered.length > 0 ? (
          <div className="customer-list">
            {filtered.map((item) => {
              const selected = item.code === currentCode;
              return (
                <button
                  type="button"
                  key={item.code}
                  className={`customer-option ${selected ? 'selected' : ''}`}
                  onClick={() => onSelect(item)}
                >
                  <span className="customer-icon">
                    <UserRound size={20} />
                  </span>
                  <span className="customer-text">
                    <strong>{item.name}</strong>
                    <span>{item.code}</span>
                  </span>
                  {selected ? <Check size={20} /> : null}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="muted-box">
            没有找到客户。请联系管理员维护客户资料后再使用。
          </p>
        )}
      </div>
    </Sheet>
  );
}
