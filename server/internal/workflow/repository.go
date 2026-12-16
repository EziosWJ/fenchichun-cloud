package workflow

import (
	"context"
	"errors"
	"fenchichun.local/server/internal/notification"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Repository struct {
	messages *notification.Repository
	db       *gorm.DB
}

func (r *Repository) WithMessages(m *notification.Repository) *Repository { r.messages = m; return r }

func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

func (r *Repository) HasPermission(ctx context.Context, userID int64, permCode string) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).
		Table("sys_user_role ur").
		Joins("JOIN sys_role r ON r.id = ur.role_id AND r.deleted = 0 AND r.status = 1").
		Joins("LEFT JOIN sys_role_menu rm ON rm.role_id = r.id").
		Joins("LEFT JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.status = 1").
		Where("ur.user_id = ? AND (r.role_code = 'ADMIN' OR m.permission_code = ?)", userID, permCode).
		Count(&count).Error
	return count > 0, err
}

func (r *Repository) ListFlows(ctx context.Context, bizType string, page, pageSize int) (FlowPage, error) {
	q := r.db.WithContext(ctx).Model(&FlowDef{}).Where("deleted = 0")
	if bizType != "" {
		q = q.Where("biz_type = ?", bizType)
	}
	var res FlowPage
	res.Page, res.PageSize = page, pageSize
	if err := q.Count(&res.Total).Error; err != nil {
		return res, err
	}
	if err := q.Order("priority ASC, id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&res.Records).Error; err != nil {
		return res, err
	}
	if len(res.Records) > 0 {
		ids := make([]int64, len(res.Records))
		for i := range res.Records {
			ids[i] = res.Records[i].ID
		}
		var nodes []NodeDef
		if err := r.db.WithContext(ctx).Where("flow_def_id IN ?", ids).Order("step_order ASC").Find(&nodes).Error; err != nil {
			return res, err
		}
		nodeMap := make(map[int64][]NodeDef, len(ids))
		for _, n := range nodes {
			nodeMap[n.FlowDefID] = append(nodeMap[n.FlowDefID], n)
		}
		for i := range res.Records {
			res.Records[i].Nodes = nodeMap[res.Records[i].ID]
		}
	}
	return res, nil
}

func (r *Repository) FindFlow(ctx context.Context, id int64) (*FlowDef, error) {
	var flow FlowDef
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&flow).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := r.db.WithContext(ctx).Where("flow_def_id = ?", flow.ID).Order("step_order ASC").Find(&flow.Nodes).Error; err != nil {
		return nil, err
	}
	return &flow, nil
}

func (r *Repository) ListActiveFlows(ctx context.Context, bizType string) ([]FlowDef, error) {
	var flows []FlowDef
	err := r.db.WithContext(ctx).
		Where("biz_type = ? AND is_active = TRUE AND deleted = 0", bizType).
		Order("priority ASC, version DESC, id DESC").
		Find(&flows).Error
	if err != nil || len(flows) == 0 {
		return flows, err
	}
	ids := make([]int64, len(flows))
	for i := range flows {
		ids[i] = flows[i].ID
	}
	var nodes []NodeDef
	if err := r.db.WithContext(ctx).Where("flow_def_id IN ?", ids).Order("step_order ASC").Find(&nodes).Error; err != nil {
		return nil, err
	}
	nodeMap := make(map[int64][]NodeDef, len(ids))
	for _, n := range nodes {
		nodeMap[n.FlowDefID] = append(nodeMap[n.FlowDefID], n)
	}
	for i := range flows {
		flows[i].Nodes = nodeMap[flows[i].ID]
	}
	return flows, nil
}

func (r *Repository) CreateFlow(ctx context.Context, flow FlowDef, nodes []NodeDef) (FlowDef, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var maxVer int
		if err := tx.Model(&FlowDef{}).Where("flow_code = ?", flow.FlowCode).Select("COALESCE(MAX(version), 0)").Scan(&maxVer).Error; err != nil {
			return err
		}
		flow.Version = maxVer + 1
		if err := tx.Create(&flow).Error; err != nil {
			return err
		}
		for i := range nodes {
			nodes[i].FlowDefID = flow.ID
			if err := tx.Create(&nodes[i]).Error; err != nil {
				return err
			}
		}
		flow.Nodes = nodes
		return nil
	})
	return flow, err
}

func (r *Repository) UpdateFlow(ctx context.Context, id int64, flow FlowDef, nodes []NodeDef) (FlowDef, error) {
	var created FlowDef
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var old FlowDef
		if err := tx.Where("id = ? AND deleted = 0", id).Take(&old).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if err := tx.Model(&FlowDef{}).Where("id = ?", id).Updates(map[string]any{
			"is_active": false,
			"update_by": flow.UpdateBy,
		}).Error; err != nil {
			return err
		}
		var maxVer int
		if err := tx.Model(&FlowDef{}).Where("flow_code = ?", old.FlowCode).Select("COALESCE(MAX(version), 0)").Scan(&maxVer).Error; err != nil {
			return err
		}
		created = FlowDef{
			FlowCode:       old.FlowCode,
			FlowName:       flow.FlowName,
			BizType:        old.BizType,
			Version:        maxVer + 1,
			IsActive:       flow.IsActive,
			MatchCondition: flow.MatchCondition,
			Priority:       flow.Priority,
			Remark:         flow.Remark,
			CreateBy:       flow.UpdateBy,
			UpdateBy:       flow.UpdateBy,
		}
		if err := tx.Create(&created).Error; err != nil {
			return err
		}
		for i := range nodes {
			nodes[i].FlowDefID = created.ID
			if err := tx.Create(&nodes[i]).Error; err != nil {
				return err
			}
		}
		created.Nodes = nodes
		return nil
	})
	return created, err
}

