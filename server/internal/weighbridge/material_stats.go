package weighbridge

import "time"

const materialStatsMaxRangeDays = 366

type MaterialReportSpec struct {
	Key                  string
	Direction            string
	MaterialCodes        []string
	ExcludeMaterialCodes []string
	DefaultDateMode      string
}

var materialReportRegistry = map[string]MaterialReportSpec{
	"woodChips": {
		Key:             "woodChips",
		Direction:       "inbound",
		MaterialCodes:   []string{"C-M-0008"},
		DefaultDateMode: DateModeCalendar,
	},
	// 待评审确认后可切换为明确白名单；确认前保留既有排除口径，不擅自改变历史分类。
	"grain": {
		Key:                  "grain",
		ExcludeMaterialCodes: []string{"C-M-0002", "C-M-0006", "C-M-0008"},
		DefaultDateMode:      DateModeCalendar,
	},
	"koji": {
		Key:             "koji",
		MaterialCodes:   []string{"C-M-0002"},
		DefaultDateMode: DateModeCalendar,
	},
	"distillerGrains": {
		Key:             "distillerGrains",
		Direction:       "outbound",
		MaterialCodes:   []string{distillerGrainsMaterialCode},
		DefaultDateMode: DateModeBusiness,
	},
}

func ResolveMaterialReport(report string) (MaterialReportSpec, bool) {
	spec, ok := materialReportRegistry[report]
	return spec, ok
}

// MaterialStatsQuery filters the generic material statistics report used by
// the mobile and web 木片入库 / 收粮情况 / 酒曲情况 / 酒糟出库 pages.
type MaterialStatsQuery struct {
	From                 time.Time
	To                   time.Time
	Report               string
	DateMode             string
	Direction            string
	MaterialCodes        []string
	ExcludeMaterialCodes []string
	PartyCode            string
	IncludeRecords       bool
}

type MaterialStatsParty struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

type MaterialStats struct {
	From               string                  `json:"from"`
	To                 string                  `json:"to"`
	DateMode           string                  `json:"dateMode"`
	TimeZone           string                  `json:"timeZone"`
	GeneratedAt        time.Time               `json:"generatedAt"`
	TotalNetMilliTonne int64                   `json:"totalNetMilliTonne"`
	TicketCount        int64                   `json:"ticketCount"`
	ByDirection        ByDirectionSummary      `json:"byDirection"`
	Days               []DistillerGrainsDay    `json:"days"`
	Records            []DistillerGrainsRecord `json:"records"`
	Parties            []MaterialStatsParty    `json:"parties"`
}
