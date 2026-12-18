package finance

import "fenchichun.local/server/internal/platform/xlsx"

// BuildSimpleXLSX writes a standards-compliant single-sheet OOXML .xlsx file.
func BuildSimpleXLSX(sheetName string, headers []string, rows [][]string) ([]byte, error) {
	return xlsx.BuildSimpleXLSX(sheetName, headers, rows)
}