func (r *Repository) SetFlowActive(ctx context.Context, id int64, active bool, actorID int64) error {
	res := r.db.WithContext(ctx).Model(&FlowDef{}).Where("id = ? AND deleted = 0", id).Updates(map[string]any{
		"is_active": active,
		"update_by": actorID,
	})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) ResolveDeptLeader(ctx context.Context, deptID int64) (*int64, error) {
	var row struct {
		LeaderUserID *int64 `gorm:"column:leader_user_id"`
	}
	err := r.db.WithContext(ctx).Table("sys_dept").Select("leader_user_id").Where("id = ? AND deleted = 0", deptID).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNoDeptLeader
	}
	if err != nil {
		return nil, err
	}
	return row.LeaderUserID, nil
}

func (r *Repository) ResolveRoleUsers(ctx context.Context, roleID int64) ([]int64, error) {
	var userIDs []int64
	err := r.db.WithContext(ctx).
		Table("sys_user_role ur").
		Joins("JOIN sys_user u ON u.id = ur.user_id").
		Where("ur.role_id = ? AND u.deleted = 0 AND u.status = 1", roleID).
		Pluck("ur.user_id", &userIDs).Error
	return userIDs, err
}

func (r *Repository) CreateInstanceWithTasks(ctx context.Context, inst Instance, tasks []Task) (Instance, error) {
	var notify func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&inst).Error; err != nil {
			return err
		}
		for i := range tasks {
			tasks[i].InstanceID = inst.ID
			if err := tx.Create(&tasks[i]).Error; err != nil {
				return err
			}
		}
		inst.Tasks = tasks
		var err error
		notify, err = r.recordProgress(ctx, tx, inst, tasks, "", "")
		return err
	})
	if err == nil && notify != nil {
		notify()
	}
	return inst, err
}

func (r *Repository) FindInstance(ctx context.Context, id int64) (*Instance, error) {
	var inst Instance
	err := r.db.WithContext(ctx).Where("id = ?", id).Take(&inst).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var tasks []Task
	if err := r.db.WithContext(ctx).
		Table("wf_task t").
		Select("t.*, u.nickname AS assignee_name").
		Joins("LEFT JOIN sys_user u ON u.id = t.assignee_id").
		Where("t.instance_id = ?", inst.ID).
		Order("t.step_order ASC, t.id ASC").
		Scan(&tasks).Error; err != nil {
		return nil, err
	}
	inst.Tasks = tasks
	return &inst, nil
}

func (r *Repository) FindTask(ctx context.Context, taskID int64) (*Task, *Instance, error) {
	var task Task
	err := r.db.WithContext(ctx).Where("id = ?", taskID).Take(&task).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	inst, err := r.FindInstance(ctx, task.InstanceID)
	if err != nil {
		return nil, nil, err
	}
	return &task, inst, nil
}

func (r *Repository) ApproveTask(ctx context.Context, taskID int64, actorID int64, comment string, nextStep int, nextTasks []Task, finishStatus string) (*Instance, error) {
	var updated Instance
	var notify func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var task Task
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", taskID).Take(&task).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if task.AssigneeID != actorID {
			return ErrForbidden
		}
		if task.Status != TaskStatusPending {
			return ErrInvalidState
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", task.InstanceID).Take(&updated).Error; err != nil {
			return err
		}
		if updated.Status != InstanceStatusRunning {
			return ErrInvalidState
		}
		now := time.Now()
		if err := tx.Model(&Task{}).Where("id = ?", task.ID).Updates(map[string]any{
			"status":   TaskStatusApproved,
			"comment":  comment,
			"acted_at": now,
		}).Error; err != nil {
			return err
		}
		if nextStep > updated.CurrentStep || finishStatus != "" {
			if err := tx.Model(&Task{}).Where("instance_id = ? AND step_order = ? AND id <> ? AND status = ?",
				updated.ID, task.StepOrder, task.ID, TaskStatusPending).
				Updates(map[string]any{"status": TaskStatusCancelled, "acted_at": now}).Error; err != nil {
				return err
			}
		}
		if finishStatus != "" {
			if err := tx.Model(&Instance{}).Where("id = ?", updated.ID).Updates(map[string]any{
				"status":      finishStatus,
				"finished_at": now,
			}).Error; err != nil {
				return err
			}
			updated.Status = finishStatus
			updated.FinishedAt = &now
		} else if nextStep > updated.CurrentStep {
			if err := tx.Model(&Instance{}).Where("id = ?", updated.ID).Update("current_step", nextStep).Error; err != nil {
				return err
			}
			updated.CurrentStep = nextStep
			for i := range nextTasks {
				nextTasks[i].InstanceID = updated.ID
				if err := tx.Create(&nextTasks[i]).Error; err != nil {
					return err
				}
			}
			updated.Tasks = nextTasks
		}
		var err error
		notify, err = r.recordProgress(ctx, tx, updated, nextTasks, finishStatus, "")
		return err
	})
	if err == nil && notify != nil {
		notify()
	}
	return &updated, err
}

