-- +goose Up
UPDATE sys_role
SET role_name = '付款审批人', update_time = CURRENT_TIMESTAMP
WHERE role_code = 'BOSS' AND is_builtin = 1 AND deleted = 0
  AND role_name = '老板/审批人';

-- Match each default label separately so custom names and remarks survive.
UPDATE wf_flow_def
SET flow_name = CASE WHEN flow_name = '付款申请-老板单级审批'
        THEN '付款申请-付款审批人单级审批' ELSE flow_name END,
    remark = CASE WHEN remark = 'V1.0 默认单级老板审批'
        THEN 'V1.0 默认由付款审批人单级审批' ELSE remark END,
    update_time = CURRENT_TIMESTAMP
WHERE flow_code = 'PAYMENT_DEFAULT' AND biz_type = 'PAYMENT_REQUEST'
  AND version = 1 AND create_by IS NULL AND deleted = 0
  AND (flow_name = '付款申请-老板单级审批' OR remark = 'V1.0 默认单级老板审批');

-- Issued workflow tasks and instance snapshots record the name at submission.
UPDATE wf_node_def AS n
SET node_name = '付款审批人终审'
FROM wf_flow_def AS f, sys_role AS r
WHERE n.flow_def_id = f.id
  AND f.flow_code = 'PAYMENT_DEFAULT' AND f.biz_type = 'PAYMENT_REQUEST'
  AND f.version = 1 AND f.create_by IS NULL AND f.deleted = 0
  AND n.step_order = 1 AND n.node_name = '老板终审'
  AND n.approver_type = 'ROLE' AND n.approver_ref_id = r.id
  AND r.role_code = 'BOSS' AND r.is_builtin = 1 AND r.deleted = 0;

-- +goose Down
-- A rollback cannot distinguish renamed defaults from customer-chosen names.
SELECT 1;
