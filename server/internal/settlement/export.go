package settlement

import (
	"database/sql"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/platform/xlsx"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var exportStateLabels = map[string]string{
	"open":     "待付款",
	"unpriced": "待定价",
	"pending":  "待确认",
	"paid":     "已结清",
}

func optionalMoneyCell(cents int64, priced bool) xlsx.Cell {
	if !priced {
		return xlsx.StringCell("—")
	}
	return xlsx.MoneyCell(cents)
}

func writeXLSX(c *gin.Context, asciiName, utf8Name string, data []byte) {
	c.Header("Cache-Control", "no-store")
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"; filename*=UTF-8''%s`, asciiName, url.PathEscape(utf8Name)))
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
}

// @Summary 导出酒糟客户账务汇总 Excel
// @Tags 酒糟结算
// @Security BearerAuth
// @Param party query string false "正式客户编码"
// @Param from query string false "起始日"
// @Param to query string false "截止日"
// @Success 200 {file} file
// @Router /api/v1/grain-settlement/exports/summary [get]
func (h *Handler) exportSummary(c *gin.Context) {
	f := filter{party: c.Query("party"), from: c.Query("from"), to: c.Query("to")}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || (f.from != "" && f.to < f.from)) {
		fail(c, invalid)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var l Ledger
	err := h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if a.Customer || !a.CanSummary {
			return forbidden
		}
		l, e = readLedger(tx, a, f)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}

	headers := []string{
		"客户编码", "客户名称", "车次", "总吨数(吨)", "待定价吨数(吨)",
		"待付吨数(吨)", "待付金额(元)", "待确认吨数(吨)", "待确认金额(元)",
		"结清吨数(吨)", "结清金额(元)", "逾期吨数(吨)", "逾期金额(元)", "实际到账(元)",
	}
	all := append([]Summary{l.Total}, l.Summary...)
	rows := make([][]xlsx.Cell, 0, len(all))
	for _, s := range all {
		rows = append(rows, []xlsx.Cell{
			xlsx.StringCell(s.Party),
			xlsx.StringCell(s.Name),
			xlsx.IntCell(int64(s.Count)),
			xlsx.TonsCell(s.Kg),
			xlsx.TonsCell(s.Unpriced),
			xlsx.TonsCell(s.OpenKg),
			xlsx.MoneyCell(s.Open),
			xlsx.TonsCell(s.PendingKg),
			xlsx.MoneyCell(s.Pending),
			xlsx.TonsCell(s.PaidKg),
			xlsx.MoneyCell(s.Paid),
			xlsx.TonsCell(s.OverdueKg),
			xlsx.MoneyCell(s.Overdue),
			xlsx.MoneyCell(s.Received),
		})
	}
	data, err := xlsx.BuildTypedXLSX("客户账务汇总", headers, rows)
	if err != nil {
		fail(c, err)
		return
	}
	day := today()
	writeXLSX(c, fmt.Sprintf("grain-settlement-summary-%s.xlsx", day), fmt.Sprintf("酒糟客户账务汇总_%s.xlsx", day), data)
}

