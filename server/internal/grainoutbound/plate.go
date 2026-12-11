package grainoutbound

import (
	"errors"
	"regexp"
	"strings"
	"unicode"
)

var (
	ErrPlateRequired = errors.New("请先选择或输入车牌号")
	ErrInvalidPlate  = errors.New("车牌号格式不正确")
)

const provinceAbbrs = "京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼"

var platePattern = regexp.MustCompile(`^[` + provinceAbbrs + `][A-Z](?:[A-HJ-NP-Z0-9]{4}[A-HJ-NP-Z0-9挂学警港澳]|[DF][A-HJ-NP-Z0-9]{5}|[A-HJ-NP-Z0-9]{5}[DF])$`)

// NormalizePlate strips whitespace and common separators (·, •, -) and converts
// ASCII letters to uppercase so plate comparisons and storage stay canonical.
func NormalizePlate(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(raw))
	for _, r := range raw {
		if unicode.IsSpace(r) || r == '·' || r == '•' || r == '-' {
			continue
		}
		if r >= 'a' && r <= 'z' {
			r -= 'a' - 'A'
		}
		b.WriteRune(r)
	}
	return b.String()
}

// ValidatePlate verifies a normalized (or raw) Chinese mainland plate number,
// supporting both 7-char standard plates and 8-char new-energy plates.
func ValidatePlate(raw string) error {
	plate := NormalizePlate(raw)
	if plate == "" {
		return ErrPlateRequired
	}
	if !platePattern.MatchString(plate) {
		return ErrInvalidPlate
	}
	return nil
}
