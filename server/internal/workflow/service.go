package workflow

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

type Service struct {
	store    Store
	callback Callback
	loader   RiskContextLoader
	notifier Notifier
}

func NewService(store Store) *Service {
	return &Service{store: store}
}

func (s *Service) SetCallback(cb Callback)          { s.callback = cb }
func (s *Service) SetRiskContextLoader(l RiskContextLoader) { s.loader = l }
func (s *Service) SetNotifier(n Notifier)           { s.notifier = n }

func (s *Service) HasPermission(ctx context.Context, userID int64, permCode string) (bool, error) {
	return s.store.HasPermission(ctx, userID, permCode)
}

func (s *Service) ListFlows(ctx context.Context, bizType string, page, pageSize int) (FlowPage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	return s.store.ListFlows(ctx, strings.TrimSpace(bizType), page, pageSize)
}

func (s *Service) CreateFlow(ctx context.Context, actorID int64, in FlowInput) (FlowDef, error) {
	flow, nodes, err := validateFlowInput(actorID, in)
	if err != nil {
		return FlowDef{}, err
	}
	return s.store.CreateFlow(ctx, flow, nodes)
}

func (s *Service) UpdateFlow(ctx context.Context, actorID, id int64, in FlowInput) (FlowDef, error) {
	flow, nodes, err := validateFlowInput(actorID, in)
	if err != nil {
		return FlowDef{}, err
	}
	return s.store.UpdateFlow(ctx, id, flow, nodes)
}

func (s *Service) SetFlowActive(ctx context.Context, actorID, id int64, active bool) error {
	return s.store.SetFlowActive(ctx, id, active, actorID)
}

func validateFlowInput(actorID int64, in FlowInput) (FlowDef, []NodeDef, error) {
	in.FlowCode = strings.TrimSpace(in.FlowCode)
	in.FlowName = strings.TrimSpace(in.FlowName)
	in.BizType = strings.TrimSpace(in.BizType)
	if in.FlowCode == "" || in.FlowName == "" || in.BizType == "" || len(in.Nodes) == 0 {
		return FlowDef{}, nil, ErrInvalid
	}
	cond := in.MatchCondition
	if len(cond) == 0 {
		cond = json.RawMessage(`{}`)
	}
	var parsed MatchCondition
	if err := json.Unmarshal(cond, &parsed); err != nil {
		return FlowDef{}, nil, ErrInvalid
	}
	if in.Priority == 0 {
		in.Priority = 100
	}
	nodes := make([]NodeDef, 0, len(in.Nodes))
	for i, n := range in.Nodes {
		n.NodeName = strings.TrimSpace(n.NodeName)
		n.ApproverType = strings.ToUpper(strings.TrimSpace(n.ApproverType))
		n.ApproveMode = strings.ToUpper(strings.TrimSpace(n.ApproveMode))
		if n.ApproveMode == "" {
			n.ApproveMode = ApproveModeOR
		}
		if n.NodeName == "" || (n.ApproverType != ApproverTypeUser && n.ApproverType != ApproverTypeDeptLeader && n.ApproverType != ApproverTypeRole) {
			return FlowDef{}, nil, ErrInvalid
		}
		if n.ApproveMode != ApproveModeOR && n.ApproveMode != ApproveModeAND {
			return FlowDef{}, nil, ErrInvalid
		}
		if n.ApproverType != ApproverTypeDeptLeader && (n.ApproverRefID == nil || *n.ApproverRefID <= 0) {
			return FlowDef{}, nil, ErrInvalid
		}
		step := n.StepOrder
		if step <= 0 {
			step = i + 1
		}
		nodes = append(nodes, NodeDef{
			StepOrder:     step,
			NodeName:      n.NodeName,
			ApproverType:  n.ApproverType,
			ApproverRefID: n.ApproverRefID,
			ApproveMode:   n.ApproveMode,
		})
	}
	flow := FlowDef{
		FlowCode:       in.FlowCode,
		FlowName:       in.FlowName,
		BizType:        in.BizType,
		IsActive:       in.IsActive,
		MatchCondition: cond,
		Priority:       in.Priority,
		Remark:         strings.TrimSpace(in.Remark),
		CreateBy:       &actorID,
		UpdateBy:       &actorID,
	}
	return flow, nodes, nil
}

