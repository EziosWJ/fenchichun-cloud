package auth

import (
	"slices"

	"gorm.io/gorm"
)

// AppIdentity is resolved from current state, never from JWT role claims.
// A disabled customer role and an orphaned binding must still block staff access.
type AppIdentity struct {
	Kind  string
	Party string
	Name  string
}

func ResolveAppIdentity(db *gorm.DB, userID int64) (AppIdentity, error) {
	var identity AppIdentity
	err := db.Raw(`SELECT CASE
 WHEN roles.active AND p.code IS NOT NULL THEN 'customer'
 WHEN roles.assigned OR c.user_id IS NOT NULL THEN 'restricted'
 ELSE 'employee' END AS kind, coalesce(p.code,'') AS party, coalesce(p.name,'') AS name
 FROM (SELECT count(*)>0 AS assigned, bool_or(r.status=1 AND r.deleted=0) AS active
 FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id
 WHERE ur.user_id=? AND r.role_code='DG_CUSTOMER') roles
 LEFT JOIN dg_customer c ON c.user_id=?
 LEFT JOIN wb_cloud_party p ON p.code=c.party AND p.enabled AND p.is_customer`, userID, userID).Scan(&identity).Error
	if identity.Kind != "customer" {
		identity.Party = ""
		identity.Name = ""
	}
	return identity, err
}

// ModuleIDs are UI capabilities only. Each business endpoint still authorizes
// the operation by permission code.
func (u *CurrentUser) applyCapabilities(identity AppIdentity, permissions []string) {
	u.AppIdentity = identity.Kind
	u.CustomerParty = identity.Party
	u.CustomerName = identity.Name
	u.ModuleIDs = []string{}
	if identity.Kind != "employee" {
		u.Dept = nil
		u.LastLoginIP = nil
		u.Roles = slices.DeleteFunc(u.Roles, func(r CurrentUserRole) bool { return r.RoleCode != "DG_CUSTOMER" })
		return
	}
	has := func(codes ...string) bool {
		for _, p := range codes {
			if slices.Contains(permissions, p) {
				return true
			}
		}
		return false
	}
	add := func(id string, ok bool) {
		if ok {
			u.ModuleIDs = append(u.ModuleIDs, id)
		}
	}
	add("finance-approvals", has("finance:approvals"))
	add("finance-requests", has("finance:requests"))
	add("finance-cashier", has("finance:cashier", "finance:bookkeeping"))
	add("customer-settlement", has("customer-settlement:view"))
	add("finance-invoice-scan", has("finance:invoices"))
	add("finance-dashboard", has("finance:dashboard", "finance:reports", "finance:approvals"))
	trips := has("grain-intake:trips")
	add("grain-intake-store", trips && has("grain-intake:trip-edit", "grain-intake:unload", "grain-intake:issue-permit", "grain-intake:ticket"))
	add("grain-intake-lab", trips && has("laboratory:inspections") && has("laboratory:inspect"))
	add("grain-intake-guard", has("grain-intake:permits") && has("grain-intake:release"))
	add("weighbridge-records", has("weighbridge:tickets"))
	settlementAccess := has(
		"grain-settlement",
		"grain-settlement:summary",
		"grain-settlement:tickets",
		"grain-settlement:payments",
		"grain-settlement:receipts",
		"grain-settlement:prices",
		"grain-settlement:accounts",
		"grain-settlement:opening",
	)
	add("grain-settlement", settlementAccess)
	add("grain-settlement-form", settlementAccess)
	add("grain-settlement-records", settlementAccess)
	add("grain-settlement-confirm", has("grain-settlement:confirm"))
	add("grain-settlement-pricing", has("grain-settlement:price"))
	add("material-stats-other", has("material-stats:other"))
	add("material-stats-wood-chips", has("material-stats:wood-chips"))
	add("material-stats-koji", has("material-stats:koji"))
	add("finance-distiller-grains", has("distiller-grains"))
}
