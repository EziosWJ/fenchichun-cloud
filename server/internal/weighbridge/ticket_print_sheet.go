package weighbridge

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// PrintSheet is the cloud-side reproduction of the factory compact paper view.
// The mobile client renders it generically so the field order stays aligned
// with the factory "最终单据" preview.
type PrintSheet struct {
	Template string         `json:"template"`
	WidthMM  int            `json:"widthMm"`
	HeightMM int            `json:"heightMm"`
	Layers   int            `json:"layers"`
	Title    string         `json:"title"`
	Marks    []string       `json:"marks"`
	Rows     [][]PrintField `json:"rows"`
}

type PrintField struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

var printSheetZone = time.FixedZone("Asia/Shanghai", 8*60*60)

// BuildTicketPrintSheet mirrors compactPrintSheet on the factory side using
// only the fields already synchronized into wb_cloud_ticket.
func BuildTicketPrintSheet(result TicketResult) PrintSheet {
	snapshot := result.Ticket
	title := strings.TrimSpace(snapshot.Title)
	if title == "" {
		title = "酒厂过磅单"
	}

	marks := []string{}
	if snapshot.EntryType == "manual_supplement" {
		marks = append(marks, "人工补单")
	}
	if snapshot.PreviousTicketNo != nil && strings.TrimSpace(*snapshot.PreviousTicketNo) != "" {
		marks = append(marks, "重开单")
	}
	if result.Status == "void" {
		marks = append(marks, "已作废")
	}

	partyLabel, business := "供货方", "入厂卸货"
	if snapshot.Direction == "outbound" {
		partyLabel, business = "收货方", "出厂装货"
	}

	material := strings.TrimSpace(snapshot.MaterialName)
	if spec := strings.TrimSpace(snapshot.MaterialSpec); spec != "" {
		if material != "" {
			material += " / "
		}
		material += spec
	}

	first := snapshot.FirstConfirmedAt
	if snapshot.FirstWeighedAt != nil && !snapshot.FirstWeighedAt.IsZero() {
		first = *snapshot.FirstWeighedAt
	}
	second := snapshot.SecondConfirmedAt
	if snapshot.SecondWeighedAt != nil && !snapshot.SecondWeighedAt.IsZero() {
		second = *snapshot.SecondWeighedAt
	}

	netLabel := "净重（吨）"
	if raw := strings.TrimSpace(snapshot.NetAdjustment); raw != "" {
		if amount, err := strconv.ParseFloat(raw, 64); err == nil && amount != 0 {
			direction := "扣"
			if amount < 0 {
				direction = "增"
				amount = -amount
			}
			netLabel = fmt.Sprintf("净重（吨，%s%s）", direction, strconv.FormatFloat(amount, 'f', -1, 64))
		}
	}

	field := func(label, value string) PrintField {
		if strings.TrimSpace(value) == "" {
			value = "—"
		}
		return PrintField{Label: label, Value: value}
	}

	return PrintSheet{
		Template: "weighing-compact-v2",
		WidthMM:  241,
		HeightMM: 93,
		Layers:   5,
		Title:    title,
		Marks:    marks,
		Rows: [][]PrintField{
			{field("单号", snapshot.TicketNo)},
			{field("车牌", snapshot.Plate), field("业务", business)},
			{field(partyLabel, snapshot.PartyName), field("物料", material)},
			{
				field("毛重（吨）", snapshot.FinalGross),
				field("皮重（吨）", snapshot.FinalTare),
				field(netLabel, snapshot.FinalNet),
			},
			{field("首次称重", printSheetTime(first)), field("二次称重", printSheetTime(second))},
			{field("操作员", snapshot.IssuerName), field("司机签字", "________________")},
		},
	}
}

func printSheetTime(value time.Time) string {
	if value.IsZero() {
		return ""
	}
	return value.In(printSheetZone).Format("2006-01-02 15:04:05")
}