// @Summary 导出酒糟结算磅单明细 Excel
// @Tags 酒糟结算
// @Security BearerAuth
// @Param party query string false "正式客户编码"
// @Param from query string false "起始日"
// @Param to query string false "截止日"
// @Param state query string false "结算状态(unpriced/open/pending/paid)"
// @Param overdue query boolean false "仅导出逾期"
// @Param site query string false "厂区编码"
// @Param keyword query string false "车牌或磅单号关键字"
// @Success 200 {file} file
// @Router /api/v1/grain-settlement/exports/tickets [get]
func (h *Handler) exportTickets(c *gin.Context) {
	f := filter{party: c.Query("party"), from: c.Query("from"), to: c.Query("to")}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || (f.from != "" && f.to < f.from)) {
		fail(c, invalid)
		return
	}
	stateFilter := strings.TrimSpace(c.Query("state"))
	overdueOnly := c.Query("overdue") == "true"
	siteFilter := strings.TrimSpace(c.Query("site"))
	keyword := strings.ToLower(strings.TrimSpace(c.Query("keyword")))

	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var l Ledger
	err := h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if a.Customer || !a.CanTickets {
			return forbidden
		}
		l, e = readLedger(tx, a, f)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}

	headers := []string{
		"业务日", "厂区", "客户编码", "客户名称", "磅单号", "车牌",
		"净重(吨)", "单价(元/吨)", "金额(元)", "结算状态", "是否逾期", "关联凭证号",
	}
	rows := make([][]xlsx.Cell, 0, len(l.Tickets))
	for _, t := range l.Tickets {
		if stateFilter != "" && t.State != stateFilter {
			continue
		}
		if overdueOnly && !t.Overdue {
			continue
		}
		if siteFilter != "" && t.Site != siteFilter {
			continue
		}
		if keyword != "" &&
			!strings.Contains(strings.ToLower(t.Plate), keyword) &&
			!strings.Contains(strings.ToLower(t.Number), keyword) {
			continue
		}
		overdueText := "否"
		if t.Overdue {
			overdueText = "逾期"
		}
		paymentCell := xlsx.StringCell("—")
		if t.PaymentID > 0 {
			paymentCell = xlsx.IntCell(t.PaymentID)
		}
		label := exportStateLabels[t.State]
		if label == "" {
			label = t.State
		}
		rows = append(rows, []xlsx.Cell{
			xlsx.StringCell(t.Day),
			xlsx.StringCell(t.Site),
			xlsx.StringCell(t.Party),
			xlsx.StringCell(t.Name),
			xlsx.StringCell(t.Number),
			xlsx.StringCell(t.Plate),
			xlsx.TonsCell(t.Kg),
			optionalMoneyCell(t.Cents, t.Cents > 0),
			optionalMoneyCell(t.Amount, t.Cents > 0),
			xlsx.StringCell(label),
			xlsx.StringCell(overdueText),
			paymentCell,
		})
	}
	data, err := xlsx.BuildTypedXLSX("结算磅单明细", headers, rows)
	if err != nil {
		fail(c, err)
		return
	}
	day := today()
	writeXLSX(c, fmt.Sprintf("grain-settlement-tickets-%s.xlsx", day), fmt.Sprintf("酒糟结算磅单明细_%s.xlsx", day), data)
}

// @Summary 导出酒糟实收银行流水 Excel（财务专用）
// @Tags 酒糟结算
// @Security BearerAuth
// @Param from query string false "到账起始日"
// @Param to query string false "到账截止日"
// @Param party query string false "正式客户编码"
// @Param account query string false "收款账户标识"
// @Param serial query string false "银行流水号关键字"
// @Success 200 {file} file
// @Router /api/v1/grain-settlement/exports/receipts [get]
func (h *Handler) exportReceipts(c *gin.Context) {
	f := receiptFilter{
		from:    c.Query("from"),
		to:      c.Query("to"),
		party:   c.Query("party"),
		account: c.Query("account"),
		serial:  c.Query("serial"),
	}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || (f.from != "" && f.to < f.from)) {
		fail(c, invalid)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var out ReceiptsResponse
	err := h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if a.Customer || !a.Finance || (!a.CanReceipts && !a.LegacyRoot) {
			return forbidden
		}
		out, e = readReceipts(tx, f)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}

	headers := []string{
		"实际到账日期", "银行流水号", "收款账户标识", "客户编码", "客户名称",
		"到账金额(元)", "关联凭证号", "关联车次", "关联净重(吨)", "核销确认人", "核销确认时间",
	}
	rows := make([][]xlsx.Cell, 0, len(out.Items)+1)
	for _, item := range out.Items {
		confirmedAt := ""
		if item.ConfirmedAt != nil {
			confirmedAt = item.ConfirmedAt.In(time.FixedZone("CST", 8*3600)).Format("2006-01-02 15:04")
		}
		rows = append(rows, []xlsx.Cell{
			xlsx.StringCell(item.Received),
			xlsx.StringCell(item.Serial),
			xlsx.StringCell(item.Account),
			xlsx.StringCell(item.Party),
			xlsx.StringCell(item.Name),
			xlsx.MoneyCell(item.Amount),
			xlsx.IntCell(item.PaymentID),
			xlsx.IntCell(int64(item.TicketCount)),
			xlsx.TonsCell(item.TotalKg),
			xlsx.StringCell(item.ConfirmedBy),
			xlsx.StringCell(confirmedAt),
		})
	}
	rows = append(rows, []xlsx.Cell{
		xlsx.StringCell("合计"),
		xlsx.StringCell(""),
		xlsx.StringCell(""),
		xlsx.StringCell(""),
		xlsx.StringCell(""),
		xlsx.MoneyCell(out.TotalAmount),
		xlsx.StringCell(fmt.Sprintf("%d 笔", out.TotalCount)),
		xlsx.StringCell(""),
		xlsx.StringCell(""),
		xlsx.StringCell(""),
		xlsx.StringCell(""),
	})
	data, err := xlsx.BuildTypedXLSX("实收银行流水", headers, rows)
	if err != nil {
		fail(c, err)
		return
	}
	day := today()
	writeXLSX(c, fmt.Sprintf("grain-settlement-receipts-%s.xlsx", day), fmt.Sprintf("酒糟实收银行流水_%s.xlsx", day), data)
}

