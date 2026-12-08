import { useState } from 'react';
import { Alert, Button, DatePicker, Input, Segmented, Select, Space, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Plus, RotateCcw } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { mainStageLabel, trips, tripStages, type Trip } from '../../features/grain-intake/api';
import { materials, sites } from '../../features/weighbridge/api';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { FilterField } from '../../components/SearchFilterBar';
import { useListUrlState } from '../../hooks/useListUrlState';
import { usePermissions } from '../../hooks/usePermissions';
import { getApiErrorMessage } from '../../lib/api/errors';
import { formatDateTime } from '../../utils/format';
import TripEditor from './TripEditor';

const config = {
  filters: {
    stage: tripStages.map((v) => v.value),
    method: ['lab', 'visual'],
    siteCode: 'text',
    materialCode: 'text',
    dateFrom: 'date',
    dateTo: 'date',
  },
  sortKeys: [],
  pageSizeOptions: [10, 20, 50],
  defaultPageSize: 10,
} as const;

function mainStageTagColor(mainStage: string): string {
  if (mainStage === 'cancelled') return 'default';
  if (mainStage === 'exited') return 'success';
  if (mainStage === 'ready_to_exit') return 'cyan';
  return 'processing';
}

function TripProgressCapsules({ row }: { row: Trip }) {
  const inspDone = row.inspectionMethod === 'visual' ? row.visualConclusion !== '' : !!row.effectiveInspectionId;
  const inspReject = row.effectiveConclusion === 'reject';
  const unloadDone = !!row.unloadedAt;
  const ticketDone = !!row.ticketId;
  const exitDone = !!row.exitedAt;
  const readyToExit = row.mainStage === 'ready_to_exit';
  return (
    <Space size={4} wrap>
      <Tag color={inspReject ? 'error' : inspDone ? 'success' : 'default'}>
        {inspReject ? '检验拒收' : inspDone ? '已检验' : row.inspectionMethod === 'visual' ? '待目测' : '待化验'}
      </Tag>
      <Tag color={unloadDone ? 'success' : 'default'}>
        {unloadDone ? '已卸粮' : '待卸粮'}
      </Tag>
      <Tag color={ticketDone ? 'success' : 'default'}>
        {ticketDone ? '已绑磅单' : '待磅单'}
      </Tag>
      <Tag color={exitDone ? 'success' : readyToExit ? 'cyan' : 'default'}>
        {exitDone ? '已出厂' : readyToExit ? '待放行' : '待开证'}
      </Tag>
    </Space>
  );
}

