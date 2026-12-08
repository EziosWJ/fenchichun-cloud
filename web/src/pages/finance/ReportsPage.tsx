import { useState } from 'react';
import { Alert, Button, Select, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { DataTable } from '../../components/DataTable';
import { downloadUnbilledExcel, listCompanies, listUnbilledReport } from '../../features/finance/api';
import { formatMoney } from '../../features/finance/labels';
import type { UnbilledReportItem } from '../../features/finance/types';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function ReportsPage() {
  const [companyId, setCompanyId] = useState<number>();
  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const reportQuery = useQuery({
    queryKey: ['fin-unbilled-report', companyId],
    queryFn: () => listUnbilledReport(companyId),
  });

  const columns: ColumnsType<UnbilledReportItem> = [
    { title: '收款方', dataIndex: 'partyName', width: 220 },
    { title: '累计实付 (元)', dataIndex: 'paidAmount', width: 150, render: (v: string) => `¥ ${formatMoney(v)}` },
    { title: '累计已回票 (元)', dataIndex: 'invoicedAmount', width: 150, render: (v: string) => `¥ ${formatMoney(v)}` },
    {
      title: '当前欠票 (元)',
      dataIndex: 'unbilledAmount',
      width: 150,
      render: (v: string) => (
        <Typography.Text strong type={Number(v) > 0 ? 'danger' : undefined}>¥ {formatMoney(v)}</Typography.Text>
      ),
    },
    { title: '关联付款申请数', dataIndex: 'requestCount', width: 130 },
  ];

  return (
    <div className="pageStack">
      <PageHeader
        title="欠票风控报表"
        description="按往来收款方汇总实付、已回票与当前欠票金额，支持导出台账 Excel。"
        extra={
          <Button icon={<Download size={16} />} onClick={() => void downloadUnbilledExcel(companyId)}>
            导出欠票台账 (.xlsx)
          </Button>
        }
      />

      <Select
        allowClear
        placeholder="全部公司主体"
        style={{ width: 220 }}
        value={companyId}
        onChange={setCompanyId}
        options={(companiesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
      />

      {reportQuery.isError && <Alert type="error" showIcon title="报表加载失败" description={getApiErrorMessage(reportQuery.error)} />}

      <DataTable<UnbilledReportItem>
        tableKey="fin-unbilled-report"
        columns={columns}
        dataSource={reportQuery.data ?? []}
        rowKey="partyId"
        loading={reportQuery.isLoading}
        onRefresh={() => void reportQuery.refetch()}
        refreshing={reportQuery.isFetching}
      />
    </div>
  );
}
