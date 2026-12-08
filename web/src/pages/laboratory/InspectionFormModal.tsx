import { useEffect, useState } from 'react';
import { Building2, FileText, Truck, Users, Wheat } from 'lucide-react';
import { Alert, App, Button, Col, Descriptions, Form, Input, InputNumber, Modal, Row, Select, Space, Tooltip, Typography } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { Trip } from '../../features/grain-intake/api';
import { createInspection } from '../../features/laboratory/api';
import { deductionPreview } from '../../features/deduction/api';
import { materials, parties, sites } from '../../features/weighbridge/api';
import { getApiErrorMessage } from '../../lib/api/errors';
import { isValidPlate, normalizePlate } from '../../utils/plate';
import styles from './InspectionModal.module.css';

interface Values {
  siteCode?: string;
  plate?: string;
  materialCode?: string;
  partyCode?: string;
  moisture: string;
  bulkDensity: string;
  reason: string;
  remark: string;
}

const blank: Values = { moisture: '', bulkDensity: '', reason: '', remark: '' };
const decimal = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,2})?$/;

function formatRate(rateBp: number) {
  return `${(rateBp / 100).toFixed(2)}%`;
}

/**
 * 化验结果录入：身份信息来自流转单，只读展示；拒收原因默认隐藏。
 * 每趟只允许一张未作废的化验单，提交即生效。容量只作为化验指标展示，不参与扣减；
 * 杂质现场无法检测，改由称重台二次称重时录入。
 */
