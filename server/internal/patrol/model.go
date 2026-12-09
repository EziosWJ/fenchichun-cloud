package patrol

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"time"
)

// Int64List stores []int64 in a PostgreSQL JSONB column.
type Int64List []int64

func (l Int64List) Value() (driver.Value, error) {
	if l == nil {
		return "[]", nil
	}
	b, err := json.Marshal(l)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

func (l *Int64List) Scan(value any) error {
	if value == nil {
		*l = Int64List{}
		return nil
	}
	var bytes []byte
	switch v := value.(type) {
	case []byte:
		bytes = v
	case string:
		bytes = []byte(v)
	default:
		return errors.New("invalid jsonb value for Int64List")
	}
	if len(bytes) == 0 {
		*l = Int64List{}
		return nil
	}
	var out []int64
	if err := json.Unmarshal(bytes, &out); err != nil {
		return err
	}
	if out == nil {
		out = []int64{}
	}
	*l = out
	return nil
}

// Point is one physical patrol checkpoint. Code is written to the NFC tag and
// TagUID pins that code to one physical tag.
type Point struct {
	ID          int64     `json:"id"`
	Code        string    `json:"code"`
	Name        string    `json:"name"`
	TagUID      string    `json:"tagUid"`
	SiteCode    *string   `json:"siteCode"`
	SiteName    string    `json:"siteName" gorm:"->"`
	PhotoPolicy string    `json:"photoPolicy"`
	Latitude    *float64  `json:"latitude,omitempty"`
	Longitude   *float64  `json:"longitude,omitempty"`
	Accuracy    *float64  `json:"accuracy,omitempty"`
	Enabled     bool      `json:"enabled"`
	RecordCount int64     `json:"recordCount" gorm:"->"`
	CreatedBy   int64     `json:"-"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

func (Point) TableName() string { return "patrol_point" }

// Record is one punch-in event. Point and user names are snapshotted so later
// renames do not rewrite history.
type Record struct {
	ID              int64      `json:"id"`
	UserID          int64      `json:"-"`
	UserName        string     `json:"userName"`
	PointID         int64      `json:"pointId"`
	PointCode       string     `json:"pointCode"`
	PointName       string     `json:"pointName"`
	TagUID          string     `json:"tagUid"`
	SiteCode        string     `json:"siteCode"`
	SiteName        string     `json:"siteName"`
	DeviceTime      *time.Time `json:"deviceTime,omitempty"`
	ServerTime      time.Time  `json:"serverTime"`
	Latitude        *float64   `json:"latitude,omitempty"`
	Longitude       *float64   `json:"longitude,omitempty"`
	Accuracy        *float64   `json:"accuracy,omitempty"`
	LocationStatus  string     `json:"locationStatus"`
	IsAbnormal      bool       `json:"isAbnormal"`
	Remark          string     `json:"remark"`
	PhotoFileIDs    Int64List  `json:"photoFileIds" gorm:"type:jsonb"`
	ClientRequestID string     `json:"-"`
	CreatedAt       time.Time  `json:"createdAt"`
}

func (Record) TableName() string { return "patrol_record" }

type PointInput struct {
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	TagUID      string   `json:"tagUid"`
	SiteCode    string   `json:"siteCode"`
	PhotoPolicy string   `json:"photoPolicy"`
	Latitude    *float64 `json:"latitude"`
	Longitude   *float64 `json:"longitude"`
	Accuracy    *float64 `json:"accuracy"`
}

type PointUpdate struct {
	Name        *string  `json:"name"`
	Enabled     *bool    `json:"enabled"`
	SiteCode    *string  `json:"siteCode"`
	PhotoPolicy *string  `json:"photoPolicy"`
	Latitude    *float64 `json:"latitude"`
	Longitude   *float64 `json:"longitude"`
	Accuracy    *float64 `json:"accuracy"`
}

type PunchInput struct {
	Code            string     `json:"code"`
	TagUID          string     `json:"tagUid"`
	Latitude        *float64   `json:"latitude"`
	Longitude       *float64   `json:"longitude"`
	Accuracy        *float64   `json:"accuracy"`
	LocationStatus  string     `json:"locationStatus"`
	DeviceTime      *time.Time `json:"deviceTime"`
	ClientRequestID string     `json:"clientRequestId"`
	IsAbnormal      bool       `json:"isAbnormal"`
	Remark          string     `json:"remark"`
	PhotoFileIDs    []int64    `json:"photoFileIds"`
}

type TagReplaceInput struct {
	TagUID string `json:"tagUid"`
}

type RecordQuery struct {
	From       *time.Time
	To         *time.Time
	SiteCode   string
	PointID    int64
	UserID     int64
	IsAbnormal *bool
	Page       int
	PageSize   int
}

type Operator struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// Site is an enabled plant area from the shared weighbridge site dictionary.
type Site struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

// Plan is the patrol reminder rule of one point (interval or schedule template).
type Plan struct {
	PointID        int64          `json:"pointId"`
	Code           string         `json:"code"`
	Name           string         `json:"name"`
	SiteCode       string         `json:"siteCode"`
	SiteName       string         `json:"siteName"`
	PointEnabled   bool           `json:"pointEnabled"`
	Required       bool           `json:"required"`
	YellowHours       int            `json:"yellowHours"`
	RedHours          int            `json:"redHours"`
	YellowMinutes     int            `json:"yellowMinutes"`
	RedMinutes        int            `json:"redMinutes"`
	YellowLeadMinutes int            `json:"yellowLeadMinutes"`
	TemplateID        *int64         `json:"templateId,omitempty"`
	TemplateName      string         `json:"templateName"`
	Mode              string         `json:"mode"`
	Status            string         `json:"status"`
	ElapsedMinutes    int64          `json:"elapsedMinutes"`
	StartedAt         time.Time      `json:"startedAt"`
	LastPunchAt       *time.Time     `json:"lastPunchAt,omitempty"`
	WindowStatuses    []WindowStatus `json:"windowStatuses,omitempty" gorm:"-"`
}

// OptionalInt64 distinguishes omitted JSON fields from explicit null or int64 values.
type OptionalInt64 struct {
	Set   bool
	Value *int64
}

func (o *OptionalInt64) UnmarshalJSON(data []byte) error {
	o.Set = true
	if string(data) == "null" {
		o.Value = nil
		return nil
	}
	var v int64
	if err := json.Unmarshal(data, &v); err != nil {
		return err
	}
	o.Value = &v
	return nil
}

type PlanUpdate struct {
	Required    bool          `json:"required"`
	YellowHours int           `json:"yellowHours"`
	RedHours    int           `json:"redHours"`
	TemplateID  OptionalInt64 `json:"templateId"`
}

// DashboardPoint is the patrol status summary visible to patrol guards.
type DashboardPoint struct {
	PointID           int64          `json:"pointId"`
	Code              string         `json:"code"`
	Name              string         `json:"name"`
	SiteCode          string         `json:"siteCode"`
	SiteName          string         `json:"siteName"`
	PhotoPolicy       string         `json:"photoPolicy"`
	Required          bool           `json:"required"`
	YellowHours       int            `json:"yellowHours"`
	RedHours          int            `json:"redHours"`
	YellowMinutes     int            `json:"yellowMinutes"`
	RedMinutes        int            `json:"redMinutes"`
	YellowLeadMinutes int            `json:"yellowLeadMinutes"`
	TemplateID     *int64         `json:"templateId,omitempty"`
	TemplateName   string         `json:"templateName"`
	Mode           string         `json:"mode"`
	Status         string         `json:"status"`
	ElapsedMinutes int64          `json:"elapsedMinutes"`
	StartedAt      time.Time      `json:"startedAt"`
	LastPunchAt    *time.Time     `json:"lastPunchAt,omitempty"`
	TodayCount     int64          `json:"todayCount"`
	PunchedToday   bool           `json:"punchedToday"`
	WindowStatuses []WindowStatus `json:"windowStatuses,omitempty" gorm:"-"`
}

// ScheduleTemplate defines a reusable interval or multi-window schedule.
type ScheduleTemplate struct {
	ID                int64            `json:"id"`
	Name              string           `json:"name"`
	Mode              string           `json:"mode"` // interval | windows
	Weekdays          int              `json:"weekdays"`
	YellowLeadMinutes int              `json:"yellowLeadMinutes"`
	YellowMinutes     int              `json:"yellowMinutes"`
	RedMinutes        int              `json:"redMinutes"`
	Enabled           bool             `json:"enabled"`
	CreatedBy         int64            `json:"-"`
	CreatedAt         time.Time        `json:"createdAt"`
	UpdatedAt         time.Time        `json:"updatedAt"`
	Windows           []ScheduleWindow `json:"windows" gorm:"-"`
}

func (ScheduleTemplate) TableName() string { return "patrol_schedule_template" }

// ScheduleWindow defines a daily time window inside a windows-mode template.
type ScheduleWindow struct {
	ID          int64  `json:"id"`
	TemplateID  int64  `json:"templateId"`
	Name        string `json:"name"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
	SortOrder   int    `json:"sortOrder"`
}

func (ScheduleWindow) TableName() string { return "patrol_schedule_window" }

type ScheduleWindowInput struct {
	Name        string `json:"name"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
}

type ScheduleTemplateInput struct {
	Name              string                `json:"name"`
	Mode              string                `json:"mode"`
	Weekdays          int                   `json:"weekdays"`
	YellowLeadMinutes int                   `json:"yellowLeadMinutes"`
	YellowMinutes     int                   `json:"yellowMinutes"`
	RedMinutes        int                   `json:"redMinutes"`
	Enabled           *bool                 `json:"enabled"`
	Windows           []ScheduleWindowInput `json:"windows"`
}

type BindPointsInput struct {
	PointIDs []int64 `json:"pointIds"`
	Required *bool   `json:"required"`
}

type DailyStat struct {
	Date          string `json:"date"`
	ActualCount   int64  `json:"actualCount"`
	AbnormalCount int64  `json:"abnormalCount"`
}

type StatsSummary struct {
	ExpectedCount  int64       `json:"expectedCount"`
	ActualCount    int64       `json:"actualCount"`
	MissedCount    int64       `json:"missedCount"`
	ComplianceRate float64     `json:"complianceRate"`
	AbnormalCount  int64       `json:"abnormalCount"`
	DailyTrend     []DailyStat `json:"dailyTrend"`
}

type TimelineNode struct {
	RecordID                int64     `json:"recordId"`
	PointID                 int64     `json:"pointId"`
	PointCode               string    `json:"pointCode"`
	PointName               string    `json:"pointName"`
	SiteCode                string    `json:"siteCode"`
	SiteName                string    `json:"siteName"`
	UserName                string    `json:"userName"`
	ServerTime              time.Time `json:"serverTime"`
	LocationStatus          string    `json:"locationStatus"`
	Latitude                *float64  `json:"latitude,omitempty"`
	Longitude               *float64  `json:"longitude,omitempty"`
	IsAbnormal              bool      `json:"isAbnormal"`
	Remark                  string    `json:"remark"`
	PhotoFileIDs            []int64   `json:"photoFileIds"`
	DurationFromPrevMinutes *int64    `json:"durationFromPrevMinutes"`
}
