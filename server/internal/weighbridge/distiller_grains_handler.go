package weighbridge

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"fenchichun.local/server/internal/auth"
	"github.com/gin-gonic/gin"
)

// RegisterDistillerGrainsRoutes exposes the dedicated distiller grains report
// used by the standalone 酒糟统计 menu.
func RegisterDistillerGrainsRoutes(authenticated gin.IRouter, handler *Handler, authz ...auth.Authorizer) {
	authenticated.GET("/distiller-grains/stats", auth.WithPermission(authz, handler.distillerGrainsStats, "distiller-grains")...)
	authenticated.GET("/distiller-grains/export", auth.WithPermission(authz, handler.distillerGrainsExport, "distiller-grains")...)
}

func distillerGrainsQuery(c *gin.Context) (DistillerGrainsQuery, error) {
	dateMode, err := ParseDateMode(c.Query("dateMode"), DateModeBusiness)
	if err != nil {
		return DistillerGrainsQuery{}, ErrInvalid
	}
	query := DistillerGrainsQuery{
		CustomerCode: strings.TrimSpace(c.Query("customerCode")),
		DateMode:     dateMode,
	}
	period := strings.TrimSpace(c.Query("period"))
	if period == "range" {
		fromText := strings.TrimSpace(c.Query("from"))
		toText := strings.TrimSpace(c.Query("to"))
		if fromText == "" || toText == "" {
			return query, ErrInvalid
		}
		from, err := time.ParseInLocation("2006-01-02", fromText, statementZone)
		if err != nil {
			return query, ErrInvalid
		}
		to, err := time.ParseInLocation("2006-01-02", toText, statementZone)
		if err != nil || to.Before(from) {
			return query, ErrInvalid
		}
		if to.Sub(from) > distillerGrainsMaxRangeDays*24*time.Hour {
			return query, ErrInvalid
		}
		query.From, query.To, query.IncludeRecords = from, to, true
		return query, nil
	}
	from, to, ok := StatsRange(time.Now(), period, dateMode)
	if !ok {
		return query, ErrInvalid
	}
	query.From, query.To = from, to
	// 每个周期都返回逐车记录，页面直接按归属日展开，不再二次查询弹窗。
	query.IncludeRecords = true
	return query, nil
}

// distillerGrainsStats godoc
// @Summary 酒糟出库统计
// @Description 按结算客户筛选酒糟出厂净重，支持本日、昨日、本周、上周、本月、上月与任意日期段；支持 dateMode=business(03:00切日) 或 calendar(00:00切日)。
// @Tags 酒糟统计
// @Security BearerAuth
// @Param period query string true "today/yesterday/week/last-week/month/last-month/range"
// @Param dateMode query string false "business/calendar，默认 business"
// @Param from query string false "开始日期，period=range 时必填"
// @Param to query string false "结束日期，period=range 时必填"
// @Param customerCode query string false "结算客户编码"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/distiller-grains/stats [get]
func (h *Handler) distillerGrainsStats(c *gin.Context) {
	query, err := distillerGrainsQuery(c)
	if err != nil {
		managementResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.DistillerGrainsStats(c.Request.Context(), query)
	managementResult(c, value, err)
}

func formatDistillerTonnes(value int64) string {
	sign := ""
	if value < 0 {
		sign = "-"
		value = -value
	}
	rounded := (value + 5) / 10
	return fmt.Sprintf("%s%d.%02d", sign, rounded/100, rounded%100)
}

// distillerGrainsExport godoc
// @Summary 导出酒糟出库明细（CSV，Excel 可直接打开）
// @Tags 酒糟统计
// @Security BearerAuth
// @Param period query string true "today/yesterday/week/last-week/month/last-month/range"
// @Param dateMode query string false "business/calendar，默认 business"
// @Param exportVersion query string false "1(兼容旧列)/2(含归属日、出单厂区、单号、原主体、结算主体与三位吨数)"
// @Param from query string false "开始日期，period=range 时必填"
// @Param to query string false "结束日期，period=range 时必填"
// @Param customerCode query string false "结算客户编码"
// @Produce text/csv
// @Router /api/v1/distiller-grains/export [get]
func (h *Handler) distillerGrainsExport(c *gin.Context) {
	query, err := distillerGrainsQuery(c)
	if err != nil {
		managementResult(c, nil, ErrInvalid)
		return
	}
	exportVersion := strings.TrimSpace(c.Query("exportVersion"))
	if exportVersion == "" {
		exportVersion = "1"
	}
	if exportVersion != "1" && exportVersion != "2" {
		managementResult(c, nil, ErrInvalid)
		return
	}
	query.IncludeRecords = true
	value, err := h.service.DistillerGrainsStats(c.Request.Context(), query)
	if err != nil {
		managementResult(c, nil, err)
		return
	}
	var rows [][]string
	if exportVersion == "2" {
		rows = [][]string{{"归属日", "出单时间", "出单厂区", "磅单号", "车牌", "原主体", "结算主体", "最终净重(吨)"}}
		for _, record := range value.Records {
			issuedAt := record.IssuedAt.In(statementZone)
			reportDate := record.ReportDate
			if reportDate == "" {
				reportDate = StatsDateOf(record.IssuedAt, value.DateMode).Format("2006-01-02")
			}
			reportingName := record.ReportingPartyName
			if reportingName == "" {
				reportingName = record.PartyName
			}
			rows = append(rows, []string{
				reportDate,
				issuedAt.Format("2006-01-02 15:04:05"),
				record.SiteCode,
				record.TicketNo,
				record.Plate,
				record.PartyName,
				reportingName,
				formatMilliTonneStr(record.NetMilliTonne),
			})
		}
		rows = append(rows, []string{"合计", strconv.FormatInt(value.TicketCount, 10) + " 车", "", "", "", "", "", formatMilliTonneStr(value.TotalNetMilliTonne)})
	} else {
		rows = [][]string{{"日期", "时间", "车牌", "客户", "净重(吨)"}}
		for _, record := range value.Records {
			issuedAt := record.IssuedAt.In(statementZone)
			reportDate := record.ReportDate
			if reportDate == "" {
				reportDate = StatsDateOf(record.IssuedAt, value.DateMode).Format("2006-01-02")
			}
			displayParty := record.ReportingPartyName
			if displayParty == "" {
				displayParty = record.PartyName
			}
			rows = append(rows, []string{
				reportDate,
				issuedAt.Format("15:04"),
				record.Plate,
				displayParty,
				formatDistillerTonnes(record.NetMilliTonne),
			})
		}
		rows = append(rows, []string{"合计", strconv.FormatInt(value.TicketCount, 10) + " 车", "", "", formatDistillerTonnes(value.TotalNetMilliTonne)})
	}
	customer := ""
	if query.CustomerCode != "" {
		for _, item := range value.Customers {
			if item.Code == query.CustomerCode {
				customer = item.Name
				break
			}
		}
	}
	name := "酒糟统计"
	if customer != "" {
		name += "-" + customer
	}
	filename := fmt.Sprintf("%s-%s至%s.csv", name, value.From, value.To)
	var buffer bytes.Buffer
	buffer.Write([]byte{0xef, 0xbb, 0xbf})
	writer := csv.NewWriter(&buffer)
	if err := writer.WriteAll(rows); err != nil {
		managementResult(c, nil, err)
		return
	}
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buffer.Bytes())
}