func (r *Repository) RejectTask(ctx context.Context, taskID int64, actorID int64, comment string) (*Instance, error) {
	var updated Instance
	var notify func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var task Task
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", taskID).Take(&task).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if task.AssigneeID != actorID {
			return ErrForbidden
		}
		if task.Status != TaskStatusPending {
			return ErrInvalidState
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", task.InstanceID).Take(&updated).Error; err != nil {
			return err
		}
		if updated.Status != InstanceStatusRunning {
			return ErrInvalidState
		}
		now := time.Now()
		if err := tx.Model(&Task{}).Where("id = ?", task.ID).Updates(map[string]any{
			"status":   TaskStatusRejected,
			"comment":  comment,
			"acted_at": now,
		}).Error; err != nil {
			return err
		}
		if err := tx.Model(&Task{}).Where("instance_id = ? AND id <> ? AND status = ?", updated.ID, task.ID, TaskStatusPending).
			Updates(map[string]any{"status": TaskStatusCancelled, "acted_at": now}).Error; err != nil {
			return err
		}
		if err := tx.Model(&Instance{}).Where("id = ?", updated.ID).Updates(map[string]any{
			"status":      InstanceStatusRejected,
			"finished_at": now,
		}).Error; err != nil {
			return err
		}
		updated.Status = InstanceStatusRejected
		updated.FinishedAt = &now
		var err error
		notify, err = r.recordProgress(ctx, tx, updated, nil, InstanceStatusRejected, comment)
		return err
	})
	if err == nil && notify != nil {
		notify()
	}
	return &updated, err
}

func (r *Repository) WithdrawInstance(ctx context.Context, instanceID int64, actorID int64) (*Instance, error) {
	var updated Instance
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", instanceID).Take(&updated).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if updated.ApplicantID != actorID {
			return ErrForbidden
		}
		if updated.Status != InstanceStatusRunning {
			return ErrInvalidState
		}
		now := time.Now()
		if err := tx.Model(&Task{}).Where("instance_id = ? AND status = ?", updated.ID, TaskStatusPending).
			Updates(map[string]any{"status": TaskStatusCancelled, "acted_at": now}).Error; err != nil {
			return err
		}
		if err := tx.Model(&Instance{}).Where("id = ?", updated.ID).Updates(map[string]any{
			"status":      InstanceStatusWithdrawn,
			"finished_at": now,
		}).Error; err != nil {
			return err
		}
		updated.Status = InstanceStatusWithdrawn
		updated.FinishedAt = &now
		return nil
	})
	return &updated, err
}

func (r *Repository) ListTasksByAssignee(ctx context.Context, assigneeID int64, statusFilter []string, page, pageSize int) (TaskPage, error) {
	q := r.db.WithContext(ctx).
		Table("wf_task t").
		Joins("JOIN wf_instance i ON i.id = t.instance_id").
		Where("t.assignee_id = ? AND t.status IN ?", assigneeID, statusFilter)

	var res TaskPage
	res.Page, res.PageSize = page, pageSize
	if err := q.Count(&res.Total).Error; err != nil {
		return res, err
	}
	var rows []PendingTaskItem
	err := q.Select("t.id AS task_id, t.instance_id, t.step_order, t.node_name, i.biz_type, i.biz_id, i.applicant_id, t.status, t.comment, t.acted_at, t.create_time AS created_at").
		Order("t.create_time DESC, t.id DESC").
		Offset((page - 1) * pageSize).
		Limit(pageSize).
		Scan(&rows).Error
	if err != nil {
		return res, err
	}
	res.Records = rows
	return res, nil
}

func (r *Repository) recordProgress(ctx context.Context, tx *gorm.DB, inst Instance, tasks []Task, status, comment string) (func(), error) {
	if inst.BizType != BizTypePaymentRequest {
		return nil, nil
	}
	switch status {
	case InstanceStatusApproved:
		return r.messages.RecordPayment(ctx, tx, []int64{inst.ApplicantID}, inst.BizID, "审批已通过", "付款申请已进入待付款流程", false)
	case InstanceStatusRejected:
		return r.messages.RecordPayment(ctx, tx, []int64{inst.ApplicantID}, inst.BizID, "审批已驳回", "驳回原因："+comment, false)
	}
	if len(tasks) == 0 {
		return nil, nil
	}
	ids := make([]int64, 0, len(tasks))
	for _, t := range tasks {
		ids = append(ids, t.AssigneeID)
	}
	return r.messages.RecordPayment(ctx, tx, ids, inst.BizID, "新审批待办", tasks[0].NodeName, true)
}