export default function InspectionFormModal({ trip, open, onClose, onSaved }: {
  trip?: Trip;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<Values>();
  const moisture = Form.useWatch('moisture', form);
  const watchMaterialCode = Form.useWatch('materialCode', form);
  const [previewMoisture, setPreviewMoisture] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const isStandalone = !trip;
  const canReject = !trip?.unloadedAt;
  const siteQuery = useQuery({ queryKey: ['weighbridge', 'sites'], queryFn: sites, enabled: isStandalone && open });
  const materialQuery = useQuery({ queryKey: ['weighbridge', 'materials'], queryFn: materials, enabled: isStandalone && open });
  const partyQuery = useQuery({ queryKey: ['weighbridge', 'parties'], queryFn: parties, enabled: isStandalone && open });
  const save = useMutation({
    mutationFn: createInspection,
    onSuccess: () => { message.success('化验结果已保存并生效'); onSaved(); },
    onError: (error) => message.error(getApiErrorMessage(error)),
  });
  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewMoisture(typeof moisture === 'string' ? moisture.trim() : ''), 400);
    return () => window.clearTimeout(timer);
  }, [moisture]);
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setPreviewMoisture('');
    setRejecting(false);
  }, [open, form]);
  const activeMaterialCode = trip?.materialCode ?? watchMaterialCode ?? '';
  const currentMoisture = moisture?.trim() ?? '';
  const moistureValid = decimal.test(currentMoisture) && Number(currentMoisture) <= 100;
  const previewReady = moistureValid && currentMoisture === previewMoisture && !!activeMaterialCode;
  const preview = useQuery({
    queryKey: ['deduction-preview', activeMaterialCode, previewMoisture],
    queryFn: () => deductionPreview(activeMaterialCode, previewMoisture),
    enabled: previewReady,
    retry: false,
    staleTime: 30_000,
  });
  const previewItems = preview.data ?? [];
  const previewMoistureValue = previewItems[0]?.basisValue || previewMoisture;
  const previewRates = previewItems.map((item) => formatRate(item.rateBp ?? 0)).join('、');
  const submit = (values: Values) => {
    if (save.isPending) return;
    const conclusion = rejecting ? 'reject' : 'accept';
    if (conclusion === 'reject' && !canReject) {
      message.error('已确认卸粮，不能判为拒收；请先撤回卸粮');
      return;
    }
    save.mutate({
      tripId: trip?.id ?? null,
      siteCode: trip ? undefined : values.siteCode,
      plate: trip ? undefined : values.plate,
      materialCode: trip ? undefined : values.materialCode,
      partyCode: trip ? undefined : (values.partyCode || ''),
      moisture: values.moisture,
      bulkDensity: values.bulkDensity,
      conclusion,
      reason: conclusion === 'reject' ? values.reason.trim() : '',
      remark: values.remark ?? '',
    });
  };
  return <Modal
    open={open}
    onCancel={() => { if (!save.isPending) onClose(); }}
    mask={{ closable: false }}
    keyboard={false}
    title={trip ? '录入化验结果' : '独立录入化验单（无需流转单）'}
    width={780}
    destroyOnHidden
    footer={rejecting
      ? <Space><Button disabled={save.isPending} onClick={() => setRejecting(false)}>返回</Button><Button danger loading={save.isPending} onClick={() => form.submit()}>确认拒收</Button></Space>
      : <Space><Button disabled={save.isPending} onClick={onClose}>取消</Button>{canReject && <Button danger disabled={save.isPending} onClick={() => setRejecting(true)}>拒收</Button>}<Button type="primary" loading={save.isPending} onClick={() => form.submit()}>确认接收</Button></Space>}
  >
    {save.isError && <Alert type="error" title={getApiErrorMessage(save.error)} />}
    {!canReject && <Alert type="info" title="已确认卸粮，重录只能选择接收。" />}
    <Form form={form} layout="vertical" initialValues={blank} disabled={save.isPending} onFinish={submit} scrollToFirstError={{ focus: true }}>
      <div className={styles.detail}>
        {trip ? (
          <div className={styles.identity}>
            <div className={styles.identityItem} title="流转单号 / 车次">
              <span className={styles.identityIcon} aria-hidden><FileText size={15} /></span>
              <div className={styles.identityValue}><Typography.Text copyable={{ text: trip.number }}>{trip.number}</Typography.Text></div>
            </div>
            <div className={styles.identityItem} title="粮种">
              <span className={styles.identityIcon} aria-hidden><Wheat size={15} /></span>
              <strong className={`${styles.identityValue} ${styles.identityMaterial}`}>{trip.materialName}</strong>
            </div>
            <div className={styles.identityItem} title="车牌">
              <span className={styles.identityIcon} aria-hidden><Truck size={15} /></span>
              <strong className={`${styles.identityValue} ${styles.identityPlate}`}>{trip.plate}</strong>
            </div>
            <div className={`${styles.identityItem} ${styles.identitySupplier}`} title="供应商">
              <span className={styles.identityIcon} aria-hidden><Users size={15} /></span>
              <strong className={styles.identityValue} title={trip.partyName}>{trip.partyName || '待核实'}</strong>
            </div>
            <div className={styles.identityItem} title="厂区">
              <span className={styles.identityIcon} aria-hidden><Building2 size={15} /></span>
              <strong className={styles.identityValue}>{trip.siteCode}</strong>
            </div>
          </div>
        ) : (
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="siteCode" label="厂区" rules={[{ required: true, message: '请选择厂区' }]}>
                <Select placeholder="请选择厂区" loading={siteQuery.isLoading} options={(siteQuery.data ?? []).filter((v) => v.enabled).map((v) => ({ value: v.code, label: v.name }))} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="plate" label="车牌号" normalize={(v?: string) => normalizePlate(v ?? '')} rules={[{ required: true, whitespace: true, message: '请输入车牌号' }, { validator: (_, v?: string) => !v || isValidPlate(v) ? Promise.resolve() : Promise.reject(new Error('车牌号格式不正确')) }]}>
                <Input maxLength={8} placeholder="例如 晋A12345" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="materialCode" label="粮种" rules={[{ required: true, message: '请选择粮种' }]}>
                <Select showSearch optionFilterProp="label" placeholder="请选择粮种" loading={materialQuery.isLoading} options={(materialQuery.data ?? []).filter((v) => v.enabled && v.inspectionMethod !== 'visual').map((v) => ({ value: v.code, label: v.name }))} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="partyCode" label="供应商（选填）">
                <Select allowClear showSearch optionFilterProp="label" placeholder="待核实（可留空）" loading={partyQuery.isLoading} options={(partyQuery.data ?? []).filter((v) => v.isSupplier && v.enabled).map((v) => ({ value: v.code, label: v.name }))} />
              </Form.Item>
            </Col>
          </Row>
        )}
        <section className={styles.resultCard}>
          <div className={styles.resultHead}>
            <h3>检测结果</h3>
            <span className={styles.resultHeadNote}>水分用于匹配扣减规则，容量仅作化验记录</span>
          </div>
          <div className={styles.resultGrid}>
            <Form.Item className={styles.resultField} name="moisture" label="水分（%）" rules={[{ required: true, message: '请填写水分' }]}>
              <InputNumber stringMode min="0" max="100" precision={2} suffix="%" />
            </Form.Item>
            <Form.Item className={styles.resultField} name="bulkDensity" label="容量（g/L）" rules={[{ required: true, message: '请填写容量' }]}>
              <InputNumber stringMode min="0.01" max="999999.99" precision={2} suffix="g/L" />
            </Form.Item>
          </div>
          <div className={styles.preview}>
            <div className={styles.previewTitle}>水分扣减</div>
            {!moisture ? <span className={styles.previewHint}>填写水分后自动匹配扣减规则</span>
              : !moistureValid ? <span className={styles.previewHint}>请填写 0 至 100 的水分</span>
              : !previewReady || preview.isFetching ? <span className={styles.previewHint}>正在匹配扣减规则…</span>
              : preview.isError ? <span className={styles.previewError}>扣减规则查询失败：{getApiErrorMessage(preview.error)}</span>
              : previewItems.length > 0
                ? <>
                    <div className={styles.previewSummary}>
                      <span className={styles.previewCurrent}>当前 <strong>{previewMoistureValue}%</strong></span>
                      <span className={styles.previewArrow} aria-hidden>→</span>
                      <span className={styles.previewRateLabel}>净重扣减比例</span>
                      <strong className={styles.previewRate}>{previewRates}</strong>
                      <Tooltip title="按最终净重折算；比例来自当前物料的区间规则。">
                        <button type="button" className={styles.previewHelp} aria-label="净重扣减比例说明">?</button>
                      </Tooltip>
                    </div>
                  </>
                : <span className={styles.previewHint}>当前数值未匹配到扣减规则</span>}
          </div>
          {rejecting && <Form.Item name="reason" label="拒收原因" extra="门卫出厂核验时会看到此原因。" rules={[{ required: true, whitespace: true, message: '请填写拒收原因' }]} style={{ marginTop: 14, marginBottom: 0 }}><Input.TextArea maxLength={2000} rows={2} placeholder="请填写拒收原因" /></Form.Item>}
        </section>
        {trip && (trip.driver || trip.driverPhone || trip.contractNo) && <section className={styles.infoCard}>
          <div className={styles.sectionTitle}>其他信息</div>
          <Descriptions size="small" layout="vertical" column={{ xs: 1, sm: 2 }} items={[
            { key: 'driver', label: '司机', children: `${trip.driver || '—'} ${trip.driverPhone}` },
            { key: 'contract', label: '合同编号', children: trip.contractNo || '—' },
          ]} />
        </section>}
        <Form.Item className={styles.remarkSection} name="remark" label="备注（选填）"><Input.TextArea maxLength={2000} rows={2} placeholder="补充化验或现场情况" /></Form.Item>
        <Typography.Text type="secondary">确认接收或拒收后，本次化验结果立即生效。</Typography.Text>
      </div>
    </Form>
  </Modal>;
}
