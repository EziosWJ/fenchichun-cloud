package grainoutbound

import (
	"context"
	"strings"
	"time"

	"gorm.io/gorm"
)

// expireWebByPlate applies the same expiry semantics as the account flow but
// scopes them to one physical plate at one site/scale. This lets multiple
// trucks stay in the first_recorded state while the scale itself remains free.
func (r *Repository) expireWebByPlate(ctx context.Context, db *gorm.DB, siteCode, scaleCode, plate string, now time.Time) error {
	var firstIDs []int64
	if err := db.WithContext(ctx).Table("grain_outbound_weighing").
		Where("site_code = ? AND scale_code = ? AND plate = ? AND status = ? AND expires_at IS NOT NULL AND expires_at < ?",
			siteCode, scaleCode, plate, statusFirstQRReady, now).
		Pluck("id", &firstIDs).Error; err != nil {
		return err
	}
	if len(firstIDs) > 0 {
		if err := db.WithContext(ctx).Table("grain_outbound_weighing").Where("id IN ?", firstIDs).
			Updates(map[string]any{
				"status": statusExpired, "expires_at": nil,
				"message": "首磅二维码已过期，请重新生成", "updated_at": now,
			}).Error; err != nil {
			return err
		}
		if err := db.WithContext(ctx).Table("grain_outbound_handoff").
			Where("weighing_id IN ? AND status IN ?", firstIDs, []string{handoffIssued, handoffFailed}).
			Updates(map[string]any{"status": handoffExpired, "updated_at": now}).Error; err != nil {
			return err
		}
	}
	return db.WithContext(ctx).Table("grain_outbound_weighing").
		Where("site_code = ? AND scale_code = ? AND plate = ? AND status = ? AND expires_at IS NOT NULL AND expires_at < ?",
			siteCode, scaleCode, plate, statusFirstRecorded, now).
		Updates(map[string]any{
			"status": statusExpired, "expires_at": nil,
			"message": ErrExpired.Error(), "updated_at": now,
		}).Error
}

func (r *Repository) ActiveWebByPlate(ctx context.Context, siteCode, scaleCode, plate string) (*Weighing, error) {
	now := time.Now()
	if err := r.releaseExpiredHolds(ctx, r.db, siteCode, scaleCode, now); err != nil {
		return nil, err
	}
	if err := r.expireWebByPlate(ctx, r.db, siteCode, scaleCode, plate, now); err != nil {
		return nil, err
	}
	var row Weighing
	result := r.db.WithContext(ctx).Table("grain_outbound_weighing w").
		Select(webWeighingSelect).
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = w.site_code").
		Where("w.site_code = ? AND w.scale_code = ? AND w.plate = ? AND w.status IN ?",
			siteCode, scaleCode, plate, activeStatuses).
		Order("w.id DESC").Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &row, nil
}

func (r *Repository) WebWeighingByID(ctx context.Context, sessionID int64, siteCode, scaleCode string, id int64) (*Weighing, error) {
	var row Weighing
	result := r.db.WithContext(ctx).Table("grain_outbound_weighing w").
		Select(webWeighingSelect).
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = w.site_code").
		Where("w.id = ? AND w.site_code = ? AND w.scale_code = ? AND (w.web_session_id = ? OR w.status IN ?)",
			id, siteCode, scaleCode, sessionID, activeStatuses).
		Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &row, nil
}

const webWeighingSelect = `w.id, w.user_id, w.web_session_id, w.status, w.source, w.plate, w.party_code,
	COALESCE(p.name, '') AS party_name, w.site_code,
	COALESCE(s.name, '') AS site_name, w.scale_code,
	w.first_weight_milli_tonne, w.first_at,
	COALESCE(w.second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
	w.second_at, w.net_milli_tonne, COALESCE(w.ticket_no, '') AS ticket_no,
	w.factory_task_no, w.capture_status, w.message, w.expires_at`

func weighingPlateTx(ctx context.Context, tx *gorm.DB, weighingID int64) string {
	var plate string
	_ = tx.WithContext(ctx).Table("grain_outbound_weighing").Select("plate").
		Where("id = ?", weighingID).Scan(&plate).Error
	return plate
}

