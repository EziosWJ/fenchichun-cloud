import { useState } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import {
  exportRecordsCsv,
  listMissedStats,
  listOperators,
  listPoints,
  listRecords,
  listSites,
} from '../../features/patrol/api';
import { PatrolPhotoList } from '../../features/patrol/PatrolPhotoList';
import type { MissedItem, PatrolRecord } from '../../features/patrol/types';

const LOCATION_STATUS_TAG: Record<string, { color: string; label: string }> = {
  ok: { color: 'success', label: '实时定位' },
  cached: { color: 'processing', label: '缓存定位' },
  unavailable: { color: 'default', label: '无定位' },
};

export default function PatrolRecordsPage() {
  const [siteCode, setSiteCode] = useState('');
  const [pointId, setPointId] = useState<number | undefined>();
  const [userId, setUserId] = useState<number | undefined>();
  const [onlyAbnormal, setOnlyAbnormal] = useState(false);
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs]>([
    dayjs().subtract(6, 'day'),
    dayjs(),
  ]);
  const [page, setPage] = useState(1);
  const [missedPage, setMissedPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const from = dateRange[0].format('YYYY-MM-DD');
  const to = dateRange[1].format('YYYY-MM-DD');

  const sitesQuery = useQuery({ queryKey: ['patrol', 'sites'], queryFn: listSites });
  const pointsQuery = useQuery({ queryKey: ['patrol', 'points', ''], queryFn: () => listPoints() });
  const operatorsQuery = useQuery({ queryKey: ['patrol', 'operators'], queryFn: listOperators });

  const recordsQuery = useQuery({
    queryKey: ['patrol', 'records', siteCode, pointId, userId, onlyAbnormal, from, to, page],
    queryFn: () =>
      listRecords({
        siteCode: siteCode || undefined,
        pointId,
        userId,
        isAbnormal: onlyAbnormal ? true : undefined,
        from,
        to,
        page,
        pageSize: 20,
      }),
  });

  const missedQuery = useQuery({
    queryKey: ['patrol', 'missed', siteCode, from, to, missedPage],
    queryFn: () =>
      listMissedStats({
        siteCode: siteCode || undefined,
        from,
        to,
        page: missedPage,
        pageSize: 20,
      }),
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportRecordsCsv({
        siteCode: siteCode || undefined,
        pointId,
        userId,
        isAbnormal: onlyAbnormal ? true : undefined,
        from,
        to,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `patrol-records-${from}-${to}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      message.error('导出失败');
    } finally {
      setExporting(false);
    }
  };

  const recordColumns: ColumnsType<PatrolRecord> = [
    {
      title: '打卡时间',
      dataIndex: 'serverTime',
      key: 'serverTime',
      width: 170,
      render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm:ss'),
    },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', width: 120, render: (v) => v || '—' },
    {
      title: '巡更点',
      key: 'point',
      render: (_, row) => `${row.pointName} (${row.pointCode})`,
    },
    { title: '巡更员', dataIndex: 'userName', key: 'userName', width: 110 },
    {
      title: '定位',
      dataIndex: 'locationStatus',
      key: 'locationStatus',
      width: 110,
      render: (status: string) => {
        const cfg = LOCATION_STATUS_TAG[status] ?? LOCATION_STATUS_TAG.unavailable;
        return <Tag color={cfg.color}>{cfg.label}</Tag>;
      },
    },
    {
      title: '状态 / 备注',
      key: 'abnormal',
      render: (_, row) =>
        row.isAbnormal ? (
          <Space direction="vertical" size={2}>
            <Tag color="error">异常上报</Tag>
            {row.remark ? <span>{row.remark}</span> : null}
          </Space>
        ) : (
          <Tag color="success">正常</Tag>
        ),
    },
    {
      title: '水印照片',
      dataIndex: 'photoFileIds',
      key: 'photos',
      width: 140,
      render: (ids?: number[]) => <PatrolPhotoList fileIds={ids ?? []} size={40} />,
    },
  ];

  const missedColumns: ColumnsType<MissedItem> = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 120 },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', width: 140, render: (v) => v || '—' },
    { title: '点位名称', dataIndex: 'pointName', key: 'pointName' },
    { title: '编号', dataIndex: 'pointCode', key: 'pointCode', width: 100 },
    { title: '漏检窗口', dataIndex: 'windowName', key: 'windowName', width: 120 },
    { title: '时段范围', dataIndex: 'windowRange', key: 'windowRange', width: 140 },
  ];

  return (
    <Card>
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Space wrap>
          <Select
            style={{ width: 160 }}
            value={siteCode}
            onChange={(v) => {
              setSiteCode(v);
              setPage(1);
              setMissedPage(1);
            }}
            options={[
              { label: '全部厂区', value: '' },
              ...(sitesQuery.data?.sites ?? []).map((s) => ({ label: s.name, value: s.code })),
            ]}
          />
          <Select
            allowClear
            placeholder="选择巡更点"
            style={{ width: 180 }}
            value={pointId}
            onChange={(v) => {
              setPointId(v);
              setPage(1);
            }}
            options={(pointsQuery.data?.points ?? []).map((p) => ({
              label: `${p.name} (${p.code})`,
              value: p.id,
            }))}
          />
          <Select
            allowClear
            placeholder="选择巡更员"
            style={{ width: 150 }}
            value={userId}
            onChange={(v) => {
              setUserId(v);
              setPage(1);
            }}
            options={(operatorsQuery.data?.operators ?? []).map((u) => ({
              label: u.name,
              value: u.id,
            }))}
          />
          <DatePicker.RangePicker
            allowClear={false}
            value={dateRange}
            onChange={(vals) => {
              if (vals?.[0] && vals?.[1]) {
                setDateRange([vals[0], vals[1]]);
                setPage(1);
                setMissedPage(1);
              }
            }}
          />
          <Space>
            <span>仅看异常</span>
            <Switch
              checked={onlyAbnormal}
              onChange={(v) => {
                setOnlyAbnormal(v);
                setPage(1);
              }}
            />
          </Space>
          <Button type="primary" loading={exporting} onClick={() => void handleExport()}>
            导出 CSV
          </Button>
        </Space>

        <Tabs
          items={[
            {
              key: 'records',
              label: `打卡明细 (${recordsQuery.data?.total ?? 0})`,
              children: (
                <Table
                  rowKey="id"
                  loading={recordsQuery.isLoading}
                  dataSource={recordsQuery.data?.records ?? []}
                  columns={recordColumns}
                  pagination={{
                    current: page,
                    pageSize: 20,
                    total: recordsQuery.data?.total ?? 0,
                    onChange: setPage,
                  }}
                />
              ),
            },
            {
              key: 'missed',
              label: `漏检明细 (${missedQuery.data?.total ?? 0})`,
              children: (
                <Table
                  rowKey={(row) => `${row.date}-${row.pointId}-${row.windowName}`}
                  loading={missedQuery.isLoading}
                  dataSource={missedQuery.data?.items ?? []}
                  columns={missedColumns}
                  pagination={{
                    current: missedPage,
                    pageSize: 20,
                    total: missedQuery.data?.total ?? 0,
                    onChange: setMissedPage,
                  }}
                />
              ),
            },
          ]}
        />
      </Space>
    </Card>
  );
}
