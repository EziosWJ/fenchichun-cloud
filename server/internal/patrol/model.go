package patrol

import "time"

// Point is one physical patrol checkpoint. Code is written to the NFC tag and
// TagUID pins that code to one physical tag.
type Point struct {
	ID          int64     `json:"id"`
	Code        string    `json:"code"`
	Name        string    `json:"name"`
	TagUID      string    `json:"tagUid"`
	SiteCode    *string   `json:"siteCode"`
	SiteName    string    `json:"siteName" gorm:"->"`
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
	ClientRequestID string     `json:"-"`
	CreatedAt       time.Time  `json:"createdAt"`
}

func (Record) TableName() string { return "patrol_record" }

type PointInput struct {
	Code      string   `json:"code"`
	Name      string   `json:"name"`
	TagUID    string   `json:"tagUid"`
	SiteCode  string   `json:"siteCode"`
	Latitude  *float64 `json:"latitude"`
	Longitude *float64 `json:"longitude"`
	Accuracy  *float64 `json:"accuracy"`
}

type PointUpdate struct {
	Name      *string  `json:"name"`
	Enabled   *bool    `json:"enabled"`
	SiteCode  *string  `json:"siteCode"`
	Latitude  *float64 `json:"latitude"`
	Longitude *float64 `json:"longitude"`
	Accuracy  *float64 `json:"accuracy"`
}

type PunchInput struct {
	Code            string     `json:"code"`
	TagUID          string     `json:"tagUid"`
	Latitude        *float64   `json:"latitude"`
	Longitude       *float64   `json:"longitude"`
	Accuracy        *float64   `json:"accuracy"`
	DeviceTime      *time.Time `json:"deviceTime"`
	ClientRequestID string     `json:"clientRequestId"`
}

type TagReplaceInput struct {
	TagUID string `json:"tagUid"`
}

type RecordQuery struct {
	From     *time.Time
	To       *time.Time
	PointID  int64
	UserID   int64
	Page     int
	PageSize int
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

// Plan is the non-scheduling patrol reminder rule of one point: whether the
// point must be punched and how long silence may last before yellow/red alert.
type Plan struct {
	PointID        int64      `json:"pointId"`
	Code           string     `json:"code"`
	Name           string     `json:"name"`
	SiteCode       string     `json:"siteCode"`
	SiteName       string     `json:"siteName"`
	PointEnabled   bool       `json:"pointEnabled"`
	Required       bool       `json:"required"`
	YellowHours    int        `json:"yellowHours"`
	RedHours       int        `json:"redHours"`
	YellowMinutes  int        `json:"-"`
	RedMinutes     int        `json:"-"`
	Status         string     `json:"status"`
	ElapsedMinutes int64      `json:"elapsedMinutes"`
	StartedAt      time.Time  `json:"startedAt"`
	LastPunchAt    *time.Time `json:"lastPunchAt,omitempty"`
}

type PlanUpdate struct {
	Required    bool `json:"required"`
	YellowHours int  `json:"yellowHours"`
	RedHours    int  `json:"redHours"`
}
