package grainoutbound

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

func formatTonnes(milliTonne int64) string {
	return fmt.Sprintf("%d.%03d", milliTonne/1000, milliTonne%1000)
}

// Account is the party and optional default plate bound to one 酒糟出库 account.
// When plate varies per trip, first-qr accepts an explicit validated plate.
type Account struct {
	UserID    int64  `json:"-"`
	PartyCode string `json:"partyCode"`
	PartyName string `json:"partyName"`
	Plate     string `json:"plate"`
	SiteCode  string `json:"siteCode"`
	SiteName  string `json:"siteName"`
	ScaleCode string `json:"scaleCode"`
}

// HandoffQR is returned only when a new one-time QR token is issued. The token
// itself is not stored in plaintext; the mobile keeps this value on screen and
// polls the session for the factory result.
type HandoffQR struct {
	Value     string    `json:"value"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// Admission is the permanent per-account/plate/site/scale QR. Scanning it at
// the factory proves the person and vehicle are on site; the admitted flag is
// consumed when a first/second weighing QR is generated.
type Admission struct {
	QRValue    string     `json:"qrValue"`
	Admitted   bool       `json:"admitted"`
	AdmittedAt *time.Time `json:"admittedAt,omitempty"`
}

// ScaleHoldView is the mobile/factory view of the one exclusive hold on a
// physical scale. Remaining seconds are computed by the cloud so the phone does
// not depend on its own clock.
type ScaleHoldView struct {
	Active              bool       `json:"active"`
	Mine                bool       `json:"mine"`
	ID                  int64      `json:"id,omitempty"`
	WeighingID          int64      `json:"weighingId,omitempty"`
	Action              string     `json:"action,omitempty"`
	Status              string     `json:"status,omitempty"`
	Plate               string     `json:"plate,omitempty"`
	MobileAccount       string     `json:"mobileAccount,omitempty"`
	WeightMilliTonne    int64      `json:"weightMilliTonne,omitempty"`
	LockedAt            *time.Time `json:"lockedAt,omitempty"`
	ExpiresAt           *time.Time `json:"expiresAt,omitempty"`
	ClaimedAt           *time.Time `json:"claimedAt,omitempty"`
	RemainingSeconds    int64      `json:"remainingSeconds"`
	ClaimElapsedSeconds int64      `json:"claimElapsedSeconds"`
	ClaimExpired        bool       `json:"claimExpired"`
	CanForceRelease     bool       `json:"canForceRelease"`
}

// AdmissionClaimResponse is returned to the factory scanner after an admission
// QR is consumed. The operator can cross-check the account and plate.
type AdmissionClaimResponse struct {
	Plate         string    `json:"plate"`
	PartyCode     string    `json:"partyCode"`
	PartyName     string    `json:"partyName"`
	MobileAccount string    `json:"mobileAccount"`
	SiteCode      string    `json:"siteCode"`
	ScaleCode     string    `json:"scaleCode"`
	AdmittedAt    time.Time `json:"admittedAt"`
	Message       string    `json:"message"`
}

// Weighing is one mobile weighing session. First is the tare for an outbound
// load and second is the gross; the factory is the source of the official
// values and the official ticket number.
type Weighing struct {
	ID                     int64      `json:"id"`
	UserID                 int64      `json:"-"`
	WebSessionID           *int64     `json:"-"`
	Status                 string     `json:"status"`
	Source                 string     `json:"source"`
	Plate                  string     `json:"plate"`
	PartyCode              string     `json:"partyCode"`
	PartyName              string     `json:"partyName"`
	SiteCode               string     `json:"siteCode"`
	SiteName               string     `json:"siteName"`
	ScaleCode              string     `json:"scaleCode"`
	FirstWeightMilliTonne  int64      `json:"firstWeightMilliTonne"`
	FirstAt                time.Time  `json:"firstAt"`
	SecondWeightMilliTonne int64      `json:"secondWeightMilliTonne"`
	SecondAt               *time.Time `json:"secondAt,omitempty"`
	NetMilliTonne          int64      `json:"netMilliTonne"`
	TicketNo               string     `json:"ticketNo"`
	FactoryTaskNo          string     `json:"factoryTaskNo"`
	CaptureStatus          string     `json:"captureStatus"`
	Message                string     `json:"message"`
	ExpiresAt              *time.Time `json:"expiresAt,omitempty"`
	QR                     *HandoffQR `json:"qr,omitempty" gorm:"-"`
}

type Profile struct {
	Account
	Admission *Admission     `json:"admission,omitempty"`
	Hold      *ScaleHoldView `json:"hold,omitempty"`
	Current   *Weighing      `json:"current,omitempty"`
}

// HistoryWeighing is one mobile weighing session shown in the account's
// history. Mobile-direct rows generated before the handoff flow keep their old
// gross-then-tare meaning and are marked with Source=mobile_direct.
type HistoryWeighing struct {
	ID                     int64      `json:"id"`
	Type                   string     `json:"type"`
	TicketNo               string     `json:"ticketNo,omitempty"`
	Status                 string     `json:"status"`
	Source                 string     `json:"source"`
	Plate                  string     `json:"plate"`
	FirstWeightMilliTonne  int64      `json:"firstWeightMilliTonne"`
	SecondWeightMilliTonne int64      `json:"secondWeightMilliTonne"`
	NetMilliTonne          int64      `json:"netMilliTonne"`
	FirstAt                time.Time  `json:"firstAt"`
	SecondAt               *time.Time `json:"secondAt,omitempty"`
	FactoryTaskNo          string     `json:"factoryTaskNo,omitempty"`
}

// HistoryQuery is the account-scoped history filter. Dates are already parsed
// to the half-open [from, to) UTC range by the handler.
type HistoryQuery struct {
	Page     int
	PageSize int
	Type     string
	Status   string
	From     *time.Time
	To       *time.Time
}

type HistoryPage struct {
	Records            []HistoryWeighing `json:"records"`
	Total              int64             `json:"total"`
	TotalNetMilliTonne int64             `json:"totalNetMilliTonne"`
	Page               int               `json:"page"`
	PageSize           int               `json:"pageSize"`
	HasMore            bool              `json:"hasMore"`
}

// ScaleReading is the cloud-safe view of the local site device state. The
// phone only sees whether the reading can be used for a preview.
type ScaleReading struct {
	Available        bool       `json:"available"`
	Online           bool       `json:"online"`
	Stable           bool       `json:"stable"`
	DeviceOK         bool       `json:"deviceOk"`
	WeightMilliTonne int64      `json:"weightMilliTonne"`
	ReceivedAt       *time.Time `json:"receivedAt,omitempty"`
	Mock             bool       `json:"mock"`
	Message          string     `json:"message"`
}

// ClaimRequest is sent by the factory scanner before it captures a weigh.
type ClaimRequest struct {
	Token     string `json:"token"`
	SiteCode  string `json:"siteCode"`
	ScaleCode string `json:"scaleCode"`
}

// ClaimResponse gives the factory the session context. Mobile handoff records
// use the mobile-locked weights carried here; the factory owns the photos and
// the formal ticket.
type ClaimResponse struct {
	HandoffID              int64      `json:"handoffId"`
	WeighingID             int64      `json:"weighingId"`
	Action                 string     `json:"action"`
	Status                 string     `json:"status"`
	Plate                  string     `json:"plate"`
	PartyCode              string     `json:"partyCode"`
	PartyName              string     `json:"partyName"`
	MaterialCode           string     `json:"materialCode"`
	MobileAccount          string     `json:"mobileAccount"`
	SiteCode               string     `json:"siteCode"`
	ScaleCode              string     `json:"scaleCode"`
	FactoryTaskNo          string     `json:"factoryTaskNo,omitempty"`
	PreviousFactoryTaskNo  string     `json:"previousFactoryTaskNo,omitempty"`
	FirstWeightMilliTonne  int64      `json:"firstWeightMilliTonne,omitempty"`
	FirstAt                time.Time  `json:"firstAt,omitempty"`
	SecondWeightMilliTonne int64      `json:"secondWeightMilliTonne,omitempty"`
	SecondAt               *time.Time `json:"secondAt,omitempty"`
	ExpiresAt              time.Time  `json:"expiresAt"`
}

// ResultRequest is sent by the factory after creating the mobile_scan task or
// ticket. The cloud keeps the QR-generation locked weights as authoritative;
// the reported weights must match them when present.
type ResultRequest struct {
	Token                  string    `json:"token"`
	WeighingID             int64     `json:"weighingId,omitempty"`
	SiteCode               string    `json:"siteCode"`
	ScaleCode              string    `json:"scaleCode"`
	Action                 string    `json:"action"`
	Status                 string    `json:"status"`
	FactoryTaskNo          string    `json:"factoryTaskNo"`
	FactoryTicketNo        string    `json:"factoryTicketNo"`
	FirstWeightMilliTonne  int64     `json:"firstWeightMilliTonne"`
	FirstAt                time.Time `json:"firstAt"`
	SecondWeightMilliTonne int64     `json:"secondWeightMilliTonne"`
	SecondAt               time.Time `json:"secondAt"`
	NetMilliTonne          int64     `json:"netMilliTonne"`
	CaptureStatus          string    `json:"captureStatus"`
	Message                string    `json:"message"`
}

// TerminateRequest is sent when the factory operator terminates an awaiting
// first/second task on the factory PC. It has no QR token because the operator
// may be acting after the handoff token expired.
type TerminateRequest struct {
	SiteCode      string `json:"siteCode"`
	FactoryTaskNo string `json:"factoryTaskNo"`
	Reason        string `json:"reason"`
}

// AdmissionClaimRequest is the factory scanner reading the permanent admission
// QR. The token is the fc-admit: value shown by the mobile page.
type AdmissionClaimRequest struct {
	Token     string `json:"token"`
	SiteCode  string `json:"siteCode"`
	ScaleCode string `json:"scaleCode"`
}

// FirstQRRequest optionally selects the vehicle plate for a new first-weigh
// session or updates it in-place while the first QR hold is still active.
type FirstQRRequest struct {
	Plate string `json:"plate"`
}

// PlateCandidateSource describes which factory camera produced a plate candidate.
type PlateCandidateSource struct {
	EventRecordID int64      `json:"eventRecordId"`
	CameraID      int64      `json:"cameraId"`
	CameraName    string     `json:"cameraName"`
	RecognizedAt  *time.Time `json:"recognizedAt,omitempty"`
	ReceivedAt    *time.Time `json:"receivedAt,omitempty"`
}

// PlateCandidateID accepts the local site's numeric candidate id as well as the
// string id used by older deployments, and always exposes a string to callers.
type PlateCandidateID string

func (id *PlateCandidateID) UnmarshalJSON(data []byte) error {
	raw := strings.TrimSpace(string(data))
	if raw == "" || raw == "null" {
		*id = ""
		return nil
	}
	var text string
	if err := json.Unmarshal(data, &text); err == nil {
		*id = PlateCandidateID(text)
		return nil
	}
	var number json.Number
	if err := json.Unmarshal(data, &number); err != nil {
		return err
	}
	*id = PlateCandidateID(number.String())
	return nil
}

// PlateCandidate is one deduplicated camera recognition candidate from the local scale.
type PlateCandidate struct {
	ID              PlateCandidateID       `json:"id"`
	Plate           string                 `json:"plate"`
	FirstReceivedAt *time.Time             `json:"firstReceivedAt,omitempty"`
	LastReceivedAt  *time.Time             `json:"lastReceivedAt,omitempty"`
	ExpiresAt       *time.Time             `json:"expiresAt,omitempty"`
	SourceEvents    []PlateCandidateSource `json:"sourceEvents,omitempty"`
}

// PlateCandidatesResponse aggregates live factory scale recognition candidates
// with the account's recent history plates and optional default plate.
type PlateCandidatesResponse struct {
	Available    bool             `json:"available"`
	Message      string           `json:"message"`
	ServerTime   *time.Time       `json:"serverTime,omitempty"`
	Items        []PlateCandidate `json:"items"`
	RecentPlates []string         `json:"recentPlates"`
	DefaultPlate string           `json:"defaultPlate"`
}

// HoldReleaseRequest is the supervisor force-release action on the factory
// workstation. A reason and operator are mandatory for the audit trail.
type HoldReleaseRequest struct {
	SiteCode  string `json:"siteCode"`
	ScaleCode string `json:"scaleCode"`
	Reason    string `json:"reason"`
	Operator  string `json:"operator"`
}

// WebSession is one anonymous browser session used by the standalone driver
// web page. It is deliberately separate from sys_user and carries only the
// site/scale scope needed by the public weighing page.
type WebSession struct {
	ID        int64      `json:"-"`
	SiteCode  string     `json:"siteCode"`
	SiteName  string     `json:"siteName"`
	ScaleCode string     `json:"scaleCode"`
	ExpiresAt time.Time  `json:"expiresAt"`
	Token     string     `json:"token,omitempty"`
	CreatedAt time.Time  `json:"-"`
	LastSeen  *time.Time `json:"-"`
}

// WebCustomer is the minimal customer projection shown by the public page.
type WebCustomer struct {
	Code      string `json:"code"`
	Name      string `json:"name"`
	ShortName string `json:"shortName"`
}

// WebCustomersResponse is intentionally small: only enabled customers already
// available to the factory are offered by the standalone page.
type WebCustomersResponse struct {
	Items []WebCustomer `json:"items"`
}

// WebCurrentResponse is the page state used by the standalone driver screen.
// Admission is intentionally absent: this flow only uses first/second weigh QRs.
type WebCurrentResponse struct {
	Current *Weighing      `json:"current,omitempty"`
	Hold    *ScaleHoldView `json:"hold,omitempty"`
}

// WebBootstrapRequest exchanges a site entry key for a short-lived anonymous
// session token. The entry key is not a user credential.
type WebBootstrapRequest struct {
	EntryKey string `json:"entryKey"`
}

// WebFirstQRRequest selects the customer and plate for a new first weigh.
type WebFirstQRRequest struct {
	Plate     string `json:"plate"`
	PartyCode string `json:"partyCode"`
}

// WebSecondQRRequest resumes an existing first weigh by plate.
type WebSecondQRRequest struct {
	Plate string `json:"plate"`
}

// WebHistoryItem is one completed mobile web ticket shown in the driver's
// recent-ticket reprint sheet.
type WebHistoryItem struct {
	ID                     int64      `json:"id"`
	TicketNo               string     `json:"ticketNo"`
	Plate                  string     `json:"plate"`
	PartyCode              string     `json:"partyCode"`
	PartyName              string     `json:"partyName"`
	FirstWeightMilliTonne  int64      `json:"firstWeightMilliTonne"`
	SecondWeightMilliTonne int64      `json:"secondWeightMilliTonne"`
	NetMilliTonne          int64      `json:"netMilliTonne"`
	FirstAt                time.Time  `json:"firstAt"`
	SecondAt               *time.Time `json:"secondAt,omitempty"`
	PrintStatus            string     `json:"printStatus"`
	ReprintCount           int64      `json:"reprintCount"`
}

type WebHistoryResponse struct {
	Items       []WebHistoryItem `json:"items"`
	MaxReprints int              `json:"maxReprints"`
}
