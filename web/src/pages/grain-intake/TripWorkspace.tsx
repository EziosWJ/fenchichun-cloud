import { useState, type ReactNode } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Steps,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CalendarClock,
  ClipboardList,
  Droplets,
  FileSignature,
  FlaskConical,
  Gauge,
  Phone,
  StickyNote,
  UserRound,
  Users,
  Wheat,
} from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  mainStageLabel,
  ticketCandidates,
  tripAction,
  tripDetail,
  type Trip,
  type TripAction,
  type TripCommand,
} from '../../features/grain-intake/api';
import { granaries } from '../../features/granary/api';
import { inspections as fetchInspections, voidInspection } from '../../features/laboratory/api';
import { PageHeader } from '../../components/PageHeader';
import { getApiErrorMessage } from '../../lib/api/errors';
import { usePermissions } from '../../hooks/usePermissions';
import { formatDateTime } from '../../utils/format';
import { formatTonnes, subtractTonnes } from '../../utils/weight';
import InspectionFormModal from '../laboratory/InspectionFormModal';
import TripEditor from './TripEditor';
import styles from './TripWorkspace.module.css';

function formatMetric(value: string): string {
  if (!value) return '—';
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('zh-CN', { maximumFractionDigits: 6 }) : value;
}

export default function TripWorkspace({ gate = false }: { gate?: boolean }) {
  const { id } = useParams();
  const key = Number(id);
  const navigate = useNavigate();
  const { search } = useLocation();
  const { message, modal } = App.useApp();
  const client = useQueryClient();
  const { has } = usePermissions();
  const canEditTrip = has('grain-intake:trip-edit');
  const canVisual = has('grain-intake:visual');
  const canUnload = has('grain-intake:unload');
  const canTicket = has('grain-intake:ticket');
  const canIssue = has('grain-intake:issue-permit');
  const canApprove = has('grain-intake:approve-permit');
  const canRelease = has('grain-intake:release');
  const canInspect = has('laboratory:inspect');

  const query = useQuery({
    queryKey: ['grain-intake', 'detail', key, gate],
    queryFn: () => tripDetail(key, gate),
    enabled: Number.isSafeInteger(key) && key > 0,
  });

  const [editing, setEditing] = useState(false);
  const [inspectModalOpen, setInspectModalOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const [location, setLocation] = useState('');
  const [visualConclusion, setVisualConclusion] = useState<'accept' | 'reject'>('accept');
  const [visualReason, setVisualReason] = useState('');
  const [visualEditing, setVisualEditing] = useState(false);
  const [ticketNo, setTicketNo] = useState('');
  const [syncFromTicket, setSyncFromTicket] = useState(true);
  const [selectedUnlinkedInspId, setSelectedUnlinkedInspId] = useState<number>();
  const [reasonModal, setReasonModal] = useState<{
    title: string;
    placeholder: string;
    danger?: boolean;
    onConfirm: (reason: string) => Promise<void>;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState('');

  const tripData = query.data?.trip;
  const permitData = query.data?.permit;
  const isFinalLocked = !!(tripData?.exitedAt || tripData?.cancelledAt);
  const hasActivePermit = !!(permitData && permitData.status !== 'revoked');

  const granaryQuery = useQuery({
    queryKey: ['granaries', 'enabled'],
    queryFn: () => granaries({ enabled: true }),
    enabled: !gate && canUnload && !!tripData && !isFinalLocked && !hasActivePermit,
  });

  const ticketOptions = useQuery({
    queryKey: ['grain-intake', 'ticket-candidates', key, tripData?.version],
    queryFn: () => ticketCandidates(key),
    enabled: !gate && canTicket && !!tripData && !isFinalLocked && !hasActivePermit && !tripData.ticketId,
  });

  const unlinkedInspQuery = useQuery({
    queryKey: ['laboratory', 'unlinked-for-trip', tripData?.siteCode, tripData?.plate, tripData?.version],
    queryFn: () =>
      fetchInspections({
        unlinked: true,
        siteCode: tripData?.siteCode,
        plate: tripData?.plate,
        page: 1,
        pageSize: 20,
      }),
    enabled:
      !gate &&
      canEditTrip &&
      !!tripData &&
      tripData.inspectionMethod === 'lab' &&
      !tripData.effectiveInspectionId &&
      !isFinalLocked &&
      !hasActivePermit,
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['grain-intake'] });
    void client.invalidateQueries({ queryKey: ['laboratory'] });
  };

  const action = useMutation({
    mutationFn: ({ trip, kind, input }: { trip: Trip; kind: TripAction; input?: TripCommand }) =>
      tripAction(trip, kind, input),
    onSuccess: () => {
      setActionError('');
      setVisualEditing(false);
      message.success('办理成功');
      refresh();
    },
    onError: (error) => {
      const text = getApiErrorMessage(error);
      setActionError(text);
      message.error(text);
      refresh();
    },
  });

  if (!Number.isSafeInteger(key) || key <= 0) return <Alert type="error" title="流转单地址无效" />;
  if (query.isLoading) return <Card loading />;
  if (query.isError) {
    return (
      <Alert
        type="error"
        title={getApiErrorMessage(query.error)}
        action={<Button onClick={() => void query.refetch()}>重试</Button>}
      />
    );
  }
  if (!query.data) return <Empty description="未找到流转单" />;

  const { trip, permit, ticket, events, ticketWarning } = query.data;
  const effective = query.data.inspections.find(
    (i) => i.id === trip.effectiveInspectionId && i.status === 'confirmed',
  );
  const selectedTicket = ticketOptions.data?.find((c) => c.ticketNo === ticketNo);
  const visual = trip.inspectionMethod === 'visual';
  const mainStage = trip.mainStage || (trip.exitedAt ? 'exited' : 'in_progress');
  const warnings = trip.warnings?.length ? trip.warnings : ticketWarning ? [ticketWarning] : [];

  const ask = (title: string, kind: TripAction, input?: TripCommand, content?: ReactNode) =>
    modal.confirm({
      title,
      content,
      okText: '确认',
      cancelText: '取消',
      onOk: () => action.mutateAsync({ trip, kind, input }).then(() => undefined),
    });

  const openReasonAction = (
    title: string,
    placeholder: string,
    onConfirm: (reason: string) => Promise<void>,
    danger = false,
  ) => {
    setReasonInput('');
    setReasonModal({ title, placeholder, danger, onConfirm });
  };

  const checkTrip = (details: { label: string; children: ReactNode }[], instruction?: string) => (
    <Space orientation="vertical" size="small">
      <Descriptions
        size="small"
        column={1}
        items={[
          { key: 'plate', label: '车牌', children: trip.plate },
          { key: 'trip', label: '流转单号', children: trip.number },
          ...details.map((item) => ({ key: item.label, ...item })),
        ]}
      />
      {instruction && <Typography.Text type="secondary">{instruction}</Typography.Text>}
    </Space>
  );

  const inspReady = visual ? trip.visualConclusion === 'accept' : effective?.conclusion === 'accept';
  const inspRejected = visual ? trip.visualConclusion === 'reject' : effective?.conclusion === 'reject';
  const unloadReady = !!(trip.unloadedAt && trip.unloadingLocation);
  const ticketReady = !!(trip.ticketId && ticket && ticket.status === 'valid');
  const canIssueNow = !gate && canIssue && !isFinalLocked && !hasActivePermit && inspReady && unloadReady && ticketReady;
  const canRejectExit =
    canRelease &&
    !isFinalLocked &&
    !hasActivePermit &&
    inspRejected &&
    !trip.unloadedAt &&
    !trip.ticketId &&
    (visual ? !!trip.visualReason : !!effective?.reason);

  const stepIndex = (() => {
    if (trip.exitedAt) return 4;
    if (hasActivePermit || inspRejected) return 3;
    if (inspReady && unloadReady && ticketReady) return 2;
    return 1;
  })();

  const mainTagColor =
    mainStage === 'cancelled'
      ? 'default'
      : mainStage === 'exited'
        ? 'success'
        : mainStage === 'ready_to_exit'
          ? 'cyan'
          : 'processing';

  return (
    <div className="pageStack">
      <PageHeader
        title={
          <Typography.Text copyable={{ text: trip.number, tooltips: ['复制流转单号', '已复制'] }}>
            {gate ? `出厂核验 · ${trip.number}` : trip.number}
          </Typography.Text>
        }
        meta={<Tag color={mainTagColor}>{mainStageLabel(mainStage, trip.stage)}</Tag>}
        onBack={() =>
          navigate(
            gate
              ? {
                  pathname: '/grain-intake/permits',
                  search: search || (trip.effectiveConclusion === 'reject' ? '?mode=rejections' : ''),
                }
              : '/grain-intake/trips',
          )
        }
        extra={
          !gate && !isFinalLocked ? (
            <Space>
              {canEditTrip && !hasActivePermit && (
                <Button onClick={() => setEditing(true)}>更正登记</Button>
              )}
              {canEditTrip && (
                <Button
                  danger
                  onClick={() =>
                    openReasonAction(
                      `作废流转单 ${trip.number}`,
                      '请填写作废原因（如重复登记、司机临时退货不卸等）',
                      async (reason) => {
                        await action.mutateAsync({ trip, kind: 'cancel', input: { reason } });
                      },
                      true,
                    )
                  }
                >
                  作废流转单
                </Button>
              )}
            </Space>
          ) : undefined
        }
      />

      <section className={styles.stepperCard} aria-label="四项核心事实进度">
        <Steps
          size="small"
          current={stepIndex}
          status={trip.cancelledAt ? 'error' : trip.exitedAt ? 'finish' : 'process'}
          items={[
            { title: '入厂登记' },
            {
              title: inspRejected
                ? '检验拒收'
                : inspReady
                  ? '检验接收'
                  : visual
                    ? '待目测'
                    : '待化验',
              status: inspRejected ? 'error' : inspReady ? 'finish' : 'wait',
            },
            {
              title: unloadReady ? `已卸粮(${trip.unloadingLocation})` : '待卸粮',
              status: unloadReady ? 'finish' : 'wait',
            },
            {
              title: ticketReady ? `已绑磅单(${ticket.ticket.ticketNo})` : '待绑磅单',
              status: ticketReady ? 'finish' : 'wait',
            },
            {
              title: trip.exitedAt
                ? '已出厂'
                : hasActivePermit
                  ? '已开证待放行'
                  : inspRejected
                    ? '拒收待退厂'
                    : '待开证',
              status: trip.exitedAt ? 'finish' : hasActivePermit ? 'process' : 'wait',
            },
          ]}
        />
      </section>

      <div className="pageStack" style={{ gap: 12 }}>
        {actionError && (
          <Alert
            type="error"
            showIcon
            closable
            title="操作未完成"
            description={actionError}
            onClose={() => setActionError('')}
          />
        )}
        {trip.cancelledAt && (
          <Alert
            type="warning"
            showIcon
            title={`流转单已于 ${formatDateTime(trip.cancelledAt)} 作废`}
            description={trip.cancelReason ? `原因：${trip.cancelReason}` : undefined}
          />
        )}
        {trip.exitedAt && (
          <Alert
            type="success"
            showIcon
            title={`已于 ${formatDateTime(trip.exitedAt)} 确认出厂，本趟记录已锁定。`}
          />
        )}
        {warnings.length > 0 && (
          <Alert
            type="warning"
            showIcon
            title="异常提醒（不阻断办理，请核对）"
            description={warnings.join('；')}
          />
        )}

        <Card
          className={styles.summaryCard}
          title={
            <span className={styles.cardTitle}>
              <ClipboardList size={16} aria-hidden />
              本趟摘要
            </span>
          }
        >
          <div className={styles.summary}>
            <div className={styles.identity}>
              <div className={styles.identityMain}>
                <span className={styles.materialIcon} aria-hidden>
                  <Wheat size={18} />
                </span>
                <div className={styles.identityText}>
                  <strong className={styles.material}>{trip.materialName}</strong>
                  <span className={styles.supplier}>
                    <Users size={13} aria-hidden />
                    <span className={styles.supplierLabel}>供应商</span>
                    {trip.partyName || <Tag color="orange">待核实</Tag>}
                  </span>
                </div>
              </div>
              <div className={styles.identityMeta}>
                <span className={styles.metaItem}>
                  <Building2 size={14} aria-hidden />
                  厂区 {trip.siteCode || '未配置'}
                </span>
                <span className={styles.metaItem}>
                  <CalendarClock size={14} aria-hidden />
                  登记 {formatDateTime(trip.createdAt)}
                </span>
              </div>
            </div>
            <div className={styles.infoGrid}>
              <div className={styles.infoItem}>
                <span className={styles.infoIcon} aria-hidden>
                  <UserRound size={15} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>司机 / 车牌</span>
                  <div className={styles.driverLine}>
                    <strong className={styles.infoValue}>{trip.driver || '—'}</strong>
                    <span className={styles.plateSmall}>{trip.plate}</span>
                  </div>
                </div>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoIcon} aria-hidden>
                  <Phone size={15} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>联系电话</span>
                  <strong className={styles.infoValue}>{trip.driverPhone || '—'}</strong>
                </div>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoIcon} aria-hidden>
                  <FileSignature size={15} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>合同编号</span>
                  <strong className={styles.infoValue}>{trip.contractNo || '—'}</strong>
                </div>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoIcon} aria-hidden>
                  <FlaskConical size={15} />
                </span>
                <div className={styles.infoBody}>
                  <span className={styles.infoLabel}>检验方式</span>
                  <strong className={styles.infoValue}>{visual ? '目测' : '化验'}</strong>
                </div>
              </div>
            </div>
            {trip.remark && (
              <div className={styles.remarkCard}>
                <span className={styles.remarkIcon} aria-hidden>
                  <StickyNote size={15} />
                </span>
                <div className={styles.remarkBody}>
                  <span className={styles.remarkLabel}>备注</span>
                  <p className={styles.remarkText}>{trip.remark}</p>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* 1. 检验卡片 */}
        <Card
          size="small"
          title={visual ? '1. 现场目测检验' : '1. 化验检验'}
          extra={
            !gate && !isFinalLocked && !hasActivePermit && (
              <Space>
                {visual && trip.visualInspectedAt && canVisual && !visualEditing && (
                  <Button
                    size="small"
                    onClick={() => {
                      setVisualConclusion(trip.visualConclusion === 'reject' ? 'reject' : 'accept');
                      setVisualReason(trip.visualReason || '');
                      setVisualEditing(true);
                    }}
                  >
                    更正目测
                  </Button>
                )}
                {!visual && effective && canEditTrip && (
                  <Button
                    size="small"
                    onClick={() =>
                      openReasonAction(
                        `解绑化验单 ${effective.number}`,
                        '请填写解绑原因（解绑后化验单可重新关联其他流转单）',
                        async (reason) => {
                          await action.mutateAsync({ trip, kind: 'unlink-inspection', input: { reason } });
                        },
                      )
                    }
                  >
                    解绑化验单
                  </Button>
                )}
                {!visual && effective && canInspect && (
                  <Button
                    size="small"
                    danger
                    onClick={() =>
                      openReasonAction(
                        `作废化验单 ${effective.number}`,
                        '请填写作废原因',
                        async (reason) => {
                          await voidInspection(effective, reason);
                          message.success('化验单已作废');
                          refresh();
                        },
                        true,
                      )
                    }
                  >
                    作废化验单
                  </Button>
                )}
              </Space>
            )
          }
        >
          {visual ? (
            trip.visualInspectedAt && !visualEditing ? (
              <div className={`${styles.resultCard} ${trip.visualConclusion === 'accept' ? styles.resultAccept : styles.resultReject}`}>
                <div className={styles.resultTop}>
                  <Tag color={trip.visualConclusion === 'accept' ? 'green' : 'red'}>
                    {trip.visualConclusion === 'accept' ? '接收' : '拒收'}
                  </Tag>
                  <span className={styles.resultTime}>
                    <CalendarClock size={13} aria-hidden />
                    {formatDateTime(trip.visualInspectedAt)}
                  </span>
                </div>
                <p className={styles.resultReason}>{trip.visualReason || '未填写说明'}</p>
              </div>
            ) : !gate && canVisual && !isFinalLocked && !hasActivePermit ? (
              <Space wrap>
                <Select
                  aria-label="目测结论"
                  value={visualConclusion}
                  onChange={setVisualConclusion}
                  options={[
                    { value: 'accept', label: '接收' },
                    { value: 'reject', label: '拒收' },
                  ]}
                />
                <Input
                  aria-label="目测说明"
                  placeholder={
                    trip.visualInspectedAt
                      ? '请输入更正原因'
                      : visualConclusion === 'reject'
                        ? '请输入拒收原因'
                        : '目测说明（选填）'
                  }
                  maxLength={2000}
                  value={visualReason}
                  onChange={(e) => setVisualReason(e.target.value)}
                  style={{ minWidth: 320 }}
                />
                <Button
                  type="primary"
                  loading={action.isPending}
                  disabled={
                    (visualConclusion === 'reject' && !visualReason.trim()) ||
                    (!!trip.visualInspectedAt && !visualReason.trim())
                  }
                  onClick={() =>
                    action.mutate({
                      trip,
                      kind: 'record-visual',
                      input: { conclusion: visualConclusion, reason: visualReason.trim() },
                    })
                  }
                >
                  {trip.visualInspectedAt ? '保存更正' : '确认目测'}
                </Button>
                {visualEditing && <Button onClick={() => setVisualEditing(false)}>取消</Button>}
              </Space>
            ) : (
              <Empty description="尚未记录目测结果" />
            )
          ) : effective ? (
            <div className={`${styles.resultCard} ${effective.conclusion === 'accept' ? styles.resultAccept : styles.resultReject}`}>
              <div className={styles.resultTop}>
                <div className={styles.resultHeadline}>
                  <Tag color={effective.conclusion === 'accept' ? 'green' : 'red'}>
                    {effective.conclusion === 'accept' ? '接收' : '拒收'}
                  </Tag>
                  <Typography.Text className={styles.resultNumber} copyable={{ text: effective.number }}>
                    {effective.number}
                  </Typography.Text>
                </div>
                <span className={styles.resultTime}>
                  <CalendarClock size={13} aria-hidden />
                  化验时间 {formatDateTime(effective.confirmedAt ?? effective.createdAt)}
                </span>
              </div>
              <div className={styles.metricGrid}>
                <div className={styles.metric}>
                  <span className={styles.metricLabel}>
                    <Droplets size={14} aria-hidden />
                    水分
                  </span>
                  <strong className={styles.metricValue}>
                    {formatMetric(effective.moisture)}
                    <small>%</small>
                  </strong>
                </div>
                <div className={styles.metric}>
                  <span className={styles.metricLabel}>
                    <Gauge size={14} aria-hidden />
                    容量
                  </span>
                  <strong className={styles.metricValue}>
                    {formatMetric(effective.bulkDensity)}
                    <small>g/L</small>
                  </strong>
                </div>
              </div>
              {effective.reason && (
                <div className={styles.reasonBox}>
                  <span>{effective.conclusion === 'reject' ? '拒收原因' : '说明'}</span>
                  <p>{effective.reason}</p>
                </div>
              )}
              {query.data.deductions.length > 0 && (
                <div className={styles.deductions}>
                  <span className={styles.deductionsLabel}>扣减规则</span>
                  <div className={styles.deductionTags}>
                    {query.data.deductions.map((item) => (
                      <Tag key={`${item.ruleCode}-${item.ruleVersion}`}>
                        {item.categoryName}：
                        {item.mode === 'amount'
                          ? `${(item.amountMilliTonne / 1000).toFixed(3)} 吨`
                          : `${((item.rateBp ?? 0) / 100).toFixed(2)}%`}
                      </Tag>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Space orientation="vertical" size="small" style={{ width: '100%' }}>
              <span style={{ color: 'var(--ant-color-text-secondary)' }}>尚未绑定有效化验单</span>
              {!gate && !isFinalLocked && !hasActivePermit && (
                <Space wrap>
                  {canInspect && (
                    <Button type="primary" onClick={() => setInspectModalOpen(true)}>
                      直接录入化验结果
                    </Button>
                  )}
                  {canEditTrip && (unlinkedInspQuery.data?.items.length ?? 0) > 0 && (
                    <Space.Compact>
                      <Select
                        placeholder="选择同车牌未绑定化验单"
                        style={{ minWidth: 280 }}
                        value={selectedUnlinkedInspId}
                        onChange={setSelectedUnlinkedInspId}
                        options={(unlinkedInspQuery.data?.items ?? []).map((item) => ({
                          value: item.id,
                          label: `${item.number} · ${item.conclusion === 'accept' ? '接收' : '拒收'} · 水分 ${item.moisture}%`,
                        }))}
                      />
                      <Button
                        disabled={!selectedUnlinkedInspId || action.isPending}
                        onClick={() =>
                          selectedUnlinkedInspId &&
                          action.mutate({
                            trip,
                            kind: 'link-inspection',
                            input: { inspectionId: selectedUnlinkedInspId },
                          })
                        }
                      >
                        关联化验单
                      </Button>
                    </Space.Compact>
                  )}
                </Space>
              )}
            </Space>
          )}
        </Card>

        {/* 2. 卸货与磅单 */}
        <Card size="small" title="2. 现场卸货与正式磅单">
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <div>
              <Space style={{ marginBottom: 8 }}>
                <strong>实际卸货地点：</strong>
                {trip.unloadedAt ? (
                  <>
                    <Tag color="green">{trip.unloadingLocation}</Tag>
                    <Typography.Text type="secondary">确认于 {formatDateTime(trip.unloadedAt)}</Typography.Text>
                    {!gate && canUnload && !isFinalLocked && !hasActivePermit && (
                      <Button
                        size="small"
                        danger
                        onClick={() =>
                          openReasonAction(
                            '撤回卸货确认',
                            '请填写撤回原因（例如误操作或改为拒收退厂）',
                            async (reason) => {
                              await action.mutateAsync({ trip, kind: 'revoke-unloading', input: { reason } });
                            },
                          )
                        }
                      >
                        撤回卸货
                      </Button>
                    )}
                  </>
                ) : (
                  <Typography.Text type="secondary">尚未确认卸货</Typography.Text>
                )}
              </Space>
              {!gate && canUnload && !isFinalLocked && !hasActivePermit && (
                <div>
                  <Space.Compact style={{ width: '100%', maxWidth: 520 }}>
                    <Select
                      aria-label="实际卸货地点"
                      placeholder={trip.unloadedAt ? '更换卸货仓库' : '选择实际卸货仓库'}
                      style={{ minWidth: 240 }}
                      loading={granaryQuery.isLoading}
                      value={location || undefined}
                      onChange={(value?: string) => setLocation(value ?? '')}
                      options={(granaryQuery.data ?? []).map((g) => ({ value: g.name, label: g.name }))}
                    />
                    <Button
                      type={trip.unloadedAt ? 'default' : 'primary'}
                      disabled={!location.trim() || action.isPending}
                      onClick={() =>
                        action.mutate({ trip, kind: 'confirm-unloading', input: { location } })
                      }
                    >
                      {trip.unloadedAt ? '修改仓位' : '确认卸货'}
                    </Button>
                  </Space.Compact>
                </div>
              )}
            </div>

            <div style={{ borderTop: '1px solid var(--ant-color-border-secondary)', paddingTop: 12 }}>
              <Space style={{ marginBottom: 8 }}>
                <strong>关联正式磅单：</strong>
                {ticket && !gate && canTicket && !isFinalLocked && (
                  <Button
                    size="small"
                    danger
                    onClick={() =>
                      openReasonAction(
                        `解绑磅单 ${ticket.ticket.ticketNo}`,
                        '请填写解绑原因（若已开具出门证将同步自动撤回）',
                        async (reason) => {
                          await action.mutateAsync({ trip, kind: 'unlink-ticket', input: { reason } });
                        },
                      )
                    }
                  >
                    解绑磅单
                  </Button>
                )}
              </Space>

              {ticket ? (
                <Descriptions
                  size="small"
                  column={{ xs: 1, sm: 2, lg: 4 }}
                  items={[
                    { key: 'number', label: '单号', children: ticket.ticket.ticketNo },
                    {
                      key: 'status',
                      label: '状态',
                      children:
                        ticket.status === 'valid' ? (
                          <Tag color="green">有效</Tag>
                        ) : (
                          <Tag color="error">已作废</Tag>
                        ),
                    },
                    { key: 'gross', label: '毛重（吨）', children: formatTonnes(ticket.ticket.finalGross) },
                    { key: 'tare', label: '皮重（吨）', children: formatTonnes(ticket.ticket.finalTare) },
                    {
                      key: 'actualNet',
                      label: '实际净重（吨）',
                      children: subtractTonnes(ticket.ticket.finalGross, ticket.ticket.finalTare),
                    },
                    { key: 'net', label: '扣减后重量（吨）', children: formatTonnes(ticket.ticket.finalNet) },
                    { key: 'first', label: '首磅时间', children: formatDateTime(ticket.ticket.firstConfirmedAt) },
                    { key: 'second', label: '回磅时间', children: formatDateTime(ticket.ticket.secondConfirmedAt) },
                  ]}
                />
              ) : !gate && canTicket && !isFinalLocked && !hasActivePermit ? (
                <Space orientation="vertical" size="small" style={{ width: '100%' }}>
                  <Space wrap>
                    <Select
                      aria-label="选择正式磅单"
                      placeholder="选择同厂区同车牌的入库磅单"
                      style={{ minWidth: 460 }}
                      showSearch
                      optionFilterProp="label"
                      loading={ticketOptions.isLoading}
                      disabled={action.isPending}
                      value={ticketNo || undefined}
                      onChange={(value?: string) => setTicketNo(value ?? '')}
                      options={(ticketOptions.data ?? []).map((c) => {
                        const notes = [...(c.differences ?? []), c.timeWarning].filter(Boolean).join('；');
                        return {
                          value: c.ticketNo,
                          label: `${c.ticketNo}｜${c.materialName}｜${c.partyName || '无供应商'}｜实净 ${subtractTonnes(c.finalGross, c.finalTare)} 吨${notes ? `｜[${notes}]` : ''}`,
                        };
                      })}
                      notFoundContent={ticketOptions.isLoading ? '加载中…' : '暂无同厂区同车牌的未占用入库磅单'}
                    />
                    <Button
                      type="primary"
                      disabled={!selectedTicket || action.isPending}
                      onClick={() =>
                        selectedTicket &&
                        action.mutate({
                          trip,
                          kind: 'link-ticket',
                          input: {
                            ticketSiteCode: selectedTicket.siteCode,
                            ticketNo: selectedTicket.ticketNo,
                            syncFromTicket,
                          },
                        })
                      }
                    >
                      关联磅单
                    </Button>
                  </Space>
                  {selectedTicket && (selectedTicket.differences?.length ?? 0) > 0 && (
                    <Checkbox checked={syncFromTicket} onChange={(e) => setSyncFromTicket(e.target.checked)}>
                      存在差异（{selectedTicket.differences?.join('、')}），关联时自动以磅单为准同步流转单信息
                    </Checkbox>
                  )}
                </Space>
              ) : (
                <Typography.Text type="secondary">尚未关联正式磅单</Typography.Text>
              )}
            </div>
          </Space>
        </Card>

        {/* 3. 出门证与出厂 */}
        <Card
          size="small"
          title="3. 出门证与出厂放行"
          extra={
            !gate && hasActivePermit && permit && !trip.exitedAt && canIssue ? (
              <Button
                size="small"
                danger
                onClick={() =>
                  openReasonAction(
                    `撤回出门证 ${permit.number}`,
                    '请填写撤回原因（撤回后可重新纠错与开证）',
                    async (reason) => {
                      await action.mutateAsync({ trip, kind: 'revoke-permit', input: { reason } });
                    },
                    true,
                  )
                }
              >
                撤回出门证
              </Button>
            ) : undefined
          }
        >
          {permit && permit.status !== 'revoked' ? (
            <Descriptions
              size="small"
              column={{ xs: 1, sm: 2, lg: 4 }}
              items={[
                { key: 'number', label: '出门证号', children: permit.number },
                {
                  key: 'status',
                  label: '状态',
                  children:
                    permit.status === 'approved' ? (
                      <Tag color="green">已生效待放行</Tag>
                    ) : (
                      <Tag color="orange">待审批</Tag>
                    ),
                },
                { key: 'created', label: '开具时间', children: formatDateTime(permit.createdAt) },
                { key: 'approved', label: '生效时间', children: formatDateTime(permit.approvedAt) },
              ]}
            />
          ) : inspRejected ? (
            <Alert type="warning" showIcon title="本趟结论为拒收，无需开具正常出门证，门卫可直接核验退厂。" />
          ) : (
            <Space wrap>
              <Tag color={inspReady ? 'success' : 'default'}>1. 检验接收</Tag>
              <Tag color={unloadReady ? 'success' : 'default'}>2. 卸粮仓位</Tag>
              <Tag color={ticketReady ? 'success' : 'default'}>3. 有效磅单</Tag>
            </Space>
          )}

          <Space wrap style={{ marginTop: 14 }}>
            {canIssueNow && (
              <Button
                type="primary"
                loading={action.isPending}
                onClick={() =>
                  action.mutate({
                    trip,
                    kind: 'issue-permit',
                    input: { autoApprove: true },
                  })
                }
              >
                一键开具出门证
              </Button>
            )}
            {canApprove && permit && permit.status === 'pending' && !isFinalLocked && (
              <Button
                type="primary"
                loading={action.isPending}
                onClick={() =>
                  ask('审批通过该出门证？', 'approve-permit', { permitId: permit.id })
                }
              >
                审批通过
              </Button>
            )}
            {canRelease && permit && permit.status === 'approved' && !isFinalLocked && (
              <Button
                type="primary"
                loading={action.isPending}
                onClick={() =>
                  ask(
                    '确认正常出厂？',
                    'confirm-exit',
                    { basis: 'permit', permitId: permit.id },
                    checkTrip(
                      [
                        { label: '有效出门证', children: permit.number },
                        ...(ticket ? [{ label: '有效磅单', children: ticket.ticket.ticketNo }] : []),
                      ],
                      '确认出厂后本趟记录将不可逆锁定。',
                    ),
                  )
                }
              >
                确认出厂
              </Button>
            )}
            {canRejectExit && (
              <Button
                type="primary"
                danger
                loading={action.isPending}
                onClick={() =>
                  ask(
                    '确认拒收出厂？',
                    'confirm-exit',
                    {
                      basis: 'rejection',
                      inspectionId: effective?.id,
                      inspectionVersion: effective?.version,
                    },
                    checkTrip(
                      [
                        {
                          label: '拒收依据',
                          children: effective
                            ? `化验单 ${effective.number}`
                            : `目测记录 ${formatDateTime(trip.visualInspectedAt)}`,
                        },
                        { label: '拒收原因', children: effective ? effective.reason : trip.visualReason },
                      ],
                      '确认退厂后本趟记录将不可逆锁定。',
                    ),
                  )
                }
              >
                确认拒收出厂
              </Button>
            )}
          </Space>
        </Card>

        {/* 4. 过程日志 */}
        <Card size="small" title="4. 过程留痕记录">
          <Table
            rowKey="id"
            size="small"
            dataSource={events}
            pagination={{ pageSize: 10 }}
            columns={[
              { title: '时间', dataIndex: 'createdAt', render: (v: string) => formatDateTime(v), width: 170 },
              { title: '操作人', dataIndex: 'actorName', render: (v: string) => v || '系统', width: 120 },
              { title: '说明', dataIndex: 'description' },
            ]}
          />
        </Card>
      </div>

      {editing && (
        <TripEditor
          original={trip}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            refresh();
          }}
        />
      )}

      {inspectModalOpen && (
        <InspectionFormModal
          trip={trip}
          open={inspectModalOpen}
          onClose={() => setInspectModalOpen(false)}
          onSaved={() => {
            setInspectModalOpen(false);
            refresh();
          }}
        />
      )}

      <Modal
        open={!!reasonModal}
        title={reasonModal?.title}
        onCancel={() => !action.isPending && setReasonModal(null)}
        okText="确认提交"
        cancelText="取消"
        okButtonProps={{ danger: reasonModal?.danger, disabled: !reasonInput.trim(), loading: action.isPending }}
        onOk={async () => {
          if (!reasonModal || !reasonInput.trim()) return;
          try {
            await reasonModal.onConfirm(reasonInput.trim());
            setReasonModal(null);
          } catch (err) {
            message.error(getApiErrorMessage(err));
          }
        }}
      >
        <Input.TextArea
          rows={3}
          maxLength={2000}
          placeholder={reasonModal?.placeholder}
          value={reasonInput}
          onChange={(e) => setReasonInput(e.target.value)}
        />
      </Modal>
    </div>
  );
}
