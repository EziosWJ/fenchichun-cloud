package grainoutbound

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrForbidden    = errors.New("没有酒糟出库权限")
	ErrConflict     = errors.New("过磅状态已变化，请刷新后重试")
	ErrActive       = errors.New("已有进行中的酒糟过磅，请先完成当前车辆")
	ErrNoFirst      = errors.New("请先完成首磅")
	ErrWeight       = errors.New("回磅重量必须大于首磅重量")
	ErrExpired      = errors.New("首磅已超过回磅有效期，请联系厂端处理；当前已恢复首磅流程")
	ErrHandoff      = errors.New("二维码已失效，请重新生成")
	ErrTerminated   = errors.New("首磅任务已终止，请重新首磅")
	ErrLockedWeight = errors.New("厂端回传重量与手机锁定值不一致")
	ErrNoWeight     = errors.New("地磅读数无效，请等待有效重量")
)

// ScaleBusyError carries the remaining hold time so the mobile and factory can
// display the same countdown without trusting their local clocks.
type ScaleBusyError struct{ Remaining time.Duration }

func (e *ScaleBusyError) Error() string {
	if e.Remaining <= 0 {
		return "称重台使用中，请稍后再试"
	}
	return "称重台使用中，" + formatRemaining(e.Remaining)
}

// ClaimNotExpiredError prevents a supervisor from releasing a hold while the
// factory is still inside its five-minute claim window.
type ClaimNotExpiredError struct{ Remaining time.Duration }

func (e *ClaimNotExpiredError) Error() string {
	if e.Remaining <= 0 {
		return "厂端处理已超时，可以强制释放"
	}
	return "厂端处理尚未超时，" + formatRemaining(e.Remaining) + "后可强制释放"
}

func formatRemaining(d time.Duration) string {
	total := int64(d / time.Second)
	if total < 0 {
		total = 0
	}
	return fmt.Sprintf("剩余 %d 分 %d 秒", total/60, total%60)
}

const (
	distillerCode        = "C-M-0006"
	businessZone         = "Asia/Shanghai"
	sessionTTLConfigKey  = "grain.outbound-session-ttl-minutes"
	sessionTTLDefault    = 6 * time.Hour
	sessionTTLMinMinutes = 30
	sessionTTLMaxMinutes = 7 * 24 * 60

	holdTTLConfigKey = "grain.outbound-hold-ttl-minutes"
	holdTTLDefault   = 10 * time.Minute
	claimTimeout     = 5 * time.Minute

	maxReprintsConfigKey = "grain.outbound-max-reprints"
	maxReprintsDefault   = 5
	maxReprintsMin       = 1
	maxReprintsMax       = 20

	handoffPrefix = "fc-handoff:"

	statusFirstQRReady = "first_qr_ready"
	statusFirstScanning  = "first_scanning"
	statusFirstRecorded  = "first_recorded"
	statusSecondQRReady  = "second_qr_ready"
	statusSecondScanning = "second_scanning"
	statusCompleted      = "completed"
	statusExpired        = "expired"
	statusCancelled      = "cancelled"
	statusTerminated     = "terminated"

	handoffIssued     = "issued"
	handoffClaimed    = "claimed"
	handoffCompleted  = "completed"
	handoffFailed     = "failed"
	handoffSuperseded = "superseded"
	handoffExpired    = "expired"

	holdHeld     = "held"
	holdClaimed  = "claimed"
	holdReleased = "released"
	holdExpired  = "expired"
)

var activeStatuses = []string{
	statusFirstQRReady, statusFirstScanning, statusFirstRecorded,
	statusSecondQRReady, statusSecondScanning,
}

type Repository struct{ db *gorm.DB }

func NewRepository(db *gorm.DB) *Repository { return &Repository{db: db} }

