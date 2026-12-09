import { useState } from 'react';
import { Card, DatePicker, Empty, Select, Space, Tag, Timeline, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import {
  getRouteTimeline,
  listOperators,
  listSites,
} from '../../features/patrol/api';
import { PatrolPhotoList } from '../../features/patrol/PatrolPhotoList';

export default function PatrolTimelinePage() {
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [siteCode, setSiteCode] = useState('');
  const [userId, setUserId] = useState<number | undefined>();

  const sitesQuery = useQuery({ queryKey: ['patrol', 'sites'], queryFn: listSites });
  const operatorsQuery = useQuery({ queryKey: ['patrol', 'operators'], queryFn: listOperators });

  const timelineQuery = useQuery({
    queryKey: ['patrol', 'timeline', date.format('YYYY-MM-DD'), siteCode, userId],
    queryFn: () =>
      getRouteTimeline({
        date: date.format('YYYY-MM-DD'),
        siteCode: siteCode || undefined,
        userId,
      }),
  });

  const nodes = timelineQuery.data?.nodes ?? [];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card>
        <Space wrap>
          <DatePicker
            allowClear={false}
            value={date}
            onChange={(d) => {
              if (d) setDate(d);
            }}
          />
          <Select
            style={{ width: 180 }}
            value={siteCode}
            onChange={setSiteCode}
            options={[
              { label: '全部厂区', value: '' },
              ...(sitesQuery.data?.sites ?? []).map((s) => ({ label: s.name, value: s.code })),
            ]}
          />
          <Select
            allowClear
            placeholder="全部巡更员"
            style={{ width: 180 }}
            value={userId}
            onChange={setUserId}
            options={(operatorsQuery.data?.operators ?? []).map((u) => ({
              label: u.name,
              value: u.id,
            }))}
          />
        </Space>
      </Card>

      <Card title={`点位巡检路线回放（${date.format('YYYY-MM-DD')} · 共 ${nodes.length} 次打卡）`} loading={timelineQuery.isLoading}>
        {nodes.length === 0 ? (
          <Empty description="当日暂无巡检打卡轨迹" />
        ) : (
          <Timeline
            items={nodes.map((node) => ({
              color: node.isAbnormal ? 'red' : 'blue',
              children: (
                <Card size="small" style={{ marginBottom: 8 }}>
                  <Space direction="vertical" size={4} style={{ width: '100%' }}>
                    <Space wrap>
                      <Typography.Text strong>
                        {dayjs(node.serverTime).format('HH:mm:ss')}
                      </Typography.Text>
                      <Typography.Text strong>
                        {node.pointName}（{node.pointCode}）
                      </Typography.Text>
                      {node.siteName ? <Tag>{node.siteName}</Tag> : null}
                      <Tag color="blue">{node.userName}</Tag>
                      {node.durationFromPrevMinutes !== null ? (
                        <Tag color="cyan">距上一站 {node.durationFromPrevMinutes} 分钟</Tag>
                      ) : (
                        <Tag>起点</Tag>
                      )}
                      {node.isAbnormal ? <Tag color="error">异常上报</Tag> : null}
                    </Space>
                    <Typography.Text type="secondary">
                      定位：{node.locationStatus}
                      {node.latitude != null && node.longitude != null
                        ? ` (${node.latitude.toFixed(5)}, ${node.longitude.toFixed(5)})`
                        : ''}
                    </Typography.Text>
                    {node.remark ? (
                      <Typography.Text type="danger">异常备注：{node.remark}</Typography.Text>
                    ) : null}
                    {node.photoFileIds.length > 0 ? (
                      <PatrolPhotoList fileIds={node.photoFileIds} size={64} />
                    ) : null}
                  </Space>
                </Card>
              ),
            }))}
          />
        )}
      </Card>
    </Space>
  );
}