// StartInstance matches an active template, snapshots resolved approvers, and creates step-1 tasks.
func (s *Service) StartInstance(ctx context.Context, bizType string, bizID, applicantID int64, deptID *int64, facts MatchFacts) (Instance, error) {
	flows, err := s.store.ListActiveFlows(ctx, bizType)
	if err != nil {
		return Instance{}, err
	}
	matched, ok := matchFlow(flows, facts)
	if !ok || len(matched.Nodes) == 0 {
		return Instance{}, ErrNoMatchedFlow
	}

	snapshots := make([]NodeSnapshot, 0, len(matched.Nodes))
	for _, n := range matched.Nodes {
		approvers, err := s.resolveApprovers(ctx, n, deptID)
		if err != nil {
			return Instance{}, err
		}
		if len(approvers) == 0 {
			return Instance{}, ErrNoApprovers
		}
		snapshots = append(snapshots, NodeSnapshot{
			StepOrder:     n.StepOrder,
			NodeName:      n.NodeName,
			ApproverType:  n.ApproverType,
			ApproverRefID: n.ApproverRefID,
			ApproveMode:   n.ApproveMode,
			ApproverIDs:   approvers,
		})
	}
	snapRaw, err := json.Marshal(snapshots)
	if err != nil {
		return Instance{}, err
	}
	first := snapshots[0]
	tasks := make([]Task, 0, len(first.ApproverIDs))
	for _, uid := range first.ApproverIDs {
		tasks = append(tasks, Task{
			StepOrder:  first.StepOrder,
			NodeName:   first.NodeName,
			AssigneeID: uid,
			Status:     TaskStatusPending,
		})
	}
	inst, err := s.store.CreateInstanceWithTasks(ctx, Instance{
		FlowDefID:    matched.ID,
		FlowVersion:  matched.Version,
		BizType:      bizType,
		BizID:        bizID,
		ApplicantID:  applicantID,
		CurrentStep:  first.StepOrder,
		Status:       InstanceStatusRunning,
		NodeSnapshot: snapRaw,
	}, tasks)
	if err != nil {
		return Instance{}, err
	}
	if s.notifier != nil {
		s.notifier.NotifyUsers(ctx, applicantID, first.ApproverIDs, "新审批待办", fmt.Sprintf("您有一条新的「%s」待审批任务", first.NodeName))
	}
	return inst, nil
}

func (s *Service) resolveApprovers(ctx context.Context, node NodeDef, deptID *int64) ([]int64, error) {
	switch node.ApproverType {
	case ApproverTypeUser:
		if node.ApproverRefID == nil || *node.ApproverRefID <= 0 {
			return nil, ErrNoApprovers
		}
		return []int64{*node.ApproverRefID}, nil
	case ApproverTypeDeptLeader:
		if deptID == nil || *deptID <= 0 {
			return nil, ErrNoDeptLeader
		}
		leaderID, err := s.store.ResolveDeptLeader(ctx, *deptID)
		if err != nil {
			return nil, err
		}
		if leaderID == nil || *leaderID <= 0 {
			return nil, ErrNoDeptLeader
		}
		return []int64{*leaderID}, nil
	case ApproverTypeRole:
		if node.ApproverRefID == nil || *node.ApproverRefID <= 0 {
			return nil, ErrNoApprovers
		}
		return s.store.ResolveRoleUsers(ctx, *node.ApproverRefID)
	default:
		return nil, ErrInvalid
	}
}

func matchFlow(flows []FlowDef, facts MatchFacts) (FlowDef, bool) {
	for _, f := range flows {
		var cond MatchCondition
		if len(f.MatchCondition) > 0 {
			if err := json.Unmarshal(f.MatchCondition, &cond); err != nil {
				continue
			}
		}
		if cond.MinAmount != nil && facts.AmountCents < *cond.MinAmount {
			continue
		}
		if cond.MaxAmount != nil && facts.AmountCents > *cond.MaxAmount {
			continue
		}
		if len(cond.ExpenseTypeCodes) > 0 && !slices.Contains(cond.ExpenseTypeCodes, facts.ExpenseTypeCode) {
			continue
		}
		if len(cond.CompanyIDs) > 0 && !slices.Contains(cond.CompanyIDs, facts.CompanyID) {
			continue
		}
		return f, true
	}
	return FlowDef{}, false
}

