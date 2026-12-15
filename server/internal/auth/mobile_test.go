package auth

import (
	"slices"
	"testing"
)

func TestApplyCapabilitiesGrainSettlementModules(t *testing.T) {
	t.Run("FINANCE + BOSS + DG_OWNER receives all four settlement modules", func(t *testing.T) {
		u := &CurrentUser{
			Roles: []CurrentUserRole{
				{RoleCode: "FINANCE"},
				{RoleCode: "BOSS"},
				{RoleCode: "DG_OWNER"},
			},
		}
		u.applyCapabilities(AppIdentity{Kind: "employee"}, nil)
		for _, id := range []string{
			"grain-settlement",
			"grain-settlement-form",
			"grain-settlement-records",
			"grain-settlement-pricing",
		} {
			if !slices.Contains(u.ModuleIDs, id) {
				t.Fatalf("expected module %q in %v", id, u.ModuleIDs)
			}
		}
	})

	t.Run("FINANCE without DG_OWNER omits grain-settlement-pricing", func(t *testing.T) {
		u := &CurrentUser{
			Roles: []CurrentUserRole{{RoleCode: "FINANCE"}},
		}
		u.applyCapabilities(AppIdentity{Kind: "employee"}, nil)
		for _, id := range []string{
			"grain-settlement",
			"grain-settlement-form",
			"grain-settlement-records",
		} {
			if !slices.Contains(u.ModuleIDs, id) {
				t.Fatalf("expected module %q in %v", id, u.ModuleIDs)
			}
		}
		if slices.Contains(u.ModuleIDs, "grain-settlement-pricing") {
			t.Fatalf("unexpected grain-settlement-pricing in %v", u.ModuleIDs)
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
