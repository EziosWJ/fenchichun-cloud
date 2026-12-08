import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, AutoComplete, Button, Checkbox, Col, Form, Input, Modal, Row, Select, Tag } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { materials, parties, sites } from '../../features/weighbridge/api';
import { saveTrip, tripDefaults, trips, type Trip, type TripDetail, type TripInput } from '../../features/grain-intake/api';
import { inspections } from '../../features/laboratory/api';
import { getApiErrorMessage } from '../../lib/api/errors';
import { isValidPlate, normalizePlate } from '../../utils/plate';
const blank: TripInput = { siteCode: '', plate: '', materialCode: '', partyCode: '', driver: '', driverPhone: '', contractNo: '', remark: '' };

function Section({ children }: { children: string }) {
  return <div className="sectionTitle" style={{ margin: '4px 0 12px' }}>{children}</div>;
}

export default function TripEditor({ original, onClose, onSaved }: { original?: Trip; onClose: () => void; onSaved: (value: TripDetail) => void }) {
  const { message, modal } = App.useApp();
  const client = useQueryClient();
  const [form] = Form.useForm<TripInput>();
  const createRequestId = useRef(`${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
  const materialCode = Form.useWatch('materialCode', form);
  const watchSiteCode = Form.useWatch('siteCode', form);
  const watchPlate = Form.useWatch('plate', form);
  const [plateKeyword, setPlateKeyword] = useState(original?.plate ?? '');
  const [selectedInspectionId, setSelectedInspectionId] = useState<number | undefined>();
  const siteQuery = useQuery({ queryKey: ['weighbridge', 'sites'], queryFn: sites });
  const materialQuery = useQuery({ queryKey: ['weighbridge', 'materials'], queryFn: materials });
  const partyQuery = useQuery({ queryKey: ['weighbridge', 'parties'], queryFn: parties });
  const defaultsQuery = useQuery({ queryKey: ['grain-intake', 'trip-defaults'], queryFn: tripDefaults, enabled: !original });
  useEffect(() => {
    if (!original && defaultsQuery.data?.siteCode && !form.getFieldValue('siteCode')) {
      form.setFieldValue('siteCode', defaultsQuery.data.siteCode);
    }
  }, [defaultsQuery.data, form, original]);
  const unlinkedQuery = useQuery({
    queryKey: ['laboratory', 'unlinked', watchSiteCode, watchPlate],
    queryFn: () => inspections({ unlinked: true, siteCode: watchSiteCode, plate: watchPlate, page: 1, pageSize: 5 }),
    enabled: !original && !!watchSiteCode && isValidPlate(watchPlate ?? ''),
  });
  const unlinkedInspection = unlinkedQuery.data?.items?.[0];
  useEffect(() => {
    if (unlinkedInspection) {
      setSelectedInspectionId(unlinkedInspection.id);
    } else {
      setSelectedInspectionId(undefined);
    }
  }, [unlinkedInspection]);
  const deferredPlate = useDeferredValue(plateKeyword.trim());
  const recentTrips = useQuery({
    queryKey: ['grain-intake', 'trips', 'plate-options', deferredPlate],
    queryFn: () => trips({ page: 1, pageSize: 10, keyword: deferredPlate }),
    enabled: deferredPlate.length > 0,
  });
  const plateOptions = useMemo(() => {
    const seen = new Set<string>();
    const needle = deferredPlate.toLowerCase();
    return (recentTrips.data?.items ?? [])
      .filter((item) => item.plate && item.plate.toLowerCase().includes(needle))
      .filter((item) => { if (seen.has(item.plate)) return false; seen.add(item.plate); return true; })
      .map((item) => ({ value: item.plate, label: `${item.plate} · ${item.materialName}${item.partyName ? ` · ${item.partyName}` : ''}` }));
  }, [recentTrips.data, deferredPlate]);
  const applyPlate = (value: string) => {
    const matched = recentTrips.data?.items.find((item) => item.plate === value);
    if (matched) form.setFieldsValue({ siteCode: matched.siteCode, materialCode: matched.materialCode, partyCode: matched.partyCode || undefined, driver: matched.driver, driverPhone: matched.driverPhone });
  };
  const save = useMutation({
    mutationFn: (v: TripInput) => saveTrip({
      ...blank,
      ...v,
      partyCode: v.partyCode || '',
      clientRequestId: original ? undefined : createRequestId.current,
      inspectionId: !original ? selectedInspectionId : undefined,
    }, original),
    onSuccess: (value) => { message.success('流转单已保存'); void client.invalidateQueries({ queryKey: ['grain-intake'] }); void client.invalidateQueries({ queryKey: ['laboratory'] }); onSaved(value); },
  });
  const cancel = () => {
    if (save.isPending) return;
    if (!form.isFieldsTouched()) {
      onClose();
      return;
    }
    modal.confirm({
      title: '放弃本次填写？',
      content: '已填写的登记信息尚未保存。',
      okText: '放弃填写',
      cancelText: '继续填写',
      okButtonProps: { danger: true },
      onOk: onClose,
    });
  };
  const error = siteQuery.error ?? materialQuery.error ?? partyQuery.error;
  return <Modal title={original ? `更正 ${original.number}` : '登记流转单'} open mask={{ closable: false }} keyboard={false} onCancel={cancel} onOk={() => form.submit()} okText="保存登记" confirmLoading={save.isPending} width={720}>
    {error && <Alert type="error" title={getApiErrorMessage(error)} action={<Button onClick={() => { void siteQuery.refetch(); void materialQuery.refetch(); void partyQuery.refetch(); }}>重试资料加载</Button>} />}
    {save.isError && <Alert type="error" showIcon title={getApiErrorMessage(save.error)} />}
    <Form form={form} layout="vertical" initialValues={{ ...(original ?? blank), partyCode: original?.partyCode || undefined }} disabled={save.isPending} onFinish={(values) => { if (!save.isPending) save.mutate(values); }}>
      <Section>车辆与来源</Section>
      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item name="siteCode" label="厂区" rules={[{ required: true, message: '请选择厂区' }]}><Select placeholder="请选择厂区" loading={siteQuery.isLoading} options={(siteQuery.data ?? []).filter((v) => v.enabled || v.code === original?.siteCode).map((v) => ({ value: v.code, label: v.name, disabled: !v.enabled }))} /></Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item name="plate" label="车牌号" normalize={(value?: string) => normalizePlate(value ?? '')} rules={[{ required: true, whitespace: true, message: '请输入车牌号' }, { validator: (_, value?: string) => !value || isValidPlate(value) ? Promise.resolve() : Promise.reject(new Error('请输入正确的车牌号，例如 晋A12345')) }]}><AutoComplete allowClear maxLength={8} placeholder="例如 晋A12345" options={plateOptions} onSearch={setPlateKeyword} onSelect={applyPlate} notFoundContent={recentTrips.isFetching ? '正在查询…' : undefined} /></Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item name="materialCode" label="货品（物料）" rules={[{ required: true, message: '请选择货品' }]} extra={materialCode ? `检验方式：${original?.materialCode === materialCode ? (original.inspectionMethod === 'visual' ? '目测' : '化验') : (materialQuery.data?.find((v) => v.code === materialCode)?.inspectionMethod === 'visual' ? '目测' : '化验')}` : undefined}><Select showSearch optionFilterProp="label" placeholder="请选择货品" loading={materialQuery.isLoading} options={(materialQuery.data ?? []).filter((v) => v.enabled || v.code === original?.materialCode).map((v) => ({ value: v.code, label: v.name, disabled: !v.enabled }))} /></Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item name="partyCode" label="供应商（选填）" extra="留空按待核实登记，可在更正登记时补选。"><Select allowClear showSearch optionFilterProp="label" placeholder="待核实" loading={partyQuery.isLoading} options={(partyQuery.data ?? []).filter((v) => v.isSupplier && (v.enabled || v.code === original?.partyCode)).map((v) => ({ value: v.code, label: v.name, disabled: !v.enabled }))} /></Form.Item>
        </Col>
      </Row>
      <Section>其他信息（选填）</Section>
      <Row gutter={16}>
        <Col xs={24} sm={12}><Form.Item name="driver" label="司机姓名"><Input maxLength={100} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="driverPhone" label="联系电话"><Input maxLength={50} /></Form.Item></Col>
      </Row>
      <Form.Item name="contractNo" label="合同编号"><Input maxLength={100} /></Form.Item>
      {!original && unlinkedInspection && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title={
            <Checkbox
              checked={selectedInspectionId === unlinkedInspection.id}
              onChange={(e) => setSelectedInspectionId(e.target.checked ? unlinkedInspection.id : undefined)}
            >
              发现同车牌未绑定化验单 <Tag>{unlinkedInspection.number}</Tag>（{unlinkedInspection.conclusion === 'accept' ? '接收' : '拒收'} · 水分 {unlinkedInspection.moisture}% · 容量 {unlinkedInspection.bulkDensity} g/L），保存时自动关联
            </Checkbox>
          }
        />
      )}
      <Form.Item name="remark" label="备注" style={{ marginBottom: 0 }}><Input.TextArea maxLength={2000} /></Form.Item>
    </Form>
  </Modal>;
}
