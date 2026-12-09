import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Col, Row, Select, Space, Statistic, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import * as echarts from 'echarts';
import {
  getStatsSummary,
  listDashboard,
  listRecords,
  listSites,
} from '../../features/patrol/api';
import type { DashboardPoint, PatrolRecord } from '../../features/patrol/types';

const STATUS_TAG: Record<string, { color: string; text: string }> = {
  red: { color: 'error', text: '红色预警' },
  yellow: { color: 'warning', text: '黄色预警' },
  normal: { color: 'success', text: '正常' },
  off: { color: 'default', text: '未启用' },
};

export default function PatrolDashboardPage() {
  const [siteCode, setSiteCode] = useState<string>('');
  const chartRef = useRef<HTMLDivElement | null>(null);

  const sitesQuery = useQuery({
    queryKey: ['patrol', 'sites'],
    queryFn: listSites,
  });

  const dashboardQuery = useQuery({
    queryKey: ['patrol', 'dashboard', siteCode],
    queryFn: () => listDashboard(siteCode || undefined),
    refetchInterval: 30_000,
  });

  const fromDate = dayjs().subtract(6, 'day').format('YYYY-MM-DD');
  const toDate = dayjs().format('YYYY-MM-DD');

  const statsQuery = useQuery({
    queryKey: ['patrol', 'stats-summary', siteCode, fromDate, toDate],
    queryFn: () => getStatsSummary({ from: fromDate, to: toDate, siteCode: siteCode || undefined }),
  });

  const abnormalQuery = useQuery({
    queryKey: ['patrol', 'abnormal-recent', siteCode],
    queryFn: () =>
      listRecords({
        siteCode: siteCode || undefined,
        isAbnormal: true,
        page: 1,
        pageSize: 10,
      }),
  });

  const points = useMemo(() => dashboardQuery.data?.points ?? [], [dashboardQuery.data]);
  const counts = useMemo(() => {
    const red = points.filter((p) => p.status === 'red').length;
    const yellow = points.filter((p) => p.status === 'yellow').length;
    const punchedToday = points.filter((p) => p.punchedToday).length;
    return { red, yellow, punchedToday, total: points.length };
  }, [points]);

  useEffect(() => {
    const el = chartRef.current;
    const trend = statsQuery.data?.summary.dailyTrend ?? [];
    if (!el || trend.length === 0) return;
    const chart = echarts.init(el);
    chart.setOption({
      tooltip: { trigger: 'axis' },
      legend: { data: ['打卡次数', '异常次数'] },
      grid: { left: 40, right: 20, top: 36, bottom: 28 },
      xAxis: { type: 'category', data: trend.map((d) => d.date.slice(5)) },
      yAxis: { type: 'value', minInterval: 1 },
      series: [
        { name: '打卡次数', type: 'bar', data: trend.map((d) => d.actualCount), itemStyle: { color: '#1677ff' } },
        { name: '异常次数', type: 'line', data: trend.map((d) => d.abnormalCount), itemStyle: { color: '#ff4d4f' } },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [statsQuery.data]);

  const pointColumns: ColumnsType<DashboardPoint> = [
    { title: '点位名称', dataIndex: 'name', key: 'name' },
    { title: '编号', dataIndex: 'code', key: 'code', width: 100 },
    { title: '厂区', dataIndex: 'siteName', key: 'siteName', render: (v) => v || '—' },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (status: string) => {
        const cfg = STATUS_TAG[status] ?? STATUS_TAG.off;
        return <Tag color={cfg.color}>{cfg.text}</Tag>;
      },
    },
    {
      title: '今日打卡 / 时段进度',
      key: 'today',
      render: (_, row) =>
        row.windowStatuses && row.windowStatuses.length > 0 ? (
          <Space size={4} wrap>
            {row.windowStatuses.map((w) => (
              <Tag
                key={w.windowId}
                color={w.punched ? 'success' : w.status === 'missed' ? 'error' : w.status === 'yellow' ? 'warning' : 'default'}
              >
                {w.name}
              </Tag>
            ))}
          </Space>
        ) : (
          <span>{row.punchedToday ? `已打 ${row.todayCount} 次` : '今日未打'}</span>
        ),
    },
    {
      title: '上次打卡',
      dataIndex: 'lastPunchAt',
      key: 'lastPunchAt',
      width: 170,
      render: (v?: string | null) => (v ? dayjs(v).format('MM-DD HH:mm') : '尚无记录'),
    },
  ];

  const abnormalColumns: ColumnsType<PatrolRecord> = [
    {
      title: '时间',
      dataIndex: 'serverTime',
      key: 'serverTime',
      width: 150,
      render: (v: string) => dayjs(v).format('MM-DD HH:mm'),
    },
    { title: '点位', dataIndex: 'pointName', key: 'pointName' },
    { title: '巡更员', dataIndex: 'userName', key: 'userName', width: 100 },
    { title: '异常说明', dataIndex: 'remark', key: 'remark', render: (v: string) => v || '未填写备注' },
  ];

  const summary = statsQuery.data?.summary;

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card>
        <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
          <Typography.Title level={4} style={{ margin: 0 }}>
            门卫巡更实时监控看板
          </Typography.Title>
          <Select
            style={{ width: 220 }}
            value={siteCode}
            onChange={setSiteCode}
            options={[
              { label: '全部厂区', value: '' },
              ...(sitesQuery.data?.sites ?? []).map((s) => ({ label: s.name, value: s.code })),
            ]}
          />
        </Space>
      </Card>

      <Row gutter={16}>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="红色预警点位" value={counts.red} valueStyle={{ color: '#cf1322' }} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="黄色预警点位" value={counts.yellow} valueStyle={{ color: '#d48806' }} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card>
            <Statistic title="今日已打卡点位" value={counts.punchedToday} suffix={`/ ${counts.total}`} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card>
            <Statistic
              title="近7日窗口达标率"
              value={summary?.complianceRate ?? 100}
              suffix="%"
              precision={1}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} lg={14}>
          <Card title="近 7 日巡更与异常趋势">
            <div ref={chartRef} style={{ height: 280, width: '100%' }} />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card title="近期异常上报">
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              loading={abnormalQuery.isLoading}
              dataSource={abnormalQuery.data?.records ?? []}
              columns={abnormalColumns}
            />
          </Card>
        </Col>
      </Row>

      <Card title="点位实时状态">
        <Table
          rowKey="pointId"
          loading={dashboardQuery.isLoading}
          dataSource={points}
          columns={pointColumns}
          pagination={{ pageSize: 12 }}
        />
      </Card>
    </Space>
  );
}
