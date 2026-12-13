package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

const (
	BizTypePaymentRequest = "PAYMENT_REQUEST"

	ApproverTypeUser       = "USER"
	ApproverTypeDeptLeader = "DEPT_LEADER"
	ApproverTypeRole       = "ROLE"

	ApproveModeOR  = "OR"
	ApproveModeAND = "AND"

	InstanceStatusRunning   = "RUNNING"
	InstanceStatusApproved  = "APPROVED"
	InstanceStatusRejected  = "REJECTED"
	InstanceStatusWithdrawn = "WITHDRAWN"

	TaskStatusPending   = "PENDING"
	TaskStatusApproved  = "APPROVED"
	TaskStatusRejected  = "REJECTED"
	TaskStatusCancelled = "CANCELLED"
)

var (
	ErrNotFound         = errors.New("审批流程或任务不存在")
	ErrInvalid          = errors.New("审批参数不合法")
	ErrNoMatchedFlow    = errors.New("未匹配到可用的审批模板")
	ErrNoDeptLeader     = errors.New("申请人所属部门尚未配置部门主管")
	ErrNoApprovers      = errors.New("审批节点未解析到有效审批人")
	ErrSelfApprove      = errors.New("审执分离：发起人禁止审批自己的申请")
	ErrForbidden        = errors.New("无权操作该审批任务")
	ErrInvalidState     = errors.New("当前状态不允许执行此操作")
	ErrConflict         = errors.New("审批模板编码与版本冲突")
)

// MatchCondition defines optional matching rules stored in wf_flow_def.match_condition.
type MatchCondition struct {
	MinAmount        *int64   `json:"minAmount,omitempty"`        // 单位：分
	MaxAmount        *int64   `json:"maxAmount,omitempty"`        // 单位：分
	ExpenseTypeCodes []string `json:"expenseTypeCodes,omitempty"` // 费用类型编码列表
	CompanyIDs       []int64  `json:"companyIds,omitempty"`       // 公司主体 ID 列表
}

// MatchFacts carries business attributes evaluated when starting a workflow instance.
type MatchFacts struct {
	AmountCents     int64
	ExpenseTypeCode string
	CompanyID       int64
}

type FlowDef struct {
	ID             int64          `gorm:"column:id;primaryKey" json:"id"`
	FlowCode       string         `gorm:"column:flow_code" json:"flowCode"`
	FlowName       string         `gorm:"column:flow_name" json:"flowName"`
	BizType        string         `gorm:"column:biz_type" json:"bizType"`
	Version        int            `gorm:"column:version" json:"version"`
	IsActive       bool           `gorm:"column:is_active" json:"isActive"`
	MatchCondition json.RawMessage `gorm:"column:match_condition;type:jsonb" json:"matchCondition"`
	Priority       int            `gorm:"column:priority" json:"priority"`
	Remark         string         `gorm:"column:remark" json:"remark"`
	CreateTime     time.Time      `gorm:"column:create_time;autoCreateTime" json:"createTime"`
	UpdateTime     time.Time      `gorm:"column:update_time;autoUpdateTime" json:"updateTime"`
	CreateBy       *int64         `gorm:"column:create_by" json:"createBy,omitempty"`
	UpdateBy       *int64         `gorm:"column:update_by" json:"updateBy,omitempty"`
	Deleted        int            `gorm:"column:deleted" json:"-"`
	Nodes          []NodeDef      `gorm:"-" json:"nodes"`
}

func (FlowDef) TableName() string { return "wf_flow_def" }

type NodeDef struct {
	ID            int64     `gorm:"column:id;primaryKey" json:"id"`
	FlowDefID     int64     `gorm:"column:flow_def_id" json:"flowDefId"`
	StepOrder     int       `gorm:"column:step_order" json:"stepOrder"`
	NodeName      string    `gorm:"column:node_name" json:"nodeName"`
	ApproverType  string    `gorm:"column:approver_type" json:"approverType"`
	ApproverRefID *int64    `gorm:"column:approver_ref_id" json:"approverRefId"`
	ApproveMode   string    `gorm:"column:approve_mode" json:"approveMode"`
	CreateTime    time.Time `gorm:"column:create_time;autoCreateTime" json:"createTime"`
}

func (NodeDef) TableName() string { return "wf_node_def" }

type NodeSnapshot struct {
	StepOrder     int     `json:"stepOrder"`
	NodeName      string  `json:"nodeName"`
	ApproverType  string  `json:"approverType"`
	ApproverRefID *int64  `json:"approverRefId,omitempty"`
	ApproveMode   string  `json:"approveMode"`
	ApproverIDs   []int64 `json:"approverIds"`
}

type Instance struct {
	ID           int64           `gorm:"column:id;primaryKey" json:"id"`
	FlowDefID    int64           `gorm:"column:flow_def_id" json:"flowDefId"`
	FlowVersion  int             `gorm:"column:flow_version" json:"flowVersion"`
	BizType      string          `gorm:"column:biz_type" json:"bizType"`
	BizID        int64           `gorm:"column:biz_id" json:"bizId"`
	ApplicantID  int64           `gorm:"column:applicant_id" json:"applicantId"`
	CurrentStep  int             `gorm:"column:current_step" json:"currentStep"`
	Status       string          `gorm:"column:status" json:"status"`
	NodeSnapshot json.RawMessage `gorm:"column:node_snapshot;type:jsonb" json:"nodeSnapshot" swaggertype:"array,object"`
	StartedAt    time.Time       `gorm:"column:started_at" json:"startedAt"`
	FinishedAt   *time.Time      `gorm:"column:finished_at" json:"finishedAt"`
	CreateTime   time.Time       `gorm:"column:create_time;autoCreateTime" json:"createTime"`
	UpdateTime   time.Time       `gorm:"column:update_time;autoUpdateTime" json:"updateTime"`
	Tasks        []Task          `gorm:"-" json:"tasks,omitempty"`
}

