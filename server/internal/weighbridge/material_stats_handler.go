package weighbridge

import (
	"strings"
	"time"

	"fenchichun.local/server/internal/auth"
	"github.com/gin-gonic/gin"
)

// RegisterMaterialStatsRoutes exposes the generic material statistics report
// used by the mobile 木片入库 / 收粮情况 / 酒曲情况 pages.
func RegisterMaterialStatsRoutes(authenticated gin.IRouter, handler *Handler, authz ...auth.Authorizer) {
	authenticated.GET("/material-stats", func(c *gin.Context) {
		if len(authz) > 0 && authz[0] != nil {
			report := strings.TrimSpace(c.Query("report"))
			var mw gin.HandlerFunc
			if report == "" {
				mw = auth.RequireAllPermissions(authz[0], "material-stats:wood-chips", "material-stats:other", "material-stats:koji", "distiller-grains")
			} else {
				mw = auth.RequirePermission(authz[0], materialStatsPermissions(report)...)
			}
			mw(c)
			if c.IsAborted() {
				return
			}
		}
		handler.materialStats(c)
	})
}

func materialStatsPermissions(report string) []string {
	switch report {
	case "woodChips":
		return []string{"material-stats:wood-chips"}
	case "grain":
		return []string{"material-stats:other"}
	case "koji":
		return []string{"material-stats:koji"}
	case "distillerGrains":
		return []string{"distiller-grains"}
	default:
		return []string{"material-stats:wood-chips", "material-stats:other", "material-stats:koji", "distiller-grains"}
	}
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
		Report:               strings.TrimSpace(c.Query("report")),
		Direction:            strings.TrimSpace(c.Query("direction")),
		PartyCode:            strings.TrimSpace(c.Query("partyCode")),
		MaterialCodes:        splitMaterialCodes(c.Query("materialCodes")),
		ExcludeMaterialCodes: splitMaterialCodes(c.Query("excludeMaterialCodes")),
	}
	if query.Direction != "" && query.Direction != "inbound" && query.Direction != "outbound" {
		return query, ErrInvalid
	}

	defaultDateMode := DateModeBusiness
	if query.Report != "" {
		spec, ok := ResolveMaterialReport(query.Report)
		if !ok {
			return query, ErrInvalid
		}
		if len(query.MaterialCodes) > 0 || len(query.ExcludeMaterialCodes) > 0 {
			return query, ErrInvalid
		}
		if spec.Direction != "" {
			if query.Direction != "" && query.Direction != spec.Direction {
				return query, ErrInvalid
			}
			query.Direction = spec.Direction
		}
		query.MaterialCodes = append([]string(nil), spec.MaterialCodes...)
		query.ExcludeMaterialCodes = append([]string(nil), spec.ExcludeMaterialCodes...)
		defaultDateMode = spec.DefaultDateMode
	}

	dateMode, err := ParseDateMode(c.Query("dateMode"), defaultDateMode)
	if err != nil {
		return query, ErrInvalid
	}
	query.DateMode = dateMode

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
		query.From, query.To = from, to
		query.IncludeRecords = true
	} else {
		from, to, ok := StatsRange(time.Now(), period, query.DateMode)
		if !ok {
			return query, ErrInvalid
		}
		query.From, query.To = from, to
		query.IncludeRecords = query.Report != "" || period == "today" || period == "yesterday"
	}

	if rawInclude := strings.TrimSpace(c.Query("includeRecords")); rawInclude != "" {
		switch rawInclude {
		case "true":
			query.IncludeRecords = true
		case "false":
			query.IncludeRecords = false
		default:
			return query, ErrInvalid
		}
	}

	return query, nil
}

// materialStats godoc
// @Summary 通用物料统计
// @Description 按报表类型或方向、物料统计净重与车次，支持自然日(calendar)与业务日(business)窗口及临时主体归并口径。
// @Tags 酒糟统计
// @Security BearerAuth
// @Param period query string true "today/yesterday/week/last-week/month/last-month/range"
// @Param report query string false "woodChips/grain/koji/distillerGrains"
// @Param dateMode query string false "calendar/business"
// @Param from query string false "开始日期，period=range 时必填"
// @Param to query string false "结束日期，period=range 时必填"
// @Param direction query string false "inbound/outbound"
// @Param materialCodes query string false "物料编码，逗号分隔（不能与 report 同传）"
// @Param excludeMaterialCodes query string false "排除的物料编码，逗号分隔（不能与 report 同传）"
// @Param partyCode query string false "结算供收方编码"
// @Param includeRecords query bool false "是否返回逐车明细"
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
