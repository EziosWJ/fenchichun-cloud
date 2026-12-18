package auth

import (
	"slices"
	"testing"
)

func TestApplyCapabilitiesUsesPermissionsOnly(t *testing.T) {
	t.Run("grain settlement modules follow grain-settlement, confirm and price permissions", func(t *testing.T) {
		u := &CurrentUser{
			Roles: []CurrentUserRole{{RoleCode: "GM"}},
		}
		u.applyCapabilities(AppIdentity{Kind: "employee"}, []string{"grain-settlement", "grain-settlement:confirm", "grain-settlement:price"})
		for _, id := range []string{
			"grain-settlement",
			"grain-settlement-form",
			"grain-settlement-records",
			"grain-settlement-confirm",
			"grain-settlement-pricing",
		} {
			if !slices.Contains(u.ModuleIDs, id) {
				t.Fatalf("expected module %q in %v", id, u.ModuleIDs)
			}
		}
		if slices.Contains(u.ModuleIDs, "weighbridge-records") {
			t.Fatalf("weighbridge-records must require weighbridge:tickets, got %v", u.ModuleIDs)
		}
	})

	t.Run("settlement view without confirm or pricing permission omits grain-settlement-confirm and pricing", func(t *testing.T) {
		u := &CurrentUser{
			Roles: []CurrentUserRole{{RoleCode: "FINANCE"}},
		}
		u.applyCapabilities(AppIdentity{Kind: "employee"}, []string{"grain-settlement", "grain-settlement:audit"})
		for _, id := range []string{
			"grain-settlement",
			"grain-settlement-form",
			"grain-settlement-records",
		} {
			if !slices.Contains(u.ModuleIDs, id) {
				t.Fatalf("expected module %q in %v", id, u.ModuleIDs)
			}
		}
		for _, denied := range []string{"grain-settlement-confirm", "grain-settlement-pricing"} {
			if slices.Contains(u.ModuleIDs, denied) {
				t.Fatalf("unexpected %s in %v", denied, u.ModuleIDs)
			}
		}
	})

	t.Run("grain settlement child menu permission unlocks app view modules without parent code", func(t *testing.T) {
		u := &CurrentUser{
			Roles: []CurrentUserRole{{RoleCode: "CUSTOM_VIEWER"}},
		}
		u.applyCapabilities(AppIdentity{Kind: "employee"}, []string{"grain-settlement:tickets"})
		for _, id := range []string{
			"grain-settlement",
			"grain-settlement-form",
			"grain-settlement-records",
		} {
			if !slices.Contains(u.ModuleIDs, id) {
				t.Fatalf("expected module %q from child menu permission in %v", id, u.ModuleIDs)
			}
		}
		for _, denied := range []string{"grain-settlement-confirm", "grain-settlement-pricing"} {
			if slices.Contains(u.ModuleIDs, denied) {
				t.Fatalf("unexpected %s in %v", denied, u.ModuleIDs)
			}
		}
	})

	t.Run("all 18 employee modules map directly from permission codes", func(t *testing.T) {
		u := &CurrentUser{}
		u.applyCapabilities(AppIdentity{Kind: "employee"}, []string{
			"finance:approvals",
			"finance:requests",
			"finance:cashier",
			"finance:invoices",
			"finance:dashboard",
			"grain-intake:trips",
			"grain-intake:trip-edit",
			"laboratory:inspections",
			"laboratory:inspect",
			"grain-intake:permits",
			"grain-intake:release",
			"weighbridge:tickets",
			"grain-settlement",
			"grain-settlement:confirm",
			"grain-settlement:price",
			"material-stats:other",
			"material-stats:wood-chips",
			"material-stats:koji",
			"distiller-grains",
		})
		if len(u.ModuleIDs) != 18 {
			t.Fatalf("expected 18 modules, got %d: %v", len(u.ModuleIDs), u.ModuleIDs)
		}
	})

	t.Run("customer identity has empty moduleIds and retains only DG_CUSTOMER role", func(t *testing.T) {
		u := &CurrentUser{
			Roles: []CurrentUserRole{
				{RoleCode: "FINANCE"},
				{RoleCode: "DG_CUSTOMER"},
			},
		}
		u.applyCapabilities(AppIdentity{Kind: "customer", Party: "C-P-0031", Name: "张帅"}, []string{"finance:approvals"})
		if len(u.ModuleIDs) != 0 {
			t.Fatalf("expected empty moduleIds for customer, got %v", u.ModuleIDs)
		}
		if len(u.Roles) != 1 || u.Roles[0].RoleCode != "DG_CUSTOMER" {
			t.Fatalf("expected only DG_CUSTOMER role, got %v", u.Roles)
		}
	})
}
