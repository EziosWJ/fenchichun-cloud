import { useState } from 'react';
import { Alert, Card, Col, Row, Select, Space, Statistic, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { paths } from '../../config/paths';
import { getDashboardSummary, listCompanies } from '../../features/finance/api';
import { ACCOUNT_TYPE_LABELS, formatMoney } from '../../features/finance/labels';
import { getApiErrorMessage } from '../../lib/api/errors';

export default function FinanceDashboardPage() {
  const navigate = useNavigate();
  const [companyId, setCompanyId] = useState<number>();
  const companiesQuery = useQuery({ queryKey: ['fin-companies'], queryFn: listCompanies });
  const summaryQuery = useQuery({
    queryKey: ['fin-dashboard', companyId],
    queryFn: () => getDashboardSummary(companyId),
  });

  const data = summaryQuery.data;

  return (
    <div className="pageStack">
      <PageHeader
        title="资金与欠票总览"
        description="实时掌握各公司主体银行活期、现金、承兑票据余额与欠票风控指标。"
        extra={
          <Select
            allowClear
            placeholder="全部公司主体"
            style={{ width: 220 }}
            value={companyId}
            onChange={setCompanyId}
            options={(companiesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          />
        }
      />

      {summaryQuery.isError && (
        <Alert type="error" showIcon title="总览数据加载失败" description={getApiErrorMessage(summaryQuery.error)} />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={summaryQuery.isLoading}>
            <Statistic title="本月实付净额 (元)" value={formatMoney(data?.monthPaidAmount)} />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={summaryQuery.isLoading} hoverable onClick={() => navigate(paths.financeReports)}>
            <Statistic
              title="累计欠票总额 (元)"
              value={formatMoney(data?.totalUnbilled)}
              styles={{ content: { color: Number(data?.totalUnbilled ?? 0) > 0 ? '#cf1322' : undefined } }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={summaryQuery.isLoading} hoverable onClick={() => navigate(paths.financeCashier)}>
            <Statistic title="待出纳付款单 (笔)" value={data?.pendingCashierCount ?? 0} />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={summaryQuery.isLoading} hoverable onClick={() => navigate(paths.financeContracts)}>
            <Statistic title="7日内到期计划 (期)" value={data?.duePlanCount ?? 0} />
          </Card>
        </Col>
      </Row>

      <Card title="资金账户分类余额" loading={summaryQuery.isLoading}>
        <Row gutter={[16, 16]}>
          {(data?.balances ?? []).length === 0 ? (
            <Col span={24}>
              <Typography.Text type="secondary">暂无已启用的资金账户，请前往「资金账户」维护。</Typography.Text>
            </Col>
          ) : (
            (data?.balances ?? []).map((item) => (
              <Col xs={24} sm={8} key={item.accountType}>
                <Card size="small" hoverable onClick={() => navigate(paths.financeAccounts)}>
                  <Space orientation="vertical" size={4}>
                    <Typography.Text type="secondary">
                      {ACCOUNT_TYPE_LABELS[item.accountType]}（{item.count} 个账户）
                    </Typography.Text>
                    <Typography.Title level={4} style={{ margin: 0 }}>
                      ¥ {formatMoney(item.total)}
                    </Typography.Title>
                  </Space>
                </Card>
              </Col>
            ))
          )}
        </Row>
      </Card>
    </div>
  );
}