// HoldStatus returns the single live hold on a scale. Expired holds are released
// first so both the phone and the factory workstation observe the same state.
func (r *Repository) HoldStatus(ctx context.Context, siteCode, scaleCode string, viewerUserID int64) (*ScaleHoldView, error) {
	now := time.Now()
	if err := r.releaseExpiredHolds(ctx, r.db, siteCode, scaleCode, now); err != nil {
		return nil, err
	}
	var row holdViewRow
	result := r.db.WithContext(ctx).Table("grain_outbound_scale_hold h").
		Select(`h.id, h.site_code, h.scale_code, h.user_id, h.web_session_id, h.weighing_id, h.action,
			h.status, h.weight_milli_tonne, h.locked_at, h.expires_at, h.claimed_at,
			COALESCE(w.plate, '') AS plate,
			COALESCE(NULLIF(u.nickname, ''), u.username, p.name, '') AS mobile_account`).
		Joins("LEFT JOIN sys_user u ON u.id = h.user_id").
		Joins("LEFT JOIN grain_outbound_weighing w ON w.id = h.weighing_id").
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Where("h.site_code = ? AND h.scale_code = ? AND h.status IN ?",
			siteCode, scaleCode, []string{holdHeld, holdClaimed}).
		Order("h.id DESC").Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	remaining := int64(row.ExpiresAt.Sub(now) / time.Second)
	claimElapsed := int64(0)
	claimExpired := false
	if row.Status == holdClaimed && row.ClaimedAt != nil {
		claimElapsed = int64(now.Sub(*row.ClaimedAt) / time.Second)
		if claimElapsed < 0 {
			claimElapsed = 0
		}
		deadline := row.ClaimedAt.Add(claimTimeout)
		remaining = int64(deadline.Sub(now) / time.Second)
		claimExpired = remaining <= 0
	}
	if remaining < 0 {
		remaining = 0
	}
	return &ScaleHoldView{
		Active: true, Mine: viewerUserID != 0 && row.UserID == viewerUserID,
		ID: row.ID, WeighingID: row.WeighingID, Action: row.Action, Status: row.Status,
		Plate: row.Plate, MobileAccount: row.MobileAccount,
		WeightMilliTonne: row.WeightMilliTonne, LockedAt: &row.LockedAt,
		ExpiresAt: &row.ExpiresAt, ClaimedAt: row.ClaimedAt,
		RemainingSeconds: remaining, ClaimElapsedSeconds: claimElapsed,
		ClaimExpired:    claimExpired,
		CanForceRelease: row.Status == holdHeld || claimExpired,
	}, nil
}

// HoldStatusWeb is the anonymous-page view of the scale hold. A resumed page
// may use a different browser session, so matching the plate also counts as
// "mine" while the same truck is being handled at the same scale.
func (r *Repository) HoldStatusWeb(ctx context.Context, siteCode, scaleCode, plate string, webSessionID int64) (*ScaleHoldView, error) {
	now := time.Now()
	if err := r.releaseExpiredHolds(ctx, r.db, siteCode, scaleCode, now); err != nil {
		return nil, err
	}
	var row holdViewRow
	result := r.db.WithContext(ctx).Table("grain_outbound_scale_hold h").
		Select(`h.id, h.site_code, h.scale_code, h.user_id, h.web_session_id, h.weighing_id, h.action,
			h.status, h.weight_milli_tonne, h.locked_at, h.expires_at, h.claimed_at,
			COALESCE(w.plate, '') AS plate,
			COALESCE(NULLIF(u.nickname, ''), u.username, p.name, '') AS mobile_account`).
		Joins("LEFT JOIN sys_user u ON u.id = h.user_id").
		Joins("LEFT JOIN grain_outbound_weighing w ON w.id = h.weighing_id").
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Where("h.site_code = ? AND h.scale_code = ? AND h.status IN ?",
			siteCode, scaleCode, []string{holdHeld, holdClaimed}).
		Order("h.id DESC").Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	remaining := int64(row.ExpiresAt.Sub(now) / time.Second)
	claimElapsed := int64(0)
	claimExpired := false
	if row.Status == holdClaimed && row.ClaimedAt != nil {
		claimElapsed = int64(now.Sub(*row.ClaimedAt) / time.Second)
		if claimElapsed < 0 {
			claimElapsed = 0
		}
		deadline := row.ClaimedAt.Add(claimTimeout)
		remaining = int64(deadline.Sub(now) / time.Second)
		claimExpired = remaining <= 0
	}
	if remaining < 0 {
		remaining = 0
	}
	mine := (webSessionID > 0 && row.WebSessionID != nil && *row.WebSessionID == webSessionID) ||
		(plate != "" && NormalizePlate(row.Plate) == NormalizePlate(plate))
	return &ScaleHoldView{
		Active: true, Mine: mine,
		ID: row.ID, WeighingID: row.WeighingID, Action: row.Action, Status: row.Status,
		Plate: row.Plate, MobileAccount: row.MobileAccount,
		WeightMilliTonne: row.WeightMilliTonne, LockedAt: &row.LockedAt,
		ExpiresAt: &row.ExpiresAt, ClaimedAt: row.ClaimedAt,
		RemainingSeconds: remaining, ClaimElapsedSeconds: claimElapsed,
		ClaimExpired:    claimExpired,
		CanForceRelease: row.Status == holdHeld || claimExpired,
	}, nil
}