func (Instance) TableName() string { return "wf_instance" }

type Task struct {
	ID           int64      `gorm:"column:id;primaryKey" json:"id"`
	InstanceID   int64      `gorm:"column:instance_id" json:"instanceId"`
	StepOrder    int        `gorm:"column:step_order" json:"stepOrder"`
	NodeName     string     `gorm:"column:node_name" json:"nodeName"`
	AssigneeID   int64      `gorm:"column:assignee_id" json:"assigneeId"`
	AssigneeName string     `gorm:"-" json:"assigneeName,omitempty"`
	Status       string     `gorm:"column:status" json:"status"`
	Comment      string     `gorm:"column:comment" json:"comment"`
	ActedAt      *time.Time `gorm:"column:acted_at" json:"actedAt"`
	CreateTime   time.Time  `gorm:"column:create_time;autoCreateTime" json:"createTime"`
}

func (Task) TableName() string { return "wf_task" }

type NodeInput struct {
	StepOrder     int    `json:"stepOrder"`
	NodeName      string `json:"nodeName"`
	ApproverType  string `json:"approverType"`
	ApproverRefID *int64 `json:"approverRefId"`
	ApproveMode   string `json:"approveMode"`
}

type FlowInput struct {
	FlowCode       string          `json:"flowCode"`
	FlowName       string          `json:"flowName"`
	BizType        string          `json:"bizType"`
	IsActive       bool            `json:"isActive"`
	MatchCondition json.RawMessage `json:"matchCondition"`
	Priority       int             `json:"priority"`
	Remark         string          `json:"remark"`
	Nodes          []NodeInput     `json:"nodes"`
}

type PendingTaskItem struct {
	TaskID      int64     `json:"taskId"`
	InstanceID  int64     `json:"instanceId"`
	StepOrder   int       `json:"stepOrder"`
	NodeName    string    `json:"nodeName"`
	BizType     string    `json:"bizType"`
	BizID       int64     `json:"bizId"`
	ApplicantID int64     `json:"applicantId"`
	Status      string    `json:"status"`
	Comment     string    `json:"comment,omitempty"`
	ActedAt     *time.Time `json:"actedAt,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
	RiskContext any       `json:"riskContext,omitempty"`
}

type TaskPage struct {
	Records  []PendingTaskItem `json:"records"`
	Total    int64             `json:"total"`
	Page     int               `json:"page"`
	PageSize int               `json:"pageSize"`
}

type FlowPage struct {
	Records  []FlowDef `json:"records"`
	Total    int64     `json:"total"`
	Page     int       `json:"page"`
	PageSize int       `json:"pageSize"`
}

// Callback notifies the owning business module when a workflow reaches a terminal status.
type Callback interface {
	OnWorkflowFinished(ctx context.Context, bizType string, bizID int64, instanceID int64, status string, comment string) error
}

// RiskContextLoader enriches pending/done tasks with business risk metrics (e.g. payment approval card).
type RiskContextLoader interface {
	LoadRiskContexts(ctx context.Context, bizType string, bizIDs []int64) (map[int64]any, error)
}

// Notifier pushes task notifications to assignees/applicants without coupling to a concrete channel.
type Notifier interface {
	NotifyUsers(ctx context.Context, actorID int64, userIDs []int64, title, content string)
}

type Store interface {
	ListFlows(ctx context.Context, bizType string, page, pageSize int) (FlowPage, error)
	FindFlow(ctx context.Context, id int64) (*FlowDef, error)
	ListActiveFlows(ctx context.Context, bizType string) ([]FlowDef, error)
	CreateFlow(ctx context.Context, flow FlowDef, nodes []NodeDef) (FlowDef, error)
	UpdateFlow(ctx context.Context, id int64, flow FlowDef, nodes []NodeDef) (FlowDef, error)
	SetFlowActive(ctx context.Context, id int64, active bool, actorID int64) error

	ResolveDeptLeader(ctx context.Context, deptID int64) (*int64, error)
	ResolveRoleUsers(ctx context.Context, roleID int64) ([]int64, error)

	CreateInstanceWithTasks(ctx context.Context, inst Instance, tasks []Task) (Instance, error)
	FindInstance(ctx context.Context, id int64) (*Instance, error)
	FindTask(ctx context.Context, taskID int64) (*Task, *Instance, error)

	ApproveTask(ctx context.Context, taskID int64, actorID int64, comment string, nextStep int, nextTasks []Task, finishStatus string) (*Instance, error)
	RejectTask(ctx context.Context, taskID int64, actorID int64, comment string) (*Instance, error)
	WithdrawInstance(ctx context.Context, instanceID int64, actorID int64) (*Instance, error)

	ListTasksByAssignee(ctx context.Context, assigneeID int64, statusFilter []string, page, pageSize int) (TaskPage, error)
	HasPermission(ctx context.Context, userID int64, permCode string) (bool, error)
}
