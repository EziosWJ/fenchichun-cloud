package weighbridge

import "time"

const materialStatsMaxRangeDays = 366

// MaterialStatsQuery filters the generic material statistics report used by
// the mobile 木片入库 / 收粮情况 / 酒曲情况 pages. From and To are inclusive
// business dates: business day B runs from 03:00 on B to 03:00 on B+1.
type MaterialStatsQuery struct {
	From                 time.Time
	To                   time.Time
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
	From               string                `json:"from"`
	To                 string                `json:"to"`
	TotalNetMilliTonne int64                 `json:"totalNetMilliTonne"`
	TicketCount        int64                 `json:"ticketCount"`
	Days               []DistillerGrainsDay  `json:"days"`
	Records            []DistillerGrainsRecord `json:"records"`
	Parties            []MaterialStatsParty  `json:"parties"`
}