func (s *Service) ApproveTask(ctx context.Context, taskID, actorID int64, comment string) error {
	task, inst, err := s.store.FindTask(ctx, taskID)
	if err != nil {
		return err
	}
	if task.AssigneeID != actorID {
		return ErrForbidden
	}
	if inst.ApplicantID == actorID {
		return ErrSelfApprove
	}
	if task.Status != TaskStatusPending || inst.Status != InstanceStatusRunning {
		return ErrInvalidState
	}

	var snapshots []NodeSnapshot
	if err := json.Unmarshal(inst.NodeSnapshot, &snapshots); err != nil {
		return err
	}
	stepIdx := -1
	for i := range snapshots {
		if snapshots[i].StepOrder == task.StepOrder {
			stepIdx = i
			break
		}
	}
	if stepIdx < 0 {
		return ErrInvalidState
	}

	curSnap := snapshots[stepIdx]
	advance := curSnap.ApproveMode == ApproveModeOR
	if !advance {
		// AND mode: advance only if all other tasks at this step are already APPROVED.
		allOthersApproved := true
		for _, t := range inst.Tasks {
			if t.StepOrder == task.StepOrder && t.ID != task.ID && t.Status != TaskStatusApproved {
				allOthersApproved = false
				break
			}
		}
		advance = allOthersApproved
	}

	nextStep := inst.CurrentStep
	var nextTasks []Task
	finishStatus := ""
	if advance {
		if stepIdx+1 < len(snapshots) {
			nextSnap := snapshots[stepIdx+1]
			nextStep = nextSnap.StepOrder
			for _, uid := range nextSnap.ApproverIDs {
				nextTasks = append(nextTasks, Task{
					StepOrder:  nextSnap.StepOrder,
					NodeName:   nextSnap.NodeName,
					AssigneeID: uid,
					Status:     TaskStatusPending,
				})
			}
		} else {
			finishStatus = InstanceStatusApproved
		}
	}

	updated, err := s.store.ApproveTask(ctx, taskID, actorID, strings.TrimSpace(comment), nextStep, nextTasks, finishStatus)
	if err != nil {
		return err
	}
	if finishStatus == InstanceStatusApproved && s.callback != nil {
		if err := s.callback.OnWorkflowFinished(ctx, updated.BizType, updated.BizID, updated.ID, InstanceStatusApproved, comment); err != nil {
			return err
		}
	}
	if s.notifier != nil {
		if finishStatus == InstanceStatusApproved {
			s.notifier.NotifyUsers(ctx, actorID, []int64{updated.ApplicantID}, "审批已通过", "您发起的申请已完成审批，进入待付款流程")
		} else if len(nextTasks) > 0 {
			nextIDs := make([]int64, len(nextTasks))
			for i := range nextTasks {
				nextIDs[i] = nextTasks[i].AssigneeID
			}
			s.notifier.NotifyUsers(ctx, actorID, nextIDs, "新审批待办", fmt.Sprintf("您有一条新的「%s」待审批任务", nextTasks[0].NodeName))
		}
	}
	return nil
}

func (s *Service) RejectTask(ctx context.Context, taskID, actorID int64, comment string) error {
	comment = strings.TrimSpace(comment)
	if comment == "" {
		return ErrInvalid
	}
	task, inst, err := s.store.FindTask(ctx, taskID)
	if err != nil {
		return err
	}
	if task.AssigneeID != actorID {
		return ErrForbidden
	}
	if inst.ApplicantID == actorID {
		return ErrSelfApprove
	}
	updated, err := s.store.RejectTask(ctx, taskID, actorID, comment)
	if err != nil {
		return err
	}
	if s.callback != nil {
		if err := s.callback.OnWorkflowFinished(ctx, updated.BizType, updated.BizID, updated.ID, InstanceStatusRejected, comment); err != nil {
			return err
		}
	}
	if s.notifier != nil {
		s.notifier.NotifyUsers(ctx, actorID, []int64{updated.ApplicantID}, "审批已驳回", fmt.Sprintf("您的申请已被驳回，原因：%s", comment))
	}
	return nil
}

func (s *Service) WithdrawInstance(ctx context.Context, instanceID, actorID int64) error {
	updated, err := s.store.WithdrawInstance(ctx, instanceID, actorID)
	if err != nil {
		return err
	}
	if s.callback != nil {
		return s.callback.OnWorkflowFinished(ctx, updated.BizType, updated.BizID, updated.ID, InstanceStatusWithdrawn, "发起人撤回")
	}
	return nil
}

func (s *Service) ListPendingTasks(ctx context.Context, assigneeID int64, page, pageSize int) (TaskPage, error) {
	return s.listTasks(ctx, assigneeID, []string{TaskStatusPending}, page, pageSize)
}

func (s *Service) ListDoneTasks(ctx context.Context, assigneeID int64, page, pageSize int) (TaskPage, error) {
	return s.listTasks(ctx, assigneeID, []string{TaskStatusApproved, TaskStatusRejected}, page, pageSize)
}

func (s *Service) listTasks(ctx context.Context, assigneeID int64, statusFilter []string, page, pageSize int) (TaskPage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	res, err := s.store.ListTasksByAssignee(ctx, assigneeID, statusFilter, page, pageSize)
	if err != nil || len(res.Records) == 0 || s.loader == nil {
		return res, err
	}
	byType := make(map[string][]int64)
	for _, r := range res.Records {
		byType[r.BizType] = append(byType[r.BizType], r.BizID)
	}
	loaded := make(map[string]map[int64]any, len(byType))
	for bt, ids := range byType {
		m, err := s.loader.LoadRiskContexts(ctx, bt, ids)
		if err != nil {
			return res, err
		}
		loaded[bt] = m
	}
	for i := range res.Records {
		if m := loaded[res.Records[i].BizType]; m != nil {
			res.Records[i].RiskContext = m[res.Records[i].BizID]
		}
	}
	return res, nil
}

func (s *Service) FindInstance(ctx context.Context, id int64) (*Instance, error) {
	return s.store.FindInstance(ctx, id)
}