func (r *Repository) webActiveByPlateTx(ctx context.Context, tx *gorm.DB, siteCode, scaleCode, plate string) (*Weighing, error) {
	var row Weighing
	result := tx.WithContext(ctx).Table("grain_outbound_weighing").
		Select(`id, user_id, web_session_id, status, source, plate, party_code, site_code, scale_code,
			first_weight_milli_tonne, first_at,
			COALESCE(second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
			second_at, net_milli_tonne, COALESCE(ticket_no, '') AS ticket_no,
			factory_task_no, capture_status, message, expires_at`).
		Where("site_code = ? AND scale_code = ? AND plate = ? AND status IN ?",
			siteCode, scaleCode, plate, activeStatuses).
		Order("id DESC").Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &row, nil
}

func (r *Repository) CreateWebFirstQR(ctx context.Context, session *WebSession, plate, partyCode string, weight int64, at time.Time) (*Weighing, error) {
	plate = NormalizePlate(plate)
	if err := ValidatePlate(plate); err != nil {
		return nil, err
	}
	ttl := r.HoldTTL(ctx)
	token, tokenHash, err := newHandoffToken()
	if err != nil {
		return nil, err
	}
	var weighingID int64
	var qrExpiresAt time.Time
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.lockScale(ctx, tx, session.SiteCode, session.ScaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, session.SiteCode, session.ScaleCode, at); err != nil {
			return err
		}
		if err := r.expireWebByPlate(ctx, tx, session.SiteCode, session.ScaleCode, plate, at); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, session.SiteCode, session.ScaleCode)
		if err != nil {
			return err
		}
		if hold != nil {
			if NormalizePlate(weighingPlateTx(ctx, tx, hold.WeighingID)) != plate {
				return &ScaleBusyError{Remaining: hold.ExpiresAt.Sub(at)}
			}
			if hold.Action != "first" {
				return ErrActive
			}
			var existing Weighing
			if err := tx.Table("grain_outbound_weighing").Select("status").
				Where("id = ?", hold.WeighingID).Take(&existing).Error; err != nil {
				return err
			}
			if existing.Status != statusFirstQRReady {
				return ErrConflict
			}
			if weight <= 0 {
				return ErrNoWeight
			}
			weighingID, qrExpiresAt = hold.WeighingID, hold.ExpiresAt
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighingID).
				Updates(map[string]any{
					"plate": plate, "party_code": partyCode,
					"web_session_id":           session.ID,
					"first_weight_milli_tonne": weight, "first_at": at,
					"updated_at": at, "message": "",
				}).Error; err != nil {
				return err
			}
			if err := tx.Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
				Updates(map[string]any{
					"web_session_id": session.ID, "user_id": nil,
					"weight_milli_tonne": weight, "locked_at": at, "updated_at": at,
				}).Error; err != nil {
				return err
			}
			if err := r.supersedeHandoffs(ctx, tx, weighingID, "first", at); err != nil {
				return err
			}
			return r.insertHandoffAt(ctx, tx, weighingID, "first", tokenHash, at, qrExpiresAt)
		}

		existing, err := r.webActiveByPlateTx(ctx, tx, session.SiteCode, session.ScaleCode, plate)
		if err != nil {
			return err
		}
		if existing != nil {
			if existing.Status == statusFirstQRReady {
				if err := tx.Table("grain_outbound_weighing").Where("id = ?", existing.ID).
					Updates(map[string]any{
						"status": statusExpired, "expires_at": nil,
						"message": "首磅二维码已过期，请重新生成", "updated_at": at,
					}).Error; err != nil {
					return err
				}
				if err := r.supersedeHandoffs(ctx, tx, existing.ID, "first", at); err != nil {
					return err
				}
			} else {
				return ErrActive
			}
		}
		if weight <= 0 {
			return ErrNoWeight
		}
		expires := at.Add(ttl)
		if err := tx.Raw(`INSERT INTO grain_outbound_weighing
			(user_id, web_session_id, plate, party_code, site_code, scale_code,
			 first_weight_milli_tonne, first_at, status, source, expires_at, updated_at)
			VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'web', ?, ?) RETURNING id`,
			session.ID, plate, partyCode, session.SiteCode, session.ScaleCode,
			weight, at, statusFirstQRReady, expires, at).Scan(&weighingID).Error; err != nil {
			return err
		}
		if err := r.insertHold(ctx, tx, holdRow{
			SiteCode: session.SiteCode, ScaleCode: session.ScaleCode,
			UserID: 0, WebSessionID: &session.ID,
			WeighingID: weighingID, Action: "first",
			WeightMilliTonne: weight, LockedAt: at, ExpiresAt: expires,
		}); err != nil {
			return err
		}
		qrExpiresAt = expires
		return r.insertHandoffAt(ctx, tx, weighingID, "first", tokenHash, at, qrExpiresAt)
	})
	if err != nil {
		return nil, err
	}
	current, err := r.byID(ctx, weighingID)
	if err != nil {
		return nil, err
	}
	current.QR = &HandoffQR{Value: handoffPrefix + token, ExpiresAt: qrExpiresAt}
	return current, nil
}

