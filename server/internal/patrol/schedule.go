package patrol

import (
	"fmt"
	"sort"
	"time"
)

// WindowStatus describes one scheduled window's evaluation for today.
type WindowStatus struct {
	WindowID    int64  `json:"windowId"`
	Name        string `json:"name"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
	RangeText   string `json:"rangeText"`
	Punched     bool   `json:"punched"`
	Status      string `json:"status"` // done | active | yellow | missed | upcoming
}

// ScheduleEval is the computed state for a windows-mode schedule.
type ScheduleEval struct {
	Status         string
	WindowStatuses []WindowStatus
}

// MissedItem represents one missed patrol window for stats/reporting.
type MissedItem struct {
	Date        string `json:"date"`
	PointID     int64  `json:"pointId"`
	PointCode   string `json:"pointCode"`
	PointName   string `json:"pointName"`
	SiteCode    string `json:"siteCode"`
	SiteName    string `json:"siteName"`
	WindowName  string `json:"windowName"`
	WindowRange string `json:"windowRange"`
}

// PointScheduleContext bundles a point's plan/template for stats & missed calculations.
type PointScheduleContext struct {
	PointID   int64
	PointCode string
	PointName string
	SiteCode  string
	SiteName  string
	StartedAt time.Time
	Required  bool
	Template  *ScheduleTemplate
	Windows   []ScheduleWindow
}

func formatMinuteRange(startMin, endMin int) string {
	return fmt.Sprintf("%02d:%02d-%02d:%02d", startMin/60, startMin%60, endMin/60, endMin%60)
}

// weekdayActive checks whether the given local date is enabled in the 7-bit mask
// (bit 0 = Monday ... bit 6 = Sunday).
func weekdayActive(day time.Time, mask int) bool {
	if mask <= 0 {
		return false
	}
	wd := int(day.Weekday())
	// time.Weekday: Sunday=0, Monday=1..Saturday=6 -> map Monday=0..Sunday=6
	bit := (wd + 6) % 7
	return (mask & (1 << bit)) != 0
}

type windowInterval struct {
	win   ScheduleWindow
	start time.Time
	end   time.Time
}

func buildDayWindows(dayStart time.Time, windows []ScheduleWindow) []windowInterval {
	out := make([]windowInterval, 0, len(windows))
	for _, w := range windows {
		s := dayStart.Add(time.Duration(w.StartMinute) * time.Minute)
		e := dayStart.Add(time.Duration(w.EndMinute) * time.Minute)
		if w.EndMinute <= w.StartMinute {
			e = e.AddDate(0, 0, 1)
		}
		out = append(out, windowInterval{win: w, start: s, end: e})
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].start.Equal(out[j].start) {
			return out[i].start.Before(out[j].start)
		}
		return out[i].win.SortOrder < out[j].win.SortOrder
	})
	return out
}

func hasRecordInRange(records []time.Time, start, end time.Time) bool {
	for _, t := range records {
		if !t.Before(start) && t.Before(end) {
			return true
		}
	}
	return false
}

// EvaluateWindowSchedule computes current status and today's window breakdown.
func EvaluateWindowSchedule(
	now time.Time,
	startedAt time.Time,
	tpl ScheduleTemplate,
	windows []ScheduleWindow,
	records []time.Time,
) ScheduleEval {
	if len(windows) == 0 || !tpl.Enabled {
		return ScheduleEval{Status: "normal", WindowStatuses: []WindowStatus{}}
	}

	localNow := now.In(patrolZone)
	todayStart := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, patrolZone)
	yesterdayStart := todayStart.AddDate(0, 0, -1)

	allIntervals := make([]windowInterval, 0, len(windows)*7)
	for d := -7; d <= 0; d++ {
		day := todayStart.AddDate(0, 0, d)
		if weekdayActive(day, tpl.Weekdays) {
			allIntervals = append(allIntervals, buildDayWindows(day, windows)...)
		}
	}
	var yesterdayIntervals []windowInterval
	if weekdayActive(yesterdayStart, tpl.Weekdays) {
		yesterdayIntervals = buildDayWindows(yesterdayStart, windows)
	}
	var todayIntervals []windowInterval
	if weekdayActive(todayStart, tpl.Weekdays) {
		todayIntervals = buildDayWindows(todayStart, windows)
	}

	lead := time.Duration(tpl.YellowLeadMinutes) * time.Minute
	statuses := make([]WindowStatus, 0, len(todayIntervals)+1)

	// Include yesterday's overnight window in today's breakdown if still active.
	for _, iv := range yesterdayIntervals {
		if !localNow.Before(iv.start) && localNow.Before(iv.end) {
			punched := hasRecordInRange(records, iv.start, iv.end)
			st := "active"
			if punched {
				st = "done"
			} else if iv.end.Sub(localNow) <= lead {
				st = "yellow"
			}
			statuses = append(statuses, WindowStatus{
				WindowID:    iv.win.ID,
				Name:        iv.win.Name + "(昨夜)",
				StartMinute: iv.win.StartMinute,
				EndMinute:   iv.win.EndMinute,
				RangeText:   formatMinuteRange(iv.win.StartMinute, iv.win.EndMinute),
				Punched:     punched,
				Status:      st,
			})
		}
	}

	for _, iv := range todayIntervals {
		punched := hasRecordInRange(records, iv.start, iv.end)
		st := "upcoming"
		switch {
		case punched:
			st = "done"
		case localNow.Before(iv.start):
			st = "upcoming"
		case !localNow.Before(iv.end):
			if iv.end.After(startedAt) {
				st = "missed"
			} else {
				st = "upcoming"
			}
		default:
			if iv.end.Sub(localNow) <= lead {
				st = "yellow"
			} else {
				st = "active"
			}
		}
		statuses = append(statuses, WindowStatus{
			WindowID:    iv.win.ID,
			Name:        iv.win.Name,
			StartMinute: iv.win.StartMinute,
			EndMinute:   iv.win.EndMinute,
			RangeText:   formatMinuteRange(iv.win.StartMinute, iv.win.EndMinute),
			Punched:     punched,
			Status:      st,
		})
	}

	// Determine overall status from active/most recent ended window.
	var active *windowInterval
	var prevEnded *windowInterval
	for i := range allIntervals {
		iv := &allIntervals[i]
		if !iv.end.After(startedAt) {
			continue
		}
		if !localNow.Before(iv.start) && localNow.Before(iv.end) {
			active = iv
		} else if !localNow.Before(iv.end) {
			if prevEnded == nil || iv.end.After(prevEnded.end) {
				prevEnded = iv
			}
		}
	}

	overall := "normal"
	if active != nil {
		if hasRecordInRange(records, active.start, active.end) {
			overall = "normal"
		} else if active.end.Sub(localNow) <= lead {
			overall = "yellow"
		} else if prevEnded != nil && !hasRecordInRange(records, prevEnded.start, prevEnded.end) {
			overall = "red"
		}
	} else if prevEnded != nil && !hasRecordInRange(records, prevEnded.start, prevEnded.end) {
		overall = "red"
	}

	return ScheduleEval{Status: overall, WindowStatuses: statuses}
}

// ComputeWindowStats counts expected, actual (matched to windows) and missed windows in [fromDay, toDay].
func ComputeWindowStats(
	fromDay time.Time,
	toDay time.Time,
	now time.Time,
	contexts []PointScheduleContext,
	recordsByPoint map[int64][]time.Time,
) (expected int64, missed []MissedItem) {
	localNow := now.In(patrolZone)
	for _, ctx := range contexts {
		if !ctx.Required || ctx.Template == nil || ctx.Template.Mode != "windows" || !ctx.Template.Enabled || len(ctx.Windows) == 0 {
			continue
		}
		recs := recordsByPoint[ctx.PointID]
		for day := fromDay; !day.After(toDay); day = day.AddDate(0, 0, 1) {
			if !weekdayActive(day, ctx.Template.Weekdays) {
				continue
			}
			for _, iv := range buildDayWindows(day, ctx.Windows) {
				if iv.end.After(localNow) {
					continue // future or still in progress
				}
				if !iv.end.After(ctx.StartedAt) {
					continue // before plan started
				}
				expected++
				if !hasRecordInRange(recs, iv.start, iv.end) {
					missed = append(missed, MissedItem{
						Date:        day.Format("2006-01-02"),
						PointID:     ctx.PointID,
						PointCode:   ctx.PointCode,
						PointName:   ctx.PointName,
						SiteCode:    ctx.SiteCode,
						SiteName:    ctx.SiteName,
						WindowName:  iv.win.Name,
						WindowRange: formatMinuteRange(iv.win.StartMinute, iv.win.EndMinute),
					})
				}
			}
		}
	}
	return expected, missed
}
