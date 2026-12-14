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
	ErrNoAccount    = errors.New("未绑定出库人和车牌")
	ErrConflict     = errors.New("过磅状态已变化，请刷新后重试")
	ErrActive       = errors.New("已有进行中的酒糟过磅，请先完成当前车辆")
	ErrNoFirst      = errors.New("请先完成首磅")
	ErrWeight       = errors.New("回磅重量必须大于首磅重量")
	ErrExpired      = errors.New("首磅已超过回磅有效期，请联系厂端处理；当前已恢复首磅流程")
	ErrHandoff      = errors.New("二维码已失效，请重新生成")
	ErrTerminated   = errors.New("首磅任务已终止，请重新首磅")
	ErrLockedWeight = errors.New("厂端回传重量与手机锁定值不一致")
	ErrAdmission    = errors.New("请先扫描称重二维码")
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
	outboundRoleCode     = "GRAIN_OUT"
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

	admissionPrefix = "fc-admit:"
	handoffPrefix   = "fc-handoff:"

	statusFirstQRReady   = "first_qr_ready"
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

func (r *Repository) HasRole(ctx context.Context, userID int64, roleCode string) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Table("sys_user_role ur").
		Joins("JOIN sys_role r ON r.id = ur.role_id").
		Where("ur.user_id = ? AND r.role_code = ? AND r.status = 1 AND r.deleted = 0", userID, roleCode).
		Count(&count).Error
	return count > 0, err
}

func (r *Repository) Account(ctx context.Context, userID int64) (Account, error) {
	var account Account
	err := r.db.WithContext(ctx).Table("grain_outbound_account a").
		Select(`a.user_id, a.party_code, COALESCE(p.name, '') AS party_name, a.plate,
			a.site_code, COALESCE(s.name, '') AS site_name, a.scale_code`).
		Joins("LEFT JOIN wb_cloud_party p ON p.code = a.party_code").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = a.site_code").
		Where("a.user_id = ? AND a.enabled = TRUE", userID).
		Take(&account).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return account, ErrNoAccount
	}
	return account, err
}

func (r *Repository) UserName(ctx context.Context, userID int64) (string, error) {
	var name string
	err := r.db.WithContext(ctx).Table("sys_user").
		Select("COALESCE(NULLIF(nickname, ''), username)").
		Where("id = ?", userID).Scan(&name).Error
	return name, err
}

// Admission returns the permanent admission QR for this account, creating it on
// first use. The token is stored in plaintext because the owner must be able to
// display the same fixed QR again after restarting the mini program.
func (r *Repository) Admission(ctx context.Context, account Account) (*Admission, error) {
	var row admissionRow
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("user_id = ?", account.UserID).Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			token, tokenErr := randomToken()
			if tokenErr != nil {
				return tokenErr
			}
			if err := tx.Exec(`INSERT INTO grain_outbound_admission
				(user_id, token, plate, party_code, site_code, scale_code, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
				ON CONFLICT (user_id) DO NOTHING`,
				account.UserID, token, account.Plate, account.PartyCode,
				account.SiteCode, account.ScaleCode).Error; err != nil {
				return err
			}
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				Where("user_id = ?", account.UserID).Take(&row).Error; err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		if row.PartyCode != account.PartyCode ||
			row.SiteCode != account.SiteCode || row.ScaleCode != account.ScaleCode {
			if err := tx.Table("grain_outbound_admission").Where("id = ?", row.ID).
				Updates(map[string]any{
					"plate": account.Plate, "party_code": account.PartyCode,
					"site_code": account.SiteCode, "scale_code": account.ScaleCode,
					"updated_at": time.Now(),
				}).Error; err != nil {
				return err
			}
			row.Plate, row.PartyCode = account.Plate, account.PartyCode
			row.SiteCode, row.ScaleCode = account.SiteCode, account.ScaleCode
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &Admission{
		QRValue:  admissionPrefix + row.Token,
		Admitted: row.AdmittedAt != nil, AdmittedAt: row.AdmittedAt,
	}, nil
}

// ClaimAdmission consumes an admission QR at the factory scanner. The QR itself
// does not expire; each successful scan refreshes the admitted snapshot, and the
// snapshot is cleared when the mobile creates a weighing QR.
func (r *Repository) ClaimAdmission(ctx context.Context, token, siteCode, scaleCode string) (AdmissionClaimResponse, error) {
	token = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(token), admissionPrefix))
	if token == "" {
		return AdmissionClaimResponse{}, ErrAdmission
	}
	var result AdmissionClaimResponse
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row admissionRow
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("token = ?", token).Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrAdmission
		}
		if err != nil {
			return err
		}
		if row.SiteCode != strings.TrimSpace(siteCode) || row.ScaleCode != strings.TrimSpace(scaleCode) {
			return ErrAdmission
		}
		var account struct {
			Plate   string
			Enabled bool
		}
		if err := tx.Table("grain_outbound_account").
			Select("plate, enabled").Where("user_id = ?", row.UserID).Take(&account).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrAdmission
			}
			return err
		}
		if !account.Enabled {
			return ErrAdmission
		}
		displayPlate := NormalizePlate(account.Plate)
		var activePlate string
		_ = tx.Table("grain_outbound_weighing").Select("plate").
			Where("user_id = ? AND status IN ?", row.UserID, activeStatuses).
			Order("id DESC").Limit(1).Scan(&activePlate).Error
		if normalized := NormalizePlate(activePlate); normalized != "" {
			displayPlate = normalized
		}
		var partyName string
		if err := tx.Table("wb_cloud_party").Select("COALESCE(name, '')").
			Where("code = ?", row.PartyCode).Scan(&partyName).Error; err != nil {
			return err
		}
		now := time.Now()
		if err := tx.Table("grain_outbound_admission").Where("id = ?", row.ID).
			Updates(map[string]any{"admitted_at": now, "updated_at": now}).Error; err != nil {
			return err
		}
		var mobileAccount string
		if err := tx.Table("sys_user").Select("COALESCE(NULLIF(nickname, ''), username)").
			Where("id = ?", row.UserID).Scan(&mobileAccount).Error; err != nil {
			return err
		}
		result = AdmissionClaimResponse{
			Plate: displayPlate, PartyCode: row.PartyCode, PartyName: partyName,
			MobileAccount: mobileAccount, SiteCode: row.SiteCode, ScaleCode: row.ScaleCode,
			AdmittedAt: now, Message: "称重二维码扫描成功",
		}
		return nil
	})
	return result, err
}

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