export default function TripsPage() {
  const { state, actions } = useListUrlState(config);
  const [keyword, setKeyword] = useState(state.keyword);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const { has } = usePermissions();
  const canEdit = has('grain-intake:trip-edit');
  const siteList = useQuery({ queryKey: ['weighbridge-sites'], queryFn: sites });
  const materialList = useQuery({ queryKey: ['weighbridge-materials'], queryFn: materials });
  const siteOptions = (siteList.data ?? []).map((item) => ({ value: item.code, label: `${item.name}（${item.code}）` }));
  const materialOptions = (materialList.data ?? []).filter((item) => item.enabled).map((item) => ({ value: item.code, label: `${item.name}（${item.code}）` }));
  const dateRange: [string, string] | undefined = state.filters.dateFrom && state.filters.dateTo ? [state.filters.dateFrom, state.filters.dateTo] : undefined;
  const hasFilters = !!(state.keyword || Object.keys(state.filters).length);
  const resetFilters = () => { setKeyword(''); actions.reset(); };
  const params = { page: state.page, pageSize: state.pageSize, keyword: state.keyword, ...state.filters };
  const list = useQuery({ queryKey: ['grain-intake', 'trips', params], queryFn: () => trips(params) });

  const columns: ColumnsType<Trip> = [
    {
      title: '流转单号',
      dataIndex: 'number',
      render: (value: string, row) => <Link className="monoCode" to={`/grain-intake/trips/${row.id}`}>{value}</Link>,
    },
    { title: '厂区', dataIndex: 'siteCode', render: (value: string) => <span className="monoCode">{value || '—'}</span> },
    { title: '车牌', dataIndex: 'plate', render: (value: string) => <span className="plateBadge">{value}</span> },
    { title: '粮种', dataIndex: 'materialName' },
    { title: '供应商', dataIndex: 'partyName', render: (value: string) => value || <Tag color="warning">待核实</Tag> },
    {
      title: '主状态',
      dataIndex: 'mainStage',
      render: (value: string, row) => <Tag color={mainStageTagColor(value)}>{mainStageLabel(value, row.stage)}</Tag>,
    },
    {
      title: '办理进度（四事实）',
      key: 'progress',
      render: (_, row) => <TripProgressCapsules row={row} />,
    },
    { title: '登记时间', dataIndex: 'createdAt', render: (value: string) => formatDateTime(value) },
    { title: '操作', key: 'actions', render: (_, row) => <Link to={`/grain-intake/trips/${row.id}`}>查看办理</Link> },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="流转单"
        description="原粮车辆入厂登记、化验/目测、卸粮、磅单关联及出厂全流程记录。"
        extra={canEdit ? (
          <Button type="primary" icon={<Plus size={15} aria-hidden="true" />} onClick={() => setCreating(true)}>
            登记流转单
          </Button>
        ) : undefined}
      />

      <div className="filterCard" role="search" aria-label="流转单筛选">
        <div style={{ marginBottom: 12, overflowX: 'auto' }}>
          <Segmented
            value={state.filters.stage ?? ''}
            onChange={(val) => actions.setFilter('stage', val === '' ? undefined : String(val))}
            options={[
              { value: '', label: '全部在途' },
              { value: 'pending_inspection', label: '待检验' },
              { value: 'pending_unload', label: '待卸粮' },
              { value: 'pending_ticket', label: '待绑磅单' },
              { value: 'ready', label: '待开证' },
              { value: 'ready_to_exit', label: '待放行' },
              { value: 'exited', label: '已出厂' },
              { value: 'cancelled', label: '已作废' },
            ]}
          />
        </div>
        <Space wrap align="end" size={[14, 12]} style={{ width: '100%' }}>
          <FilterField label="关键词" wide>
            <Input.Search
              aria-label="搜索单号、车牌或供应商"
              placeholder="搜索单号、车牌或供应商"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onSearch={(v) => actions.setKeyword(v)}
              allowClear
            />
          </FilterField>
          <FilterField label="厂区">
            <Select
              aria-label="厂区"
              allowClear
              placeholder="全部厂区"
              loading={siteList.isLoading}
              options={siteOptions}
              value={state.filters.siteCode}
              onChange={(v) => actions.setFilter('siteCode', v)}
            />
          </FilterField>
          <FilterField label="粮种">
            <Select
              aria-label="粮种"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="全部粮种"
              loading={materialList.isLoading}
              options={materialOptions}
              value={state.filters.materialCode}
              onChange={(v) => actions.setFilter('materialCode', v)}
            />
          </FilterField>
          <FilterField label="办理阶段">
            <Select
              aria-label="办理阶段"
              allowClear
              placeholder="全部阶段"
              options={tripStages}
              value={state.filters.stage}
              onChange={(v) => actions.setFilter('stage', v)}
            />
          </FilterField>
          <FilterField label="检验方式">
            <Select
              aria-label="检验方式"
              allowClear
              placeholder="全部方式"
              options={[{ value: 'lab', label: '化验' }, { value: 'visual', label: '目测' }]}
              value={state.filters.method}
              onChange={(v) => actions.setFilter('method', v)}
            />
          </FilterField>
          <FilterField label="登记日期" date>
            <DatePicker.RangePicker
              allowClear
              placeholder={['登记开始', '登记结束']}
              value={dateRange ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null}
              onChange={(dates) => actions.setFilters({
                dateFrom: dates?.[0]?.format('YYYY-MM-DD'),
                dateTo: dates?.[1]?.format('YYYY-MM-DD'),
              })}
            />
          </FilterField>
          {hasFilters && (
            <Button icon={<RotateCcw size={14} aria-hidden="true" />} onClick={resetFilters}>
              重置筛选
            </Button>
          )}
        </Space>
      </div>

      {list.isError && (
        <Alert
          type="error"
          title={getApiErrorMessage(list.error)}
          action={<Button onClick={() => void list.refetch()}>重试</Button>}
        />
      )}

      <DataTable
        tableKey="grain-trips"
        title="流转单列表"
        columns={columns}
        rowKey="id"
        dataSource={list.data?.items ?? []}
        total={list.data?.total ?? 0}
        page={state.page}
        pageSize={state.pageSize}
        onPageChange={actions.setPage}
        loading={list.isLoading}
        onRefresh={() => void list.refetch()}
      />

      {creating && (
        <TripEditor
          onClose={() => setCreating(false)}
          onSaved={(v) => navigate(`/grain-intake/trips/${v.trip.id}`)}
        />
      )}
    </div>
  );
}