// HoldTTL reads 配置管理 → 手机称重码占用有效期. Invalid or missing values fall
// back to ten minutes and are clamped to the documented 1-60 minute range.
func (r *Repository) HoldTTL(ctx context.Context) time.Duration {
	var raw string
	err := r.db.WithContext(ctx).Table("sys_config").Select("config_value").
		Where("config_key = ? AND deleted = 0 AND status = 1", holdTTLConfigKey).
		Scan(&raw).Error
	if err != nil {
		return holdTTLDefault
	}
	minutes, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || minutes < 1 || minutes > 60 {
		return holdTTLDefault
	}
	return time.Duration(minutes) * time.Minute
}

// SessionTTL reads 配置管理 → 酒糟首磅回磅有效期. It controls how long a
// confirmed first weigh may stay open before the mobile client returns to a
// fresh first weigh. Invalid or missing values fall back to six hours.
func (r *Repository) SessionTTL(ctx context.Context) time.Duration {
	var raw string
	err := r.db.WithContext(ctx).Table("sys_config").Select("config_value").
		Where("config_key = ? AND deleted = 0 AND status = 1", sessionTTLConfigKey).
		Scan(&raw).Error
	if err != nil {
		return sessionTTLDefault
	}
	return parseSessionTTL(raw)
}

func parseSessionTTL(raw string) time.Duration {
	minutes, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || minutes < sessionTTLMinMinutes || minutes > sessionTTLMaxMinutes {
		return sessionTTLDefault
	}
	return time.Duration(minutes) * time.Minute
}

// MaxReprints reads 配置管理 → 手机网页补打次数上限. Missing, disabled,
// deleted or out-of-range values fall back to five.
func (r *Repository) MaxReprints(ctx context.Context) int {
	var raw string
	err := r.db.WithContext(ctx).Table("sys_config").Select("config_value").
		Where("config_key = ? AND deleted = 0 AND status = 1", maxReprintsConfigKey).
		Scan(&raw).Error
	if err != nil {
		return maxReprintsDefault
	}
	return parseMaxReprints(raw)
}

func parseMaxReprints(raw string) int {
	count, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || count < maxReprintsMin || count > maxReprintsMax {
		return maxReprintsDefault
	}
	return count
}

// ForceReleaseHold is the supervisor escape hatch. An unscanned hold can be
// released immediately; a claimed hold may only be released after the factory
// claim timeout. It only releases the scale lease: an existing factory
// awaiting_second task is a business record and must be terminated explicitly
// by the operator, not as a side effect of releasing the scale.
func (r *Repository) ForceReleaseHold(ctx context.Context, siteCode, scaleCode, reason, operator string) error {
	reason = strings.TrimSpace(reason)
	operator = strings.TrimSpace(operator)
	if operator != "" {
		reason = "操作员[" + operator + "]：" + reason
	}
	now := time.Now()
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.lockScale(ctx, tx, siteCode, scaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, siteCode, scaleCode, now); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, siteCode, scaleCode)
		if err != nil {
			return err
		}
		if hold == nil {
			return nil
		}
		if hold.Status == holdClaimed {
			deadline := now
			if hold.ClaimedAt != nil {
				deadline = hold.ClaimedAt.Add(claimTimeout)
			}
			if deadline.After(now) {
				return &ClaimNotExpiredError{Remaining: deadline.Sub(now)}
			}
		}
		var weighing struct {
			Status string
		}
		if err := tx.Table("grain_outbound_weighing").
			Select("status").Where("id = ?", hold.WeighingID).Take(&weighing).Error; err != nil {
			return err
		}
		if err := tx.Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
			Updates(map[string]any{
				"status": holdReleased, "released_at": now,
				"release_reason": reason, "updated_at": now,
			}).Error; err != nil {
			return err
		}
		switch hold.Action {
		case "first":
			if weighing.Status == statusFirstQRReady || weighing.Status == statusFirstScanning {
				if err := tx.Table("grain_outbound_weighing").Where("id = ?", hold.WeighingID).
					Updates(map[string]any{
						"status": statusExpired, "message": reason,
						"expires_at": nil, "updated_at": now,
					}).Error; err != nil {
					return err
				}
			}
		case "second":
			if weighing.Status == statusSecondQRReady || weighing.Status == statusSecondScanning {
				if err := tx.Table("grain_outbound_weighing").Where("id = ?", hold.WeighingID).
					Updates(map[string]any{
						"status":                    statusFirstRecorded,
						"second_weight_milli_tonne": 0,
						"second_at":                 nil,
						"net_milli_tonne":           0,
						"message":                   reason,
						"updated_at":                now,
					}).Error; err != nil {
					return err
				}
			}
		}
		return r.supersedeHandoffs(ctx, tx, hold.WeighingID, hold.Action, now)
	})
}

