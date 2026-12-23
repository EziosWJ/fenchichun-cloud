package mobile

import (
	"context"
	"errors"
	"log/slog"
	"slices"

	"fenchichun.local/server/internal/grainintake"
)

var errForbidden = errors.New("应用权限已变化，请刷新后重试")
var errInvalid = errors.New("请选择不重复的常用应用，最多八项")

type Preferences struct {
	ModuleIDs     []string `json:"moduleIds" maxItems:"8"`
	PrimaryAction *string  `json:"primaryAction"`
}

func (p Preferences) validate(allowed []string) error {
	if p.ModuleIDs == nil || len(p.ModuleIDs) > 8 {
		return errInvalid
	}
	for i, id := range p.ModuleIDs {
		if slices.Contains(p.ModuleIDs[:i], id) {
			return errInvalid
		}
		if !slices.Contains(allowed, id) {
			return errForbidden
		}
	}
	if p.PrimaryAction != nil && !slices.Contains(allowed, *p.PrimaryAction) {
		return errForbidden
	}
	return nil
}
func (p *Preferences) filter(allowed []string) {
	p.ModuleIDs = slices.DeleteFunc(p.ModuleIDs, func(id string) bool { return !slices.Contains(allowed, id) })
	if p.PrimaryAction != nil && !slices.Contains(allowed, *p.PrimaryAction) {
		p.PrimaryAction = nil
	}
}

type Item struct {
	ID        int64  `json:"id"`
	Title     string `json:"title"`
	Subtitle  string `json:"subtitle"`
	AmountFen *int64 `json:"amountFen,omitempty"`
	SiteCode  string `json:"siteCode,omitempty"`
}
type Queue struct {
	ModuleID  string `json:"moduleId"`
	Available bool   `json:"available"`
	Total     int64  `json:"total"`
	Items     []Item `json:"items"`
}
type Workspace struct {
	Queues []Queue `json:"queues"`
}

type service struct {
	repo  repository
	grain *grainintake.Service
}

func (s service) workspace(ctx context.Context, id int64, site string) (Workspace, error) {
	out := Workspace{Queues: []Queue{}}
	user, err := s.repo.employee(ctx, id)
	if err != nil {
		return out, err
	}
	add := func(q Queue, err error) {
		if err != nil {
			slog.WarnContext(ctx, "岗位队列读取失败", "module", q.ModuleID, "userId", id)
			q.Available = false
		}
		out.Queues = append(out.Queues, q)
	}
	canConfirm, err := s.repo.hasPermission(ctx, id, "grain-settlement:confirm")
	if err != nil {
		slog.WarnContext(ctx, "岗位队列权限检查失败", "module", "grain-settlement-confirm", "userId", id)
	} else if canConfirm {
		add(s.repo.receipts(ctx, id))
	}
	if slices.Contains(user.ModuleIDs, "customer-settlement") {
		add(s.repo.customerSettlement(ctx, id))
	}
	for _, name := range []string{"guard", "store", "lab"} {
		key := "grain-intake-" + name
		if !slices.Contains(user.ModuleIDs, key) {
			continue
		}
		q := Queue{ModuleID: key, Items: []Item{}}
		page, err := s.grain.Trips(ctx, id, grainintake.Query{Page: 1, PageSize: 2, Queue: name, SiteCode: site})
		if errors.Is(err, grainintake.ErrForbidden) {
			continue
		}
		if err == nil {
			q.Available = true
			q.Total = page.Total
			for _, trip := range page.Records {
				state := "待卸粮确认"
				switch name {
				case "guard":
					state = "出门证已开具"
					if trip.Stage == "rejected" {
						state = "拒收退厂"
					}
				case "lab":
					state = "待化验"
				}
				q.Items = append(q.Items, Item{ID: trip.ID, Title: trip.Plate, Subtitle: trip.MaterialName + " · " + state, SiteCode: trip.SiteCode})
			}
		}
		add(q, err)
	}
	return out, nil
}
