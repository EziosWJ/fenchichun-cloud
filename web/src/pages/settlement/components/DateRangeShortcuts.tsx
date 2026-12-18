import { Button, DatePicker, Space } from 'antd';
import dayjs from 'dayjs';
import {
  matchDatePreset,
  presetDateRange,
  type DatePreset,
} from '../../../features/settlement/format';
import { beijingBusinessToday, beijingToday } from '../../../features/weighbridge/time';

interface DateRangeShortcutsProps {
  from?: string;
  to?: string;
  mode?: 'business' | 'calendar';
  onChange: (from?: string, to?: string) => void;
}

const PRESETS: { key: DatePreset; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: '7d', label: '近7天' },
  { key: 'month', label: '本月' },
  { key: 'lastMonth', label: '上月' },
];

export function DateRangeShortcuts({
  from,
  to,
  mode = 'business',
  onChange,
}: DateRangeShortcutsProps) {
  const today = mode === 'calendar' ? beijingToday() : beijingBusinessToday();
  const activePreset = matchDatePreset(from, to, today);

  return (
    <Space wrap size="small">
      <Space.Compact>
        {PRESETS.map((item) => (
          <Button
            key={item.key}
            type={activePreset === item.key ? 'primary' : 'default'}
            onClick={() => {
              const range = presetDateRange(item.key, today);
              onChange(range.from, range.to);
            }}
          >
            {item.label}
          </Button>
        ))}
      </Space.Compact>
      <DatePicker.RangePicker
        value={from && to ? [dayjs(from), dayjs(to)] : null}
        onChange={(_, strings) => onChange(strings[0] || undefined, strings[1] || undefined)}
      />
    </Space>
  );
}