func (r *Repository) CreateWebSecondQR(ctx context.Context, session *WebSession, plate string, weight int64, at time.Time) (*Weighing, error) {
	plate = NormalizePlate(plate)
	ttl := r.HoldTTL(ctx)
	token, tokenHash, err := newHandoffToken()
	if err != nil {
		return nil, err
	}
	var weighingID int64
	var qrExpiresAt time.Time
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.lockScale(ctx, tx, session.SiteCode, session.ScaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, session.SiteCode, session.ScaleCode, at); err != nil {
			return err
		}
		if err := r.expireWebByPlate(ctx, tx, session.SiteCode, session.ScaleCode, plate, at); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, session.SiteCode, session.ScaleCode)
		if err != nil {
			return err
		}
		if hold != nil {
			if NormalizePlate(weighingPlateTx(ctx, tx, hold.WeighingID)) != plate {
				return &ScaleBusyError{Remaining: hold.ExpiresAt.Sub(at)}
			}
			if hold.Action != "second" {
				return ErrActive
			}
			var existing Weighing
			if err := tx.Table("grain_outbound_weighing").Select("status, first_weight_milli_tonne").
				Where("id = ?", hold.WeighingID).Take(&existing).Error; err != nil {
				return err
			}
			if existing.Status != statusSecondQRReady {
				return ErrConflict
			}
			if weight <= existing.FirstWeightMilliTonne {
				return ErrWeight
			}
			weighingID, qrExpiresAt = hold.WeighingID, hold.ExpiresAt
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighingID).
				Updates(map[string]any{
					"second_weight_milli_tonne": weight, "second_at": at,
					"web_session_id": session.ID,
					"updated_at":     at, "message": "",
				}).Error; err != nil {
				return err
			}
			if err := tx.Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
				Updates(map[string]any{
					"web_session_id": session.ID, "user_id": nil,
					"weight_milli_tonne": weight, "locked_at": at, "updated_at": at,
				}).Error; err != nil {
				return err
			}
			if err := r.supersedeHandoffs(ctx, tx, weighingID, "second", at); err != nil {
				return err
			}
			return r.insertHandoffAt(ctx, tx, weighingID, "second", tokenHash, at, qrExpiresAt)
		}

		existing, err := r.webActiveByPlateTx(ctx, tx, session.SiteCode, session.ScaleCode, plate)
		if err != nil {
			return err
		}
		if existing == nil {
			return ErrNoFirst
		}
		if existing.Status != statusFirstRecorded && existing.Status != statusSecondQRReady {
			return ErrConflict
		}
		if existing.ExpiresAt != nil && existing.ExpiresAt.Before(at) {
			return ErrExpired
		}
		if weight <= existing.FirstWeightMilliTonne {
			return ErrWeight
		}
		weighingID = existing.ID
		if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighingID).
			Updates(map[string]any{
				"status":                    statusSecondQRReady,
				"second_weight_milli_tonne": weight,
				"second_at":                 at,
				"web_session_id":            session.ID,
				"updated_at":                at,
				"message":                   "",
			}).Error; err != nil {
			return err
		}
		expires := at.Add(ttl)
		if err := r.insertHold(ctx, tx, holdRow{
			SiteCode: session.SiteCode, ScaleCode: session.ScaleCode,
			UserID: 0, WebSessionID: &session.ID,
			WeighingID: weighingID, Action: "second",
			WeightMilliTonne: weight, LockedAt: at, ExpiresAt: expires,
		}); err != nil {
			return err
		}
		if err := r.supersedeHandoffs(ctx, tx, weighingID, "second", at); err != nil {
			return err
		}
		qrExpiresAt = expires
		return r.insertHandoffAt(ctx, tx, weighingID, "second", tokenHash, at, qrExpiresAt)
	})
	if err != nil {
		return nil, err
	}
	current, err := r.byID(ctx, weighingID)
	if err != nil {
		return nil, err
	}
	current.QR = &HandoffQR{Value: handoffPrefix + token, ExpiresAt: qrExpiresAt}
	return current, nil
}