func (r *Repository) Claim(ctx context.Context, token, siteCode, scaleCode string) (ClaimResponse, error) {
	tokenHash := hashToken(token)
	var result ClaimResponse
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		now := time.Now()
		siteCode, scaleCode = strings.TrimSpace(siteCode), strings.TrimSpace(scaleCode)
		if err := r.releaseExpiredHolds(ctx, tx, siteCode, scaleCode, now); err != nil {
			return err
		}
		var handoff handoffRow
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("token_hash = ?", tokenHash).Take(&handoff).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrHandoff
			}
			return err
		}
		if handoff.Status != handoffIssued && handoff.Status != handoffClaimed && handoff.Status != handoffCompleted && handoff.Status != handoffFailed {
			return ErrHandoff
		}
		if (handoff.Status == handoffIssued || handoff.Status == handoffFailed) && handoff.ExpiresAt.Before(now) {
			return ErrHandoff
		}
		var weighing Weighing
		if err := tx.Table("grain_outbound_weighing").Where("id = ?", handoff.WeighingID).Take(&weighing).Error; err != nil {
			return err
		}
		if weighing.SiteCode != siteCode || weighing.ScaleCode != scaleCode {
			return ErrHandoff
		}
		if handoff.Status != handoffCompleted {
			if handoff.Action == "first" && weighing.Status != statusFirstQRReady && weighing.Status != statusFirstScanning {
				return ErrConflict
			}
			if handoff.Action == "second" && weighing.Status != statusSecondQRReady && weighing.Status != statusSecondScanning {
				return ErrConflict
			}
		}
		var hold *holdRow
		if handoff.Status != handoffCompleted {
			var row holdRow
			err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				Where("weighing_id = ? AND action = ? AND status IN ?", weighing.ID, handoff.Action, []string{holdHeld, holdClaimed}).
				Order("id DESC").Take(&row).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrHandoff
			}
			if err != nil {
				return err
			}
			if row.SiteCode != siteCode || row.ScaleCode != scaleCode {
				return ErrHandoff
			}
			hold = &row
			if hold.Status == holdHeld {
				if hold.ExpiresAt.Before(now) {
					return ErrHandoff
				}
				if err := tx.Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
					Updates(map[string]any{"status": holdClaimed, "claimed_at": now, "updated_at": now}).Error; err != nil {
					return err
				}
			}
		}
		claimStatus := handoff.Status
		if handoff.Status == handoffIssued || handoff.Status == handoffFailed {
			status := statusFirstScanning
			if handoff.Action == "second" {
				status = statusSecondScanning
			}
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
				Updates(map[string]any{"status": status, "updated_at": now}).Error; err != nil {
				return err
			}
			if err := tx.Table("grain_outbound_handoff").Where("id = ?", handoff.ID).
				Updates(map[string]any{"status": handoffClaimed, "claimed_at": now, "updated_at": now}).Error; err != nil {
				return err
			}
			claimStatus = handoffClaimed
		}
		partyName := ""
		_ = tx.Table("wb_cloud_party").Select("COALESCE(name, '')").
			Where("code = ?", weighing.PartyCode).Scan(&partyName).Error
		account := partyName
		if weighing.WebSessionID == nil {
			if err := tx.Table("sys_user").Select("COALESCE(NULLIF(nickname, ''), username)").
				Where("id = ?", weighingUserID(tx, weighing.ID)).Scan(&account).Error; err != nil {
				return err
			}
		} else if strings.TrimSpace(account) == "" {
			account = "网页客户"
		}
		expiresAt := handoff.ExpiresAt
		if hold != nil {
			expiresAt = hold.ExpiresAt
		}
		previousFactoryTaskNo := ""
		if handoff.Action == "first" {
			if weighing.WebSessionID != nil {
				_ = tx.Table("grain_outbound_weighing").
					Select("COALESCE(factory_task_no, '')").
					Where("site_code = ? AND scale_code = ? AND plate = ? AND status = ? AND factory_task_no <> '' AND id <> ?",
						weighing.SiteCode, weighing.ScaleCode, weighing.Plate, statusExpired, weighing.ID).
					Order("id DESC").Limit(1).Scan(&previousFactoryTaskNo).Error
			} else {
				userID := weighing.UserID
				if userID == 0 {
					userID = weighingUserID(tx, weighing.ID)
				}
				_ = tx.Table("grain_outbound_weighing").
					Select("COALESCE(factory_task_no, '')").
					Where("user_id = ? AND plate = ? AND status = ? AND factory_task_no <> '' AND id <> ?",
						userID, weighing.Plate, statusExpired, weighing.ID).
					Order("id DESC").Limit(1).Scan(&previousFactoryTaskNo).Error
			}
		}
		result = ClaimResponse{
			HandoffID: handoff.ID, WeighingID: weighing.ID, Action: handoff.Action,
			Status: claimStatus, Plate: weighing.Plate, PartyCode: weighing.PartyCode,
			PartyName: partyName, MaterialCode: distillerCode, MobileAccount: account,
			SiteCode: weighing.SiteCode, ScaleCode: weighing.ScaleCode,
			FactoryTaskNo: weighing.FactoryTaskNo, PreviousFactoryTaskNo: previousFactoryTaskNo,
			FirstWeightMilliTonne: weighing.FirstWeightMilliTonne,
			FirstAt:               weighing.FirstAt, SecondWeightMilliTonne: weighing.SecondWeightMilliTonne,
			SecondAt: weighing.SecondAt, ExpiresAt: expiresAt,
		}
		return nil
	})
	return result, err
}

