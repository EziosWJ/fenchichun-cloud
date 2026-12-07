package weighbridge

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// RegisterMaterialStatsRoutes exposes the generic material statistics report
// used by the mobile 木片入库 / 收粮情况 / 酒曲情况 pages.
func RegisterMaterialStatsRoutes(authenticated gin.IRouter, handler *Handler) {
	authenticated.GET("/material-stats", handler.materialStats)
}

func splitMaterialCodes(raw string) []string {
	values := []string{}
	for _, part := range strings.Split(raw, ",") {
		if value := strings.TrimSpace(part); value != "" {
			values = append(values, value)
		}
	}
	return values
}

func materialStatsQuery(c *gin.Context) (MaterialStatsQuery, error) {
	query := MaterialStatsQuery{
		Direction:            strings.TrimSpace(c.Query("direction")),
		PartyCode:            strings.TrimSpace(c.Query("partyCode")),
		MaterialCodes:        splitMaterialCodes(c.Query("materialCodes")),
		ExcludeMaterialCodes: splitMaterialCodes(c.Query("excludeMaterialCodes")),
	}
	if query.Direction != "" && query.Direction != "inbound" && query.Direction != "outbound" {
		return query, ErrInvalid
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
		if to.Sub(from) > materialStatsMaxRangeDays*24*time.Hour {
			return query, ErrInvalid
		}
		query.From, query.To, query.IncludeRecords = from, to, true
		return query, nil
	}

	from, to, ok := DistillerGrainsRange(time.Now(), period)
	if !ok {
		return query, ErrInvalid
	}
	query.From, query.To = from, to
	query.IncludeRecords = period == "today" || period == "yesterday"
	return query, nil
}

// materialStats godoc
// @Summary 通用物料统计
// @Description 按方向、物料或排除物料统计业务日净重，支持本日、昨日、本周、上周、本月、上月与任意业务日期段；业务日期以每天 03:00 为界。
// @Tags 酒糟统计
// @Security BearerAuth
// @Param period query string true "today/yesterday/week/last-week/month/last-month/range"
// @Param from query string false "业务开始日期，period=range 时必填"
// @Param to query string false "业务结束日期，period=range 时必填"
// @Param direction query string false "inbound/outbound"
// @Param materialCodes query string false "物料编码，逗号分隔"
// @Param excludeMaterialCodes query string false "排除的物料编码，逗号分隔"
// @Param partyCode query string false "供收方编码"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/material-stats [get]
func (h *Handler) materialStats(c *gin.Context) {
	query, err := materialStatsQuery(c)
	if err != nil {
		managementResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.MaterialStats(c.Request.Context(), query)
	managementResult(c, value, err)
}