// @Summary 导出单客户酒糟对账单 Excel
// @Tags 酒糟结算
// @Security BearerAuth
// @Param party query string true "正式客户编码"
// @Param from query string false "起始日"
// @Param to query string false "截止日"
// @Param ticketIds query string false "指定待付款磅单 ID 逗号分隔（为空时导出全部待付款磅单）"
// @Success 200 {file} file
// @Router /api/v1/grain-settlement/exports/statement [get]
func (h *Handler) exportStatement(c *gin.Context) {
	party := strings.TrimSpace(c.Query("party"))
	from := c.Query("from")
	to := c.Query("to")
	rawIDs := strings.TrimSpace(c.Query("ticketIds"))
	if party == "" || (from != "" && !validDate(from)) || (to != "" && (!validDate(to) || (from != "" && to < from))) {
		fail(c, invalid)
		return
	}
	var wantedIDs []int64
	if rawIDs != "" {
		for _, part := range strings.Split(rawIDs, ",") {
			part = strings.TrimSpace(part)
			if part == "" {
				continue
			}
			id, err := strconv.ParseInt(part, 10, 64)
			if err != nil || id <= 0 {
				fail(c, invalid)
				return
			}
			wantedIDs = append(wantedIDs, id)
		}
		if len(wantedIDs) == 0 {
			fail(c, invalid)
			return
		}
	}

	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var partyName string
	var selected []Ticket
	err := h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if a.Customer || (!a.CanSummary && !a.CanTickets) {
			return forbidden
		}
		if err := tx.Raw("SELECT name FROM wb_cloud_party WHERE code=? AND is_customer", party).Scan(&partyName).Error; err != nil {
			return err
		}
		if partyName == "" {
			return problem("未找到指定客户")
		}
		l, e := readLedger(tx, a, filter{party: party, from: from, to: to})
		if e != nil {
			return e
		}
		if len(wantedIDs) > 0 {
			byID := make(map[int64]Ticket, len(l.Tickets))
			for _, t := range l.Tickets {
				byID[t.ID] = t
			}
			seen := make(map[int64]bool, len(wantedIDs))
			for _, id := range wantedIDs {
				if seen[id] {
					continue
				}
				seen[id] = true
				t, ok := byID[id]
				if !ok || t.State != "open" {
					return conflict("所选磅单已变化或不再处于待付款状态，请刷新后重试")
				}
				selected = append(selected, t)
			}
		} else {
			for _, t := range l.Tickets {
				if t.State == "open" {
					selected = append(selected, t)
				}
			}
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}

	sort.Slice(selected, func(i, j int) bool {
		if selected[i].Day == selected[j].Day {
			return selected[i].ID < selected[j].ID
		}
		return selected[i].Day < selected[j].Day
	})

	type segment struct {
		day    string
		cents  int64
		count  int
		kg     int64
		amount int64
	}
	segMap := map[string]*segment{}
	var segKeys []string
	var totalKg, totalAmount int64
	for _, t := range selected {
		totalKg += t.Kg
		totalAmount += t.Amount
		k := fmt.Sprintf("%s|%d", t.Day, t.Cents)
		seg, ok := segMap[k]
		if !ok {
			seg = &segment{day: t.Day, cents: t.Cents}
			segMap[k] = seg
			segKeys = append(segKeys, k)
		}
		seg.count++
		seg.kg += t.Kg
		seg.amount += t.Amount
	}
	sort.Slice(segKeys, func(i, j int) bool {
		si, sj := segMap[segKeys[i]], segMap[segKeys[j]]
		if si.day == sj.day {
			return si.cents < sj.cents
		}
		return si.day < sj.day
	})

	rangeLabel := "全部日期"
	if from != "" || to != "" {
		if from == "" {
			rangeLabel = "至 " + to
		} else if to == "" {
			rangeLabel = from + " 起"
		} else {
			rangeLabel = from + " 至 " + to
		}
	}

	rows := [][]xlsx.Cell{
		{xlsx.StringCell("客户"), xlsx.StringCell(fmt.Sprintf("%s (%s)", partyName, party))},
		{xlsx.StringCell("统计区间"), xlsx.StringCell(rangeLabel)},
		{xlsx.StringCell("总车次"), xlsx.IntCell(int64(len(selected)))},
		{xlsx.StringCell("总净重(吨)"), xlsx.TonsCell(totalKg)},
		{xlsx.StringCell("应收合计(元)"), xlsx.MoneyCell(totalAmount)},
		{},
		{xlsx.StringCell("按业务日 / 单价分段小计")},
		{
			xlsx.StringCell("业务日"),
			xlsx.StringCell("单价(元/吨)"),
			xlsx.StringCell("车次"),
			xlsx.StringCell("净重(吨)"),
			xlsx.StringCell("小计金额(元)"),
		},
	}
	for _, k := range segKeys {
		seg := segMap[k]
		rows = append(rows, []xlsx.Cell{
			xlsx.StringCell(seg.day),
			optionalMoneyCell(seg.cents, seg.cents > 0),
			xlsx.IntCell(int64(seg.count)),
			xlsx.TonsCell(seg.kg),
			xlsx.MoneyCell(seg.amount),
		})
	}
	rows = append(rows, []xlsx.Cell{
		xlsx.StringCell("合计"),
		xlsx.StringCell(""),
		xlsx.IntCell(int64(len(selected))),
		xlsx.TonsCell(totalKg),
		xlsx.MoneyCell(totalAmount),
	})
	rows = append(rows,
		[]xlsx.Cell{},
		[]xlsx.Cell{xlsx.StringCell("逐车磅单明细")},
		[]xlsx.Cell{
			xlsx.StringCell("业务日"),
			xlsx.StringCell("厂区"),
			xlsx.StringCell("磅单号"),
			xlsx.StringCell("车牌"),
			xlsx.StringCell("净重(吨)"),
			xlsx.StringCell("单价(元/吨)"),
			xlsx.StringCell("金额(元)"),
			xlsx.StringCell("状态"),
			xlsx.StringCell("是否逾期"),
		},
	)
	for _, t := range selected {
		overdueText := "否"
		if t.Overdue {
			overdueText = "逾期"
		}
		label := exportStateLabels[t.State]
		if label == "" {
			label = t.State
		}
		rows = append(rows, []xlsx.Cell{
			xlsx.StringCell(t.Day),
			xlsx.StringCell(t.Site),
			xlsx.StringCell(t.Number),
			xlsx.StringCell(t.Plate),
			xlsx.TonsCell(t.Kg),
			optionalMoneyCell(t.Cents, t.Cents > 0),
			optionalMoneyCell(t.Amount, t.Cents > 0),
			xlsx.StringCell(label),
			xlsx.StringCell(overdueText),
		})
	}

	data, err := xlsx.BuildTypedXLSX("客户对账单", nil, rows)
	if err != nil {
		fail(c, err)
		return
	}
	day := today()
	writeXLSX(c, fmt.Sprintf("grain-settlement-statement-%s-%s.xlsx", party, day), fmt.Sprintf("酒糟对账单_%s_%s.xlsx", partyName, day), data)
}