func (r *Repository) Result(ctx context.Context, in ResultRequest) error {
	sessionTTL := r.SessionTTL(ctx)
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		now := time.Now()
		var handoff handoffRow
		var err error
		if strings.TrimSpace(in.Token) != "" {
			tokenHash := hashToken(in.Token)
			err = tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				Where("token_hash = ?", tokenHash).Take(&handoff).Error
		} else if in.WeighingID > 0 {
			// Factory-side reconciliation after a stuck claim. The public
			// handoff token is not stored on the factory PC, so the cloud finds
			// the latest handoff for the weighing/action and applies the same
			// locked-weight checks as a token result.
			err = tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				Where("weighing_id = ? AND action = ?", in.WeighingID, strings.TrimSpace(in.Action)).
				Order("id DESC").Take(&handoff).Error
		} else {
			return ErrHandoff
		}
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrHandoff
			}
			return err
		}
		if handoff.Action != strings.TrimSpace(in.Action) {
			return ErrHandoff
		}
		if handoff.Status == handoffCompleted {
			return nil
		}
		if handoff.Status != handoffClaimed && handoff.Status != handoffIssued && handoff.Status != handoffFailed {
			return ErrHandoff
		}
		var weighing Weighing
		if err := tx.Table("grain_outbound_weighing").Where("id = ?", handoff.WeighingID).Take(&weighing).Error; err != nil {
			return err
		}
		if weighing.SiteCode != strings.TrimSpace(in.SiteCode) || weighing.ScaleCode != strings.TrimSpace(in.ScaleCode) {
			return ErrHandoff
		}
		hold, err := r.holdForWeighingTx(ctx, tx, weighing.ID, handoff.Action)
		if err != nil {
			return err
		}
		resultJSON, _ := json.Marshal(in)
		switch strings.TrimSpace(in.Status) {
		case "failed":
			if err := tx.Table("grain_outbound_handoff").Where("id = ?", handoff.ID).
				Updates(map[string]any{"status": handoffFailed, "result": resultJSON, "updated_at": now, "completed_at": now}).Error; err != nil {
				return err
			}
			if err := r.releaseHoldTx(ctx, tx, hold, "厂端采集失败", now); err != nil {
				return err
			}
			if handoff.Action == "second" {
				return tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
					Updates(map[string]any{
						"status":                    statusFirstRecorded,
						"second_weight_milli_tonne": 0,
						"second_at":                 nil,
						"net_milli_tonne":           0,
						"message":                   in.Message,
						"expires_at":                weighing.FirstAt.Add(sessionTTL),
						"updated_at":                now,
					}).Error
			}
			return tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
				Updates(map[string]any{
					"status": statusExpired, "message": in.Message,
					"expires_at": nil, "updated_at": now,
				}).Error
		case "terminated":
			if err := tx.Table("grain_outbound_handoff").Where("id = ?", handoff.ID).
				Updates(map[string]any{"status": handoffCompleted, "result": resultJSON, "updated_at": now, "completed_at": now}).Error; err != nil {
				return err
			}
			if err := r.releaseHoldTx(ctx, tx, hold, "厂端终止", now); err != nil {
				return err
			}
			return tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
				Updates(map[string]any{"status": statusTerminated, "message": in.Message, "expires_at": nil, "updated_at": now}).Error
		case "first_recorded":
			if handoff.Action != "first" || weighing.FirstWeightMilliTonne <= 0 || weighing.FirstAt.IsZero() {
				return ErrHandoff
			}
			// The QR-generation snapshot is authoritative for mobile handoff.
			// The factory may send the same locked value back for compatibility;
			// it must never replace the locked value with a later D12 reading.
			if in.FirstWeightMilliTonne != 0 && in.FirstWeightMilliTonne != weighing.FirstWeightMilliTonne {
				return ErrLockedWeight
			}
			if err := tx.Table("grain_outbound_handoff").Where("id = ?", handoff.ID).
				Updates(map[string]any{"status": handoffCompleted, "result": resultJSON, "updated_at": now, "completed_at": now}).Error; err != nil {
				return err
			}
			if err := r.releaseHoldTx(ctx, tx, hold, "厂端已确认首磅", now); err != nil {
				return err
			}
			lockedAt := weighing.FirstAt
			expires := lockedAt.Add(sessionTTL)
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
				Updates(map[string]any{
					"status":                    statusFirstRecorded,
					"first_weight_milli_tonne":  weighing.FirstWeightMilliTonne,
					"first_at":                  lockedAt,
					"second_weight_milli_tonne": 0,
					"second_at":                 nil,
					"net_milli_tonne":           0,
					"factory_task_no":           in.FactoryTaskNo,
					"capture_status":            in.CaptureStatus,
					"message":                   in.Message,
					"expires_at":                expires,
					"updated_at":                now,
				}).Error; err != nil {
				return err
			}
			return r.supersedeOtherHandoffs(ctx, tx, weighing.ID, "first", handoff.ID, now)
		case "completed":
			if handoff.Action != "second" || weighing.FirstWeightMilliTonne <= 0 || weighing.SecondWeightMilliTonne <= 0 || weighing.SecondAt == nil || weighing.SecondAt.IsZero() || strings.TrimSpace(in.FactoryTicketNo) == "" {
				return ErrHandoff
			}
			// Keep the two mobile-locked values and their lock time. A factory
			// D12 reading reported here is only a cross-check, never the ticket
			// weight for a mobile_scan handoff.
			if in.FirstWeightMilliTonne != 0 && in.FirstWeightMilliTonne != weighing.FirstWeightMilliTonne {
				return ErrLockedWeight
			}
			if in.SecondWeightMilliTonne != 0 && in.SecondWeightMilliTonne != weighing.SecondWeightMilliTonne {
				return ErrLockedWeight
			}
			net := weighing.SecondWeightMilliTonne - weighing.FirstWeightMilliTonne
			if net <= 0 {
				return ErrWeight
			}
			lockedSecondAt := *weighing.SecondAt
			if err := tx.Table("grain_outbound_handoff").Where("id = ?", handoff.ID).
				Updates(map[string]any{"status": handoffCompleted, "result": resultJSON, "updated_at": now, "completed_at": now}).Error; err != nil {
				return err
			}
			if err := r.releaseHoldTx(ctx, tx, hold, "厂端已出单", now); err != nil {
				return err
			}
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
				Updates(map[string]any{
					"status":                    statusCompleted,
					"second_weight_milli_tonne": weighing.SecondWeightMilliTonne,
					"second_at":                 lockedSecondAt,
					"net_milli_tonne":           net,
					"ticket_no":                 strings.TrimSpace(in.FactoryTicketNo),
					"factory_task_no":           in.FactoryTaskNo,
					"capture_status":            in.CaptureStatus,
					"message":                   in.Message,
					"expires_at":                nil,
					"updated_at":                now,
				}).Error; err != nil {
				return err
			}
			return r.supersedeOtherHandoffs(ctx, tx, weighing.ID, "second", handoff.ID, now)
		default:
			return ErrHandoff
		}
	})
}

