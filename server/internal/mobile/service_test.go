package mobile

import (
	"slices"
	"testing"
)

func TestPreferenceBoundsAndRevocation(t *testing.T) {
	allowed := []string{"a", "b", "c", "d", "e", "f", "g", "h", "i"}
	for _, n := range []int{0, 4, 8} {
		if err := (Preferences{ModuleIDs: allowed[:n]}).validate(allowed); err != nil {
			t.Fatal(n, err)
		}
	}
	for _, ids := range [][]string{nil, allowed, {"a", "a"}, {"z"}} {
		if (Preferences{ModuleIDs: ids}).validate(allowed) == nil {
			t.Fatalf("accepted %v", ids)
		}
	}
	primary := "a"
	p := Preferences{ModuleIDs: []string{"b", "a", "d"}, PrimaryAction: &primary}
	p.filter(allowed[1:])
	if p.PrimaryAction != nil || !slices.Equal(p.ModuleIDs, []string{"b", "d"}) {
		t.Fatalf("revocation %+v", p)
	}
	p.filter(nil)
	if p.ModuleIDs == nil || len(p.ModuleIDs) != 0 {
		t.Fatal("empty preference reverted to defaults")
	}
}