// Current expires only unscanned QR rows. Once a factory task exists, the
// session stays visible and cannot be replaced by a new first weigh until the
// factory reports a termination.
func (r *Repository) Current(ctx context.Context, account Account) (*Weighing, error) {
	now := time.Now()
	if err := r.releaseExpiredHolds(ctx, r.db, account.SiteCode, account.ScaleCode, now); err != nil {
		return nil, err
	}
	if err := r.expireUnscannedFirst(ctx, r.db, account.UserID, now); err != nil {
		return nil, err
	}
	if err := r.expireTimedOutFirst(ctx, r.db, account.UserID, now); err != nil {
		return nil, err
	}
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
		Where("w.user_id = ?", account.UserID).
		Order("CASE WHEN w.status IN ('first_qr_ready','first_scanning','first_recorded','second_qr_ready','second_scanning') THEN 0 ELSE 1 END, w.id DESC").
		Limit(1).Scan(&row).Error
	if err != nil {
		return nil, err
	}
	if row.ID == 0 {
		return nil, nil
	}
	return &row, nil
}

func (r *Repository) WeighingByID(ctx context.Context, userID, id int64) (*Weighing, error) {
	var row Weighing
	err := r.db.WithContext(ctx).Table("grain_outbound_weighing").
		Select(`id, user_id, status, source, plate, party_code, site_code, scale_code,
			first_weight_milli_tonne, first_at, COALESCE(second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
			second_at, net_milli_tonne, COALESCE(ticket_no, '') AS ticket_no,
			COALESCE(factory_task_no, '') AS factory_task_no, capture_status, message, expires_at`).
		Where("id = ? AND user_id = ?", id, userID).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (r *Repository) History(ctx context.Context, userID int64, q HistoryQuery) (HistoryPage, error) {
	const historyTime = "COALESCE(second_at, first_at, created_at)"
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 || q.PageSize > 50 {
		q.PageSize = 10
	}
	base := r.db.WithContext(ctx).Table("grain_outbound_weighing").
		Where("user_id = ?", userID).
		Where("status NOT IN ?", []string{statusCancelled, statusTerminated})
	if q.Status == "" {
		// Expired QR attempts are retained for audit but kept out of the
		// default history; the mobile can request status=expired explicitly.
		base = base.Where("status <> ?", statusExpired)
	}
	if q.From != nil {
		base = base.Where(historyTime+" >= ?", *q.From)
	}
	if q.To != nil {
		base = base.Where(historyTime+" < ?", *q.To)
	}
	switch q.Type {
	case "first":
		base = base.Where("status NOT IN ?", []string{statusSecondQRReady, statusSecondScanning, statusCompleted})
	case "second":
		base = base.Where("status IN ?", []string{statusSecondQRReady, statusSecondScanning, statusCompleted})
	}
	switch q.Status {
	case "pending":
		base = base.Where("status IN ?", []string{
			statusFirstQRReady, statusFirstScanning, statusFirstRecorded, statusSecondQRReady, statusSecondScanning,
		})
	case "completed":
		base = base.Where("status = ?", statusCompleted)
	case "expired":
		base = base.Where("status = ?", statusExpired)
	}

	var summary struct {
		Total int64
		Net   int64
	}
	if err := base.Session(&gorm.Session{}).
		Select("COUNT(*) AS total, COALESCE(SUM(CASE WHEN status = 'completed' THEN net_milli_tonne ELSE 0 END), 0) AS net").
		Scan(&summary).Error; err != nil {
		return HistoryPage{}, err
	}

	rows := make([]HistoryWeighing, 0)
	const typeExpr = `CASE WHEN status IN ('second_qr_ready','second_scanning','completed') THEN 'second' ELSE 'first' END AS type`
	err := base.Session(&gorm.Session{}).
		Select(`id, ` + typeExpr + `, COALESCE(ticket_no, '') AS ticket_no, status, source, plate,
			first_weight_milli_tonne, COALESCE(second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
			net_milli_tonne, first_at, second_at, COALESCE(factory_task_no, '') AS factory_task_no`).
		Order(historyTime + " DESC, id DESC").
		Offset((q.Page - 1) * q.PageSize).
		Limit(q.PageSize).
		Scan(&rows).Error
	if err != nil {
		return HistoryPage{}, err
	}
	return HistoryPage{
		Records: rows, Total: summary.Total, TotalNetMilliTonne: summary.Net,
		Page: q.Page, PageSize: q.PageSize, HasMore: int64(q.Page*q.PageSize) < summary.Total,
	}, nil
}

// RecentPlates returns distinct recent plates used by the account, ordered by
// most recent weighing session first.
func (r *Repository) RecentPlates(ctx context.Context, userID int64, limit int) ([]string, error) {
	if limit <= 0 {
		limit = 6
	}
	var rawPlates []string
	if err := r.db.WithContext(ctx).Table("grain_outbound_weighing").
		Select("plate").
		Where("user_id = ? AND plate <> '' AND status NOT IN ?", userID, []string{statusCancelled, statusTerminated}).
		Order("id DESC").
		Limit(limit*4).
		Pluck("plate", &rawPlates).Error; err != nil {
		return nil, err
	}
	seen := make(map[string]struct{}, limit)
	plates := make([]string, 0, limit)
	for _, raw := range rawPlates {
		plate := NormalizePlate(raw)
		if plate == "" {
			continue
		}
		if _, exists := seen[plate]; exists {
			continue
		}
		seen[plate] = struct{}{}
		plates = append(plates, plate)
		if len(plates) >= limit {
			break
		}
	}
	return plates, nil
}

func (r *Repository) CreateFirstQR(ctx context.Context, account Account, plate string, weight int64, at time.Time) (*Weighing, error) {
	targetPlate := NormalizePlate(plate)
	if targetPlate == "" {
		targetPlate = NormalizePlate(account.Plate)
	}
	if err := ValidatePlate(targetPlate); err != nil {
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
		if err := r.lockScale(ctx, tx, account.SiteCode, account.ScaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, account.SiteCode, account.ScaleCode, at); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, account.SiteCode, account.ScaleCode)
		if err != nil {
			return err
		}
		if hold != nil {
			if hold.UserID != account.UserID {
				return &ScaleBusyError{Remaining: hold.ExpiresAt.Sub(at)}
			}
			if hold.Action != "first" {
				return ErrActive
			}
			var existing Weighing
			if err := tx.Table("grain_outbound_weighing").Select("status, first_weight_milli_tonne").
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
					"plate": targetPlate, "party_code": account.PartyCode,
					"site_code": account.SiteCode, "scale_code": account.ScaleCode,
					"first_weight_milli_tonne": weight, "first_at": at,
					"updated_at": at, "message": "",
				}).Error; err != nil {
				return err
			}
			if err := tx.Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
				Updates(map[string]any{
					"weight_milli_tonne": weight, "locked_at": at, "updated_at": at,
				}).Error; err != nil {
				return err
			}
			if err := r.supersedeHandoffs(ctx, tx, weighingID, "first", at); err != nil {
				return err
			}
			return r.insertHandoffAt(ctx, tx, weighingID, "first", tokenHash, at, qrExpiresAt)
		}

		// A first_qr_ready row without a hold can only be legacy data. Expire it
		// before creating the new exclusive hold.
		if err := r.expireUnscannedFirst(ctx, tx, account.UserID, at); err != nil {
			return err
		}
		if err := r.expireTimedOutFirst(ctx, tx, account.UserID, at); err != nil {
			return err
		}
		existing, err := r.activeTx(ctx, tx, account.UserID)
		if err != nil {
			return err
		}
		if existing != nil {
			if existing.Status != statusFirstQRReady {
				return ErrActive
			}
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", existing.ID).
				Updates(map[string]any{
					"status": statusExpired, "expires_at": nil,
					"message": "首磅二维码已过期，请重新扫描称重二维码后再生成", "updated_at": at,
				}).Error; err != nil {
				return err
			}
			if err := r.supersedeHandoffs(ctx, tx, existing.ID, "first", at); err != nil {
				return err
			}
		}
		if weight <= 0 {
			return ErrNoWeight
		}
		if err := r.consumeAdmission(ctx, tx, account); err != nil {
			return err
		}
		expires := at.Add(ttl)
		if err := tx.Raw(`INSERT INTO grain_outbound_weighing
			(user_id, plate, party_code, site_code, scale_code, first_weight_milli_tonne, first_at,
			 status, source, expires_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'mobile_scan', ?, ?) RETURNING id`,
			account.UserID, targetPlate, account.PartyCode, account.SiteCode, account.ScaleCode,
			weight, at, statusFirstQRReady, expires, at).Scan(&weighingID).Error; err != nil {
			return err
		}
		if err := r.insertHold(ctx, tx, holdRow{
			SiteCode: account.SiteCode, ScaleCode: account.ScaleCode,
			UserID: account.UserID, WeighingID: weighingID, Action: "first",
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

func (r *Repository) CreateSecondQR(ctx context.Context, account Account, weight int64, at time.Time) (*Weighing, error) {
	ttl := r.HoldTTL(ctx)
	token, tokenHash, err := newHandoffToken()
	if err != nil {
		return nil, err
	}
	var weighingID int64
	var qrExpiresAt time.Time
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.lockScale(ctx, tx, account.SiteCode, account.ScaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, account.SiteCode, account.ScaleCode, at); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, account.SiteCode, account.ScaleCode)
		if err != nil {
			return err
		}
		if hold != nil {
			if hold.UserID != account.UserID {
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
					"updated_at": at, "message": "",
				}).Error; err != nil {
				return err
			}
			if err := tx.Table("grain_outbound_scale_hold").Where("id = ?", hold.ID).
				Updates(map[string]any{
					"weight_milli_tonne": weight, "locked_at": at, "updated_at": at,
				}).Error; err != nil {
				return err
			}
			if err := r.supersedeHandoffs(ctx, tx, weighingID, "second", at); err != nil {
				return err
			}
			return r.insertHandoffAt(ctx, tx, weighingID, "second", tokenHash, at, qrExpiresAt)
		}

		existing, err := r.activeTx(ctx, tx, account.UserID)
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
		// 首磅二维码只会在进场确认后生成，首磅已由厂端确认即视为在场。
		// 回磅阶段不再要求重新扫描固定称重二维码；若存在旧的已确认入场状态，
		// 这里顺手清掉，避免它被带到下一趟首磅。
		if err := r.consumeAdmission(ctx, tx, account); err != nil && !errors.Is(err, ErrAdmission) {
			return err
		}
		if err := tx.Table("grain_outbound_weighing").Where("id = ?", weighingID).
			Updates(map[string]any{
				"status":                    statusSecondQRReady,
				"second_weight_milli_tonne": weight,
				"second_at":                 at,
				"updated_at":                at,
				"message":                   "",
			}).Error; err != nil {
			return err
		}
		expires := at.Add(ttl)
		if err := r.insertHold(ctx, tx, holdRow{
			SiteCode: account.SiteCode, ScaleCode: account.ScaleCode,
			UserID: account.UserID, WeighingID: weighingID, Action: "second",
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

// Cancel releases an unscanned hold immediately. After the factory has claimed
// the handoff, cancellation belongs to the factory workstation.
func (r *Repository) Cancel(ctx context.Context, account Account) error {
	now := time.Now()
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := r.lockScale(ctx, tx, account.SiteCode, account.ScaleCode); err != nil {
			return err
		}
		if err := r.releaseExpiredHolds(ctx, tx, account.SiteCode, account.ScaleCode, now); err != nil {
			return err
		}
		hold, err := r.activeHoldTx(ctx, tx, account.SiteCode, account.ScaleCode)
		if err != nil {
			return err
		}
		if hold != nil {
			if hold.UserID != account.UserID || hold.Status != holdHeld {
				return ErrConflict
			}
			if err := r.releaseHoldForWeighing(ctx, tx, hold, "用户取消占用", now); err != nil {
				return err
			}
			return r.supersedeHandoffs(ctx, tx, hold.WeighingID, hold.Action, now)
		}

		// Legacy fallback: rows created before scale holds existed.
		existing, err := r.activeTx(ctx, tx, account.UserID)
		if err != nil || existing == nil {
			return err
		}
		switch existing.Status {
		case statusFirstQRReady:
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", existing.ID).
				Updates(map[string]any{"status": statusCancelled, "expires_at": nil, "updated_at": now}).Error; err != nil {
				return err
			}
			return r.supersedeHandoffs(ctx, tx, existing.ID, "first", now)
		case statusSecondQRReady:
			if err := tx.Table("grain_outbound_weighing").Where("id = ?", existing.ID).
				Updates(map[string]any{
					"status":                    statusFirstRecorded,
					"second_weight_milli_tonne": 0,
					"second_at":                 nil,
					"net_milli_tonne":           0,
					"updated_at":                now,
				}).Error; err != nil {
				return err
			}
			return r.supersedeHandoffs(ctx, tx, existing.ID, "second", now)
		default:
			return ErrConflict
		}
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

type admissionRow struct {
	ID         int64
	UserID     int64
	Token      string
	Plate      string
	PartyCode  string
	SiteCode   string
	ScaleCode  string
	AdmittedAt *time.Time
}

func (admissionRow) TableName() string { return "grain_outbound_admission" }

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

func (r *Repository) consumeAdmission(ctx context.Context, tx *gorm.DB, account Account) error {
	var row admissionRow
	err := tx.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("user_id = ?", account.UserID).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrAdmission
	}
	if err != nil {
		return err
	}
	if row.AdmittedAt == nil || row.PartyCode != account.PartyCode ||
		row.SiteCode != account.SiteCode || row.ScaleCode != account.ScaleCode {
		return ErrAdmission
	}
	return tx.WithContext(ctx).Table("grain_outbound_admission").Where("id = ?", row.ID).
		Updates(map[string]any{"admitted_at": nil, "updated_at": time.Now()}).Error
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

func (r *Repository) expireUnscannedFirst(ctx context.Context, db *gorm.DB, userID int64, now time.Time) error {
	var ids []int64
	if err := db.WithContext(ctx).Table("grain_outbound_weighing").
		Where("user_id = ? AND status = ? AND expires_at IS NOT NULL AND expires_at < ?", userID, statusFirstQRReady, now).
		Pluck("id", &ids).Error; err != nil {
		return err
	}
	if len(ids) == 0 {
		return nil
	}
	if err := db.WithContext(ctx).Table("grain_outbound_weighing").Where("id IN ?", ids).
		Updates(map[string]any{"status": statusExpired, "updated_at": now}).Error; err != nil {
		return err
	}
	return db.WithContext(ctx).Table("grain_outbound_handoff").
		Where("weighing_id IN ? AND status IN ?", ids, []string{handoffIssued, handoffFailed}).
		Updates(map[string]any{"status": handoffExpired, "updated_at": now}).Error
}

// expireTimedOutFirst releases a confirmed first weigh whose return window
// elapsed. The app then shows the configured expiry message and falls back to
// the first-weigh flow; the stale factory task is handled by the operator.
func (r *Repository) expireTimedOutFirst(ctx context.Context, db *gorm.DB, userID int64, now time.Time) error {
	return db.WithContext(ctx).Table("grain_outbound_weighing").
		Where("user_id = ? AND status = ? AND expires_at IS NOT NULL AND expires_at < ?", userID, statusFirstRecorded, now).
		Updates(map[string]any{
			"status":     statusExpired,
			"expires_at": nil,
			"message":    ErrExpired.Error(),
			"updated_at": now,
		}).Error
}

func (r *Repository) activeTx(ctx context.Context, tx *gorm.DB, userID int64) (*Weighing, error) {
	var row Weighing
	err := tx.WithContext(ctx).Table("grain_outbound_weighing").
		Select(`id, status, source, plate, party_code, site_code, scale_code,
			first_weight_milli_tonne, first_at,
			COALESCE(second_weight_milli_tonne, 0) AS second_weight_milli_tonne,
			second_at, net_milli_tonne, COALESCE(ticket_no, '') AS ticket_no,
			factory_task_no, capture_status, message, expires_at`).
		Where("user_id = ? AND status IN ?", userID, activeStatuses).
		Order("id DESC").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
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