func (r *Repository) TerminateByTask(ctx context.Context, siteCode, taskNo, reason string) error {
	now := time.Now()
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var weighing Weighing
		err := tx.Table("grain_outbound_weighing").
			Where("site_code = ? AND factory_task_no = ? AND status IN ?", strings.TrimSpace(siteCode), strings.TrimSpace(taskNo), activeStatuses).
			Order("id DESC").Take(&weighing).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighing.ID).
			Updates(map[string]any{"status": statusTerminated, "message": reason, "expires_at": nil, "updated_at": now}).Error; err != nil {
			return err
		}
		if hold, err := r.activeHoldForWeighingTx(ctx, tx, weighing.ID); err != nil {
			return err
		} else if err := r.releaseHoldTx(ctx, tx, hold, "厂端终止", now); err != nil {
			return err
		}
		return tx.Table("grain_outbound_handoff").
			Where("weighing_id = ? AND status IN ?", weighing.ID, []string{handoffIssued, handoffClaimed, handoffFailed}).
			Updates(map[string]any{"status": handoffSuperseded, "updated_at": now}).Error
	})
}

type holdRow struct {
	ID               int64
	SiteCode         string
	ScaleCode        string
	UserID           int64
	WebSessionID     *int64
	WeighingID       int64
	Action           string
	Status           string
	WeightMilliTonne int64
	LockedAt         time.Time
	ExpiresAt        time.Time
	ClaimedAt        *time.Time
	ReleasedAt       *time.Time
	ReleaseReason    string
}

