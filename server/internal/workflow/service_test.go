package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
)

type fakeStore struct {
	flows       []FlowDef
	deptLeaders map[int64]*int64
	roleUsers   map[int64][]int64
	instances   map[int64]*Instance
	tasks       map[int64]*Task
	nextInstID  int64
	nextTaskID  int64
}

func newFakeStore() *fakeStore {
	return &fakeStore{
		deptLeaders: map[int64]*int64{},
		roleUsers:   map[int64][]int64{},
		instances:   map[int64]*Instance{},
		tasks:       map[int64]*Task{},
		nextInstID:  1,
		nextTaskID:  1,
	}
}

func (f *fakeStore) ListFlows(context.Context, string, int, int) (FlowPage, error) { return FlowPage{}, nil }
func (f *fakeStore) FindFlow(context.Context, int64) (*FlowDef, error)              { return nil, ErrNotFound }
func (f *fakeStore) ListActiveFlows(context.Context, string) ([]FlowDef, error)     { return f.flows, nil }
func (f *fakeStore) CreateFlow(context.Context, FlowDef, []NodeDef) (FlowDef, error) {
	return FlowDef{}, nil
}
func (f *fakeStore) UpdateFlow(context.Context, int64, FlowDef, []NodeDef) (FlowDef, error) {
	return FlowDef{}, nil
}
func (f *fakeStore) SetFlowActive(context.Context, int64, bool, int64) error { return nil }
func (f *fakeStore) ResolveDeptLeader(_ context.Context, deptID int64) (*int64, error) {
	return f.deptLeaders[deptID], nil
}
func (f *fakeStore) ResolveRoleUsers(_ context.Context, roleID int64) ([]int64, error) {
	return f.roleUsers[roleID], nil
}
func (f *fakeStore) CreateInstanceWithTasks(_ context.Context, inst Instance, tasks []Task) (Instance, error) {
	inst.ID = f.nextInstID
	f.nextInstID++
	for i := range tasks {
		tasks[i].ID = f.nextTaskID
		tasks[i].InstanceID = inst.ID
		f.nextTaskID++
		t := tasks[i]
		f.tasks[t.ID] = &t
	}
	inst.Tasks = tasks
	cp := inst
	f.instances[inst.ID] = &cp
	return inst, nil
}
func (f *fakeStore) FindInstance(_ context.Context, id int64) (*Instance, error) {
	inst, ok := f.instances[id]
	if !ok {
		return nil, ErrNotFound
	}
	cp := *inst
	cp.Tasks = nil
	for _, t := range f.tasks {
		if t.InstanceID == id {
			cp.Tasks = append(cp.Tasks, *t)
		}
	}
	return &cp, nil
}
func (f *fakeStore) FindTask(_ context.Context, taskID int64) (*Task, *Instance, error) {
	t, ok := f.tasks[taskID]
	if !ok {
		return nil, nil, ErrNotFound
	}
	inst, err := f.FindInstance(context.Background(), t.InstanceID)
	return t, inst, err
}
func (f *fakeStore) ApproveTask(_ context.Context, taskID, _ int64, comment string, nextStep int, nextTasks []Task, finishStatus string) (*Instance, error) {
	t := f.tasks[taskID]
	t.Status = TaskStatusApproved
	t.Comment = comment
	inst := f.instances[t.InstanceID]
	if nextStep > inst.CurrentStep || finishStatus != "" {
		for _, other := range f.tasks {
			if other.InstanceID == inst.ID && other.StepOrder == t.StepOrder && other.ID != t.ID && other.Status == TaskStatusPending {
				other.Status = TaskStatusCancelled
			}
		}
	}
	if finishStatus != "" {
		inst.Status = finishStatus
	} else if nextStep > inst.CurrentStep {
		inst.CurrentStep = nextStep
		for i := range nextTasks {
			nextTasks[i].ID = f.nextTaskID
			nextTasks[i].InstanceID = inst.ID
			f.nextTaskID++
			nt := nextTasks[i]
			f.tasks[nt.ID] = &nt
		}
	}
	return inst, nil
}
func (f *fakeStore) RejectTask(_ context.Context, taskID, _ int64, comment string) (*Instance, error) {
	t := f.tasks[taskID]
	t.Status = TaskStatusRejected
	t.Comment = comment
	inst := f.instances[t.InstanceID]
	inst.Status = InstanceStatusRejected
	return inst, nil
}
func (f *fakeStore) WithdrawInstance(_ context.Context, instanceID, _ int64) (*Instance, error) {
	inst := f.instances[instanceID]
	inst.Status = InstanceStatusWithdrawn
	return inst, nil
}
func (f *fakeStore) ListTasksByAssignee(context.Context, int64, []string, int, int) (TaskPage, error) {
	return TaskPage{}, nil
}
func (f *fakeStore) HasPermission(context.Context, int64, string) (bool, error) { return true, nil }