func (r *Repository) CancelWeb(ctx context.Context, session *WebSession, plate string) error {
	now := time.Now()
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.lockScale(ctx, tx, session.SiteCode, session.ScaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, session.SiteCode, session.ScaleCode, now); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, session.SiteCode, session.ScaleCode)
		if err != nil {
			return err
		}
		if hold == nil || hold.Status != holdHeld ||
			NormalizePlate(weighingPlateTx(ctx, tx, hold.WeighingID)) != NormalizePlate(plate) {
			return ErrConflict
		}
		if err := r.releaseHoldForWeighing(ctx, tx, hold, "用户取消占用", now); err != nil {
			return err
		}
		return r.supersedeHandoffs(ctx, tx, hold.WeighingID, hold.Action, now)
	})
}

// WebHistory lists completed mobile-web tickets for the reprint sheet. The
// public page is scoped to the session's site/scale and a short recent window.
// The plate filter matches any substring of the normalized plate.
func (r *Repository) WebHistory(ctx context.Context, siteCode, scaleCode string, from time.Time, plate, partyCode string, limit int) ([]WebHistoryItem, error) {
	if limit < 1 || limit > 100 {
		limit = 50
	}
	query := r.db.WithContext(ctx).Table("grain_outbound_weighing w").
		Select(`w.id, COALESCE(w.ticket_no, '') AS ticket_no, w.plate,
			w.party_code, COALESCE(p.name, '') AS party_name,
			w.first_weight_milli_tonne,
			COALESCE(w.second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
			COALESCE(w.net_milli_tonne, 0) AS net_milli_tonne,
			w.first_at, w.second_at,
			COALESCE((
				SELECT a.status FROM wb_cloud_print_attempt a
				WHERE a.site_code = w.site_code AND a.ticket_no = w.ticket_no
				ORDER BY a.attempt_no DESC, a.id DESC LIMIT 1
			), 'unprinted') AS print_status,
			COALESCE((
				SELECT COUNT(*) FROM wb_cloud_print_attempt a
				WHERE a.site_code = w.site_code AND a.ticket_no = w.ticket_no AND a.intent = 'reprint'
			), 0) AS reprint_count`).
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Where("w.site_code = ? AND w.scale_code = ? AND w.status = 'completed' AND w.source = 'web'", siteCode, scaleCode).
		Where("COALESCE(w.ticket_no, '') <> ''").
		Where("COALESCE(w.second_at, w.first_at) >= ?", from)
	if plate = NormalizePlate(plate); plate != "" {
		query = query.Where("strpos(w.plate, ?) > 0", plate)
	}
	if partyCode = strings.TrimSpace(partyCode); partyCode != "" {
		query = query.Where("w.party_code = ?", partyCode)
	}
	var items []WebHistoryItem
	err := query.Order("COALESCE(w.second_at, w.first_at) DESC, w.id DESC").Limit(limit).Scan(&items).Error
	if err != nil {
		return nil, err
	}
	return items, nil
}

// WebHistoryWeighingByID grants the history sheet access to a completed ticket
// for a limited recent window. It is intentionally separate from
// WebWeighingByID, which keeps live/completion records session-scoped.
func (r *Repository) WebHistoryWeighingByID(ctx context.Context, siteCode, scaleCode string, id int64, from time.Time) (*Weighing, error) {
	var row Weighing
	result := r.db.WithContext(ctx).Table("grain_outbound_weighing w").
		Select(webWeighingSelect).
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = w.site_code").
		Where("w.id = ? AND w.site_code = ? AND w.scale_code = ? AND w.status = 'completed' AND w.source = 'web'",
			id, siteCode, scaleCode).
		Where("COALESCE(w.ticket_no, '') <> ''").
		Where("COALESCE(w.second_at, w.first_at) >= ?", from).
		Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &row, nil
}