func (holdRow) TableName() string { return "grain_outbound_scale_hold" }

type holdViewRow struct {
	ID               int64
	SiteCode         string
	ScaleCode        string
	UserID           int64
	WebSessionID     *int64
	WeighingID       int64
	Action           string
	Status           string
	WeightMilliTonne int64
	LockedAt         time.Time
	ExpiresAt        time.Time
	ClaimedAt        *time.Time
	Plate            string
	MobileAccount    string
}

type handoffRow struct {
	ID         int64
	WeighingID int64
	Action     string
	Status     string
	ExpiresAt  time.Time
}

func (handoffRow) TableName() string { return "grain_outbound_handoff" }

// lockScale serializes hold creation/release per physical scale. The partial
// unique index is the last-resort guard across application instances.
func (r *Repository) lockScale(ctx context.Context, tx *gorm.DB, siteCode, scaleCode string) error {
	return tx.WithContext(ctx).Exec("SELECT pg_advisory_xact_lock(hashtext(?))",
		siteCode+":"+scaleCode).Error
}

func (r *Repository) insertHold(ctx context.Context, tx *gorm.DB, hold holdRow) error {
	var userID any
	if hold.UserID > 0 {
		userID = hold.UserID
	}
	return tx.WithContext(ctx).Table("grain_outbound_scale_hold").Create(map[string]any{
		"site_code": hold.SiteCode, "scale_code": hold.ScaleCode,
		"user_id": userID, "web_session_id": hold.WebSessionID,
		"weighing_id": hold.WeighingID,
		"action":      hold.Action, "status": holdHeld,
		"weight_milli_tonne": hold.WeightMilliTonne,
		"locked_at":          hold.LockedAt, "expires_at": hold.ExpiresAt,
		"updated_at": hold.LockedAt,
	}).Error
}

func (r *Repository) activeHoldTx(ctx context.Context, tx *gorm.DB, siteCode, scaleCode string) (*holdRow, error) {
	var row holdRow
	result := tx.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("site_code = ? AND scale_code = ? AND status IN ?",
			siteCode, scaleCode, []string{holdHeld, holdClaimed}).
		Order("id DESC").Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &row, nil
}

