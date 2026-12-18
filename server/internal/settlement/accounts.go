package settlement

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"strings"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

type CreateCustomerAccountInput struct {
	Username string `json:"username"`
	Nickname string `json:"nickname"`
	Phone    string `json:"phone,omitempty"`
	Password string `json:"password"`
	Party    string `json:"party"`
	Account  string `json:"account"`
}

type CreateCustomerAccountResult struct {
	UserID   int64  `json:"userId"`
	Username string `json:"username"`
	Nickname string `json:"nickname"`
	Phone    string `json:"phone"`
	Party    string `json:"party"`
	Account  string `json:"account"`
}

type accountEventDetails struct {
	UserID   int64  `json:"userId"`
	Username string `json:"username"`
	Party    string `json:"party"`
	Account  string `json:"account"`
}

func accountFingerprint(hmacKey []byte, in CreateCustomerAccountInput) ([]byte, error) {
	body, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	mac := hmac.New(sha256.New, hmacKey)
	mac.Write([]byte("create_customer_account:v1:"))
	mac.Write(body)
	return mac.Sum(nil), nil
}

func createCustomerAccount(db *gorm.DB, fingerprintKey []byte, actorID int64, key string, in CreateCustomerAccountInput) (CreateCustomerAccountResult, error) {
	username := strings.TrimSpace(in.Username)
	nickname := strings.TrimSpace(in.Nickname)
	phone := strings.TrimSpace(in.Phone)
	party := strings.TrimSpace(in.Party)
	account := strings.TrimSpace(in.Account)
	rawPassword := in.Password

	if len([]rune(username)) < 2 || len([]rune(username)) > 50 || strings.ContainsAny(username, " \t\r\n") {
		return CreateCustomerAccountResult{}, problem("登录账号须为 2-50 个非空白字符")
	}
	if len([]rune(nickname)) < 1 || len([]rune(nickname)) > 50 {
		return CreateCustomerAccountResult{}, problem("姓名须为 1-50 个字符")
	}
	if len([]rune(phone)) > 20 {
		return CreateCustomerAccountResult{}, problem("手机号长度不能超过 20 个字符")
	}
	runeLen := len([]rune(rawPassword))
	if runeLen < 6 || runeLen > 50 || len(rawPassword) > 72 {
		return CreateCustomerAccountResult{}, problem("初始密码须为 6-50 个字符，且 UTF-8 编码不超过 72 字节")
	}
	if party == "" || len([]rune(account)) < 1 || len([]rune(account)) > 80 {
		return CreateCustomerAccountResult{}, problem("请选择正式客户并填写收款账户标识")
	}

	// Domain-separated HMAC keeps fingerprints off-limits for offline password guessing
	// while dg_event.details strictly stores only non-sensitive identity metadata.
	digest, err := accountFingerprint(fingerprintKey, in)
	if err != nil {
		return CreateCustomerAccountResult{}, err
	}

	var out CreateCustomerAccountResult
	err = db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(748150021)").Error; err != nil {
			return err
		}
		a, err := access(tx, actorID)
		if err != nil {
			return err
		}
		if !a.Admin {
			return forbidden
		}

		var event struct {
			Action      string
			Fingerprint []byte
			Details     string
		}
		if err := tx.Raw("SELECT action, fingerprint, details::text AS details FROM dg_event WHERE actor=? AND request_id=?", actorID, key).Scan(&event).Error; err != nil {
			return err
		}
		if len(event.Fingerprint) > 0 {
			if event.Action != "create_customer_account" || !hmac.Equal(event.Fingerprint, digest) {
				return stale
			}
			var snap accountEventDetails
			if err := json.Unmarshal([]byte(event.Details), &snap); err != nil || snap.UserID <= 0 {
				return stale
			}
			var userRow struct {
				ID       int64
				Username string
				Nickname string
				Phone    string
			}
			if err := tx.Raw(`SELECT id, username, nickname, coalesce(phone,'') AS phone
				FROM sys_user WHERE id=? AND deleted=0`, snap.UserID).Scan(&userRow).Error; err != nil {
				return err
			}
			if userRow.ID == 0 {
				return stale
			}
			out = CreateCustomerAccountResult{
				UserID:   userRow.ID,
				Username: userRow.Username,
				Nickname: userRow.Nickname,
				Phone:    userRow.Phone,
				Party:    snap.Party,
				Account:  snap.Account,
			}
			return nil
		}

		var partyOK bool
		if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM wb_cloud_party WHERE code=? AND enabled AND is_customer)", party).Scan(&partyOK).Error; err != nil {
			return err
		}
		if !partyOK {
			return problem("请选择正式客户")
		}

		var roleID int64
		if err := tx.Raw("SELECT id FROM sys_role WHERE role_code='DG_CUSTOMER' AND status=1 AND deleted=0 LIMIT 1").Scan(&roleID).Error; err != nil {
			return err
		}
		if roleID == 0 {
			return problem("酒糟客户角色未启用")
		}

		var usernameTaken bool
		if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM sys_user WHERE username=?)", username).Scan(&usernameTaken).Error; err != nil {
			return err
		}
		if usernameTaken {
			return conflict("登录账号已存在")
		}

		var partyBound bool
		if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM dg_customer WHERE party=?)", party).Scan(&partyBound).Error; err != nil {
			return err
		}
		if partyBound {
			return conflict("该正式客户已绑定其他账号")
		}

		hashed, err := bcrypt.GenerateFromPassword([]byte(rawPassword), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		var phonePtr *string
		if phone != "" {
			phonePtr = &phone
		}
		var userID int64
		if err := tx.Raw(`INSERT INTO sys_user (username, nickname, password, phone, gender, status, is_builtin, create_by, update_by)
			VALUES (?, ?, ?, ?, 'UNSPECIFIED', 1, 0, ?, ?) RETURNING id`,
			username, nickname, string(hashed), phonePtr, actorID, actorID).Scan(&userID).Error; err != nil {
			return err
		}
		if err := tx.Exec(`INSERT INTO sys_user_role (user_id, role_id, create_by) VALUES (?, ?, ?)`,
			userID, roleID, actorID).Error; err != nil {
			return err
		}
		if err := tx.Exec(`INSERT INTO dg_customer (user_id, party, account) VALUES (?, ?, ?)`,
			userID, party, account).Error; err != nil {
			return err
		}
		auditDetailsBytes, err := json.Marshal(accountEventDetails{
			UserID:   userID,
			Username: username,
			Party:    party,
			Account:  account,
		})
		if err != nil {
			return err
		}
		if err := tx.Exec(`INSERT INTO dg_event (actor, request_id, fingerprint, action, details) VALUES (?, ?, ?, 'create_customer_account', ?::jsonb)`,
			actorID, key, digest, string(auditDetailsBytes)).Error; err != nil {
			return err
		}
		out = CreateCustomerAccountResult{
			UserID:   userID,
			Username: username,
			Nickname: nickname,
			Phone:    phone,
			Party:    party,
			Account:  account,
		}
		return nil
	})
	return out, err
}
