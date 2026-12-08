package finance

import (
	"encoding/json"
	"testing"
)

func TestMoneyPrecisionAndJSON(t *testing.T) {
	m, err := ParseMoney("1234.5")
	if err != nil {
		t.Fatalf("ParseMoney failed: %v", err)
	}
	if m != 123450 || m.String() != "1234.50" {
		t.Fatalf("unexpected money value: %d %s", m, m.String())
	}

	neg, err := ParseMoney("-0.05")
	if err != nil || neg != -5 || neg.String() != "-0.05" {
		t.Fatalf("unexpected negative money: %d %s err=%v", neg, neg.String(), err)
	}

	if _, err := ParseMoney("12.345"); err == nil {
		t.Fatal("expected error for >2 decimal places")
	}

	var decoded Money
	if err := json.Unmarshal([]byte(`"40000.00"`), &decoded); err != nil || decoded != 4000000 {
		t.Fatalf("unmarshal string failed: %d %v", decoded, err)
	}
	if err := json.Unmarshal([]byte(`99.9`), &decoded); err != nil || decoded != 9990 {
		t.Fatalf("unmarshal number failed: %d %v", decoded, err)
	}
	encoded, _ := json.Marshal(decoded)
	if string(encoded) != `"99.90"` {
		t.Fatalf("unexpected marshaled JSON: %s", encoded)
	}
}