func (r *Repository) holdForWeighingTx(ctx context.Context, tx *gorm.DB, weighingID int64, action string) (*holdRow, error) {
	var row holdRow
	err := tx.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("weighing_id = ? AND action = ? AND status IN ?", weighingID, action, []string{holdHeld, holdClaimed}).
		Order("id DESC").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (r *Repository) activeHoldForWeighingTx(ctx context.Context, tx *gorm.DB, weighingID int64) (*holdRow, error) {
	var row holdRow
	err := tx.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("weighing_id = ? AND status IN ?", weighingID, []string{holdHeld, holdClaimed}).
		Order("id DESC").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (r *Repository) releaseHoldTx(ctx context.Context, tx *gorm.DB, hold *holdRow, reason string, now time.Time) error {
	if hold == nil {
		return nil
	}
	return tx.WithContext(ctx).Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
		Updates(map[string]any{
			"status": holdReleased, "released_at": now,
			"release_reason": reason, "updated_at": now,
		}).Error
}

// releaseExpiredHolds turns unscanned holds into expired history. A first QR
// becomes an expired record; a second QR returns to first_recorded so the
// vehicle can rescan admission and retry the second weigh.
func (r *Repository) releaseExpiredHolds(ctx context.Context, db *gorm.DB, siteCode, scaleCode string, now time.Time) error {
	if strings.TrimSpace(siteCode) == "" || strings.TrimSpace(scaleCode) == "" {
		return nil
	}
	var rows []holdRow
	if err := db.WithContext(ctx).Raw(`UPDATE grain_outbound_scale_hold
		SET status = ?, released_at = ?, updated_at = ?
		WHERE site_code = ? AND scale_code = ? AND status = ? AND expires_at < ?
		RETURNING id, site_code, scale_code, user_id, weighing_id, action, status,
			weight_milli_tonne, locked_at, expires_at, claimed_at, released_at, release_reason`,
		holdExpired, now, now, siteCode, scaleCode, holdHeld, now).Scan(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		switch row.Action {
		case "first":
			if err := db.WithContext(ctx).Table("grain_outbound_weighing").
				Where("id = ? AND status = ?", row.WeighingID, statusFirstQRReady).
				Updates(map[string]any{
					"status": statusExpired, "expires_at": nil,
					"message": "首磅二维码已过期，请重新扫描称重二维码后再生成", "updated_at": now,
				}).Error; err != nil {
				return err
			}
		case "second":
			if err := db.WithContext(ctx).Table("grain_outbound_weighing").
				Where("id = ? AND status = ?", row.WeighingID, statusSecondQRReady).
				Updates(map[string]any{
					"status":                    statusFirstRecorded,
					"second_weight_milli_tonne": 0,
					"second_at":                 nil,
					"net_milli_tonne":           0,
					"message":                   "回磅二维码已过期，请重新扫描称重二维码后再生成",
					"updated_at":                now,
				}).Error; err != nil {
				return err
			}
		}
		if err := db.WithContext(ctx).Table("grain_outbound_handoff").
			Where("weighing_id = ? AND action = ? AND status IN ?", row.WeighingID, row.Action,
				[]string{handoffIssued, handoffFailed}).
			Updates(map[string]any{"status": handoffExpired, "updated_at": now}).Error; err != nil {
			return err
		}
	}
	return nil
}

// releaseHoldForWeighing is the user-initiated cancel path for a live hold.
func (r *Repository) releaseHoldForWeighing(ctx context.Context, tx *gorm.DB, hold *holdRow, reason string, now time.Time) error {
	switch hold.Action {
	case "first":
		if err := tx.WithContext(ctx).Table("grain_outbound_weighing").Where("id = ?", hold.WeighingID).
			Updates(map[string]any{"status": statusCancelled, "expires_at": nil, "message": reason, "updated_at": now}).Error; err != nil {
			return err
		}
	case "second":
		if err := tx.WithContext(ctx).Table("grain_outbound_weighing").Where("id = ?", hold.WeighingID).
			Updates(map[string]any{
				"status":                    statusFirstRecorded,
				"second_weight_milli_tonne": 0,
				"second_at":                 nil,
				"net_milli_tonne":           0,
				"message":                   reason,
				"updated_at":                now,
			}).Error; err != nil {
			return err
		}
	default:
		return ErrConflict
	}
	return r.releaseHoldTx(ctx, tx, hold, reason, now)
}

func (r *Repository) byID(ctx context.Context, id int64) (*Weighing, error) {
	var row Weighing
	err := r.db.WithContext(ctx).Table("grain_outbound_weighing w").
		Select(`w.id, w.status, w.source, w.plate, w.party_code,
			COALESCE(p.name, '') AS party_name, w.site_code,
			COALESCE(s.name, '') AS site_name, w.scale_code,
			w.first_weight_milli_tonne, w.first_at,
			COALESCE(w.second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
			w.second_at, w.net_milli_tonne, COALESCE(w.ticket_no, '') AS ticket_no,
			w.factory_task_no, w.capture_status, w.message, w.expires_at`).
		Joins("LEFT JOIN wb_cloud_party p ON p.code = w.party_code").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = w.site_code").
		Where("w.id = ?", id).Take(&row).Error
	return &row, err
}

func (r *Repository) insertHandoffAt(ctx context.Context, tx *gorm.DB, weighingID int64, action, tokenHash string, at, expiresAt time.Time) error {
	return tx.WithContext(ctx).Table("grain_outbound_handoff").Create(map[string]any{
		"weighing_id": weighingID, "action": action, "token_hash": tokenHash,
		"status": handoffIssued, "expires_at": expiresAt, "updated_at": at,
	}).Error
}

func (r *Repository) supersedeHandoffs(ctx context.Context, tx *gorm.DB, weighingID int64, action string, at time.Time) error {
	return tx.WithContext(ctx).Table("grain_outbound_handoff").
		Where("weighing_id = ? AND action = ? AND status IN ?", weighingID, action, []string{handoffIssued, handoffClaimed, handoffFailed}).
		Updates(map[string]any{"status": handoffSuperseded, "updated_at": at}).Error
}

func (r *Repository) supersedeOtherHandoffs(ctx context.Context, tx *gorm.DB, weighingID int64, action string, currentID int64, at time.Time) error {
	return tx.WithContext(ctx).Table("grain_outbound_handoff").
		Where("weighing_id = ? AND action = ? AND id <> ? AND status IN ?", weighingID, action, currentID, []string{handoffIssued, handoffClaimed, handoffFailed}).
		Updates(map[string]any{"status": handoffSuperseded, "updated_at": at}).Error
}

func newHandoffToken() (string, string, error) {
	token, err := randomToken()
	if err != nil {
		return "", "", err
	}
	return token, hashToken(token), nil
}

func randomToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func hashToken(token string) string {
	token = strings.TrimPrefix(strings.TrimSpace(token), "fc-handoff:")
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func weighingUserID(tx *gorm.DB, weighingID int64) int64 {
	var userID int64
	_ = tx.Table("grain_outbound_weighing").Select("user_id").Where("id = ?", weighingID).Scan(&userID).Error
	return userID
}
