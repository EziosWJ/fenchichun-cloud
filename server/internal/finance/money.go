package finance

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// Money stores monetary amounts as exact integer cents (1/100 yuan)
// while serializing to/from NUMERIC(14,2) in SQL and "0.00" strings in JSON.
type Money int64

var ErrInvalidMoney = errors.New("金额格式不合法，最多保留两位小数")

func ParseMoney(raw string) (Money, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, ErrInvalidMoney
	}
	neg := false
	switch s[0] {
	case '-':
		neg = true
		s = s[1:]
	case '+':
		s = s[1:]
	}
	if s == "" {
		return 0, ErrInvalidMoney
	}
	parts := strings.Split(s, ".")
	if len(parts) > 2 {
		return 0, ErrInvalidMoney
	}
	intPart := parts[0]
	if intPart == "" {
		intPart = "0"
	}
	for i := 0; i < len(intPart); i++ {
		if intPart[i] < '0' || intPart[i] > '9' {
			return 0, ErrInvalidMoney
		}
	}
	fracVal := int64(0)
	if len(parts) == 2 {
		frac := parts[1]
		if len(frac) > 2 {
			return 0, ErrInvalidMoney
		}
		for i := 0; i < len(frac); i++ {
			if frac[i] < '0' || frac[i] > '9' {
				return 0, ErrInvalidMoney
			}
		}
		if len(frac) == 1 {
			frac += "0"
		}
		if frac != "" {
			v, err := strconv.ParseInt(frac, 10, 64)
			if err != nil {
				return 0, ErrInvalidMoney
			}
			fracVal = v
		}
	}
	whole, err := strconv.ParseInt(intPart, 10, 64)
	if err != nil {
		return 0, ErrInvalidMoney
	}
	if whole > math.MaxInt64/100-1 {
		return 0, ErrInvalidMoney
	}
	cents := whole*100 + fracVal
	if neg {
		cents = -cents
	}
	return Money(cents), nil
}

func (m Money) String() string {
	neg := m < 0
	abs := int64(m)
	if neg {
		abs = -abs
	}
	whole := abs / 100
	frac := abs % 100
	if neg {
		return fmt.Sprintf("-%d.%02d", whole, frac)
	}
	return fmt.Sprintf("%d.%02d", whole, frac)
}

func (m Money) MarshalJSON() ([]byte, error) {
	return json.Marshal(m.String())
}

func (m *Money) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" {
		*m = 0
		return nil
	}
	if trimmed[0] == '"' {
		var s string
		if err := json.Unmarshal(data, &s); err != nil {
			return err
		}
		v, err := ParseMoney(s)
		if err != nil {
			return err
		}
		*m = v
		return nil
	}
	v, err := ParseMoney(trimmed)
	if err != nil {
		return err
	}
	*m = v
	return nil
}

func (m Money) Value() (driver.Value, error) {
	return m.String(), nil
}

func (m *Money) Scan(src any) error {
	if src == nil {
		*m = 0
		return nil
	}
	switch v := src.(type) {
	case string:
		parsed, err := ParseMoney(v)
		if err != nil {
			return err
		}
		*m = parsed
		return nil
	case []byte:
		parsed, err := ParseMoney(string(v))
		if err != nil {
			return err
		}
		*m = parsed
		return nil
	case int64:
		*m = Money(v * 100)
		return nil
	case float64:
		*m = Money(math.Round(v * 100))
		return nil
	default:
		parsed, err := ParseMoney(fmt.Sprint(v))
		if err != nil {
			return err
		}
		*m = parsed
		return nil
	}
}