type fakeCallback struct {
	lastStatus string
	lastBizID  int64
}

func (c *fakeCallback) OnWorkflowFinished(_ context.Context, _ string, bizID, _ int64, status, _ string) error {
	c.lastBizID = bizID
	c.lastStatus = status
	return nil
}

func TestWorkflowMultiStepANDAndOR(t *testing.T) {
	store := newFakeStore()
	leader := int64(20)
	store.deptLeaders[1] = &leader
	store.roleUsers[2] = []int64{31, 32}

	minAmt := int64(100000) // >= 1000 元
	cond, _ := json.Marshal(MatchCondition{MinAmount: &minAmt})
	store.flows = []FlowDef{{
		ID:             1,
		FlowCode:       "MULTI",
		BizType:        BizTypePaymentRequest,
		Version:        1,
		IsActive:       true,
		MatchCondition: cond,
		Nodes: []NodeDef{
			{StepOrder: 1, NodeName: "部门主管", ApproverType: ApproverTypeDeptLeader, ApproveMode: ApproveModeOR},
			{StepOrder: 2, NodeName: "会签财务", ApproverType: ApproverTypeRole, ApproverRefID: ptrInt64(2), ApproveMode: ApproveModeAND},
		},
	}}

	svc := NewService(store)
	cb := &fakeCallback{}
	svc.SetCallback(cb)

	deptID := int64(1)
	inst, err := svc.StartInstance(context.Background(), BizTypePaymentRequest, 99, 10, &deptID, MatchFacts{AmountCents: 250000})
	if err != nil {
		t.Fatalf("start instance failed: %v", err)
	}
	if len(inst.Tasks) != 1 || inst.Tasks[0].AssigneeID != 20 {
		t.Fatalf("expected step 1 assigned to leader 20, got %+v", inst.Tasks)
	}

	// Self approve must be blocked
	if err := svc.ApproveTask(context.Background(), inst.Tasks[0].ID, 10, "self"); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for non-assignee, got %v", err)
	}

	// Approve step 1 -> creates step 2 AND tasks for 31 and 32
	if err := svc.ApproveTask(context.Background(), inst.Tasks[0].ID, 20, "同意"); err != nil {
		t.Fatalf("step 1 approve failed: %v", err)
	}
	if cb.lastStatus != "" {
		t.Fatalf("workflow should not finish after step 1")
	}

	// Approve first AND task (31) -> still RUNNING
	if err := svc.ApproveTask(context.Background(), 2, 31, "ok1"); err != nil {
		t.Fatalf("step 2 first approve failed: %v", err)
	}
	if cb.lastStatus != "" {
		t.Fatalf("AND step should wait for second approver")
	}

	// Approve second AND task (32) -> APPROVED
	if err := svc.ApproveTask(context.Background(), 3, 32, "ok2"); err != nil {
		t.Fatalf("step 2 second approve failed: %v", err)
	}
	if cb.lastStatus != InstanceStatusApproved || cb.lastBizID != 99 {
		t.Fatalf("expected APPROVED callback for biz 99, got %s %d", cb.lastStatus, cb.lastBizID)
	}
}

func TestWorkflowSelfApproveBlocked(t *testing.T) {
	store := newFakeStore()
	u := int64(10)
	store.flows = []FlowDef{{
		ID:       1,
		BizType:  BizTypePaymentRequest,
		Version:  1,
		IsActive: true,
		Nodes:    []NodeDef{{StepOrder: 1, NodeName: "自审测试", ApproverType: ApproverTypeUser, ApproverRefID: &u, ApproveMode: ApproveModeOR}},
	}}
	svc := NewService(store)
	inst, err := svc.StartInstance(context.Background(), BizTypePaymentRequest, 88, 10, nil, MatchFacts{AmountCents: 100})
	if err != nil {
		t.Fatalf("start failed: %v", err)
	}
	if err := svc.ApproveTask(context.Background(), inst.Tasks[0].ID, 10, "ok"); !errors.Is(err, ErrSelfApprove) {
		t.Fatalf("expected ErrSelfApprove, got %v", err)
	}
}

func ptrInt64(v int64) *int64 { return &v }
