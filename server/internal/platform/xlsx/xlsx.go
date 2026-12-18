package xlsx

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

var (
	numericMinus = regexp.MustCompile(`^-\d+(\.\d+)?$`)
	validNumeric = regexp.MustCompile(`^-?\d+(\.\d+)?$`)
)

// CellKind identifies how a worksheet cell should be serialized in OOXML.
type CellKind uint8

const (
	CellString CellKind = iota
	CellNumber
)

// StyleIndex maps to predefined cellXfs entries in xl/styles.xml.
type StyleIndex int

const (
	StyleGeneral StyleIndex = 0
	StyleMoney   StyleIndex = 1
	StyleTons    StyleIndex = 2
)

// Cell describes one typed cell in an exported worksheet.
type Cell struct {
	Kind  CellKind
	Value string
	Style StyleIndex
}

func StringCell(v string) Cell {
	return Cell{Kind: CellString, Value: v, Style: StyleGeneral}
}

func IntCell(n int64) Cell {
	return Cell{Kind: CellNumber, Value: strconv.FormatInt(n, 10), Style: StyleGeneral}
}

func MoneyCell(cents int64) Cell {
	return Cell{Kind: CellNumber, Value: formatFixedDecimal(cents, 100, 2), Style: StyleMoney}
}

func TonsCell(kg int64) Cell {
	return Cell{Kind: CellNumber, Value: formatFixedDecimal(kg, 1000, 3), Style: StyleTons}
}

func formatFixedDecimal(val, scale int64, decimals int) string {
	neg := val < 0
	if neg {
		val = -val
	}
	intPart := val / scale
	fracPart := val % scale
	var out string
	if decimals == 3 {
		out = fmt.Sprintf("%d.%03d", intPart, fracPart)
	} else {
		out = fmt.Sprintf("%d.%02d", intPart, fracPart)
	}
	if neg && val != 0 {
		return "-" + out
	}
	return out
}

// BuildSimpleXLSX writes a standards-compliant single-sheet OOXML .xlsx file
// with all string cells using only the Go standard library.
func BuildSimpleXLSX(sheetName string, headers []string, rows [][]string) ([]byte, error) {
	typed := make([][]Cell, 0, len(rows))
	for _, r := range rows {
		rowCells := make([]Cell, 0, len(r))
		for _, v := range r {
			rowCells = append(rowCells, StringCell(v))
		}
		typed = append(typed, rowCells)
	}
	return BuildTypedXLSX(sheetName, headers, typed)
}

// BuildTypedXLSX writes a single-sheet OOXML .xlsx file supporting both text
// (with formula-injection sanitization) and native numeric cells with styles.
func BuildTypedXLSX(sheetName string, headers []string, rows [][]Cell) ([]byte, error) {
	if strings.TrimSpace(sheetName) == "" {
		sheetName = "Sheet1"
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	files := []struct {
		name string
		body string
	}{
		{
			name: "[Content_Types].xml",
			body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
				`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
				`<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>` +
				`<Default Extension="xml" ContentType="application/xml"/>` +
				`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
				`<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
				`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
				`</Types>`,
		},
		{
			name: "_rels/.rels",
			body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
				`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
				`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
				`</Relationships>`,
		},
		{
			name: "xl/_rels/workbook.xml.rels",
			body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
				`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
				`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
				`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
				`</Relationships>`,
		},
		{
			name: "xl/styles.xml",
			body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
				`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
				`<numFmts count="2"><numFmt numFmtId="164" formatCode="0.00"/><numFmt numFmtId="165" formatCode="0.000"/></numFmts>` +
				`<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
				`<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
				`<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
				`<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
				`<cellXfs count="3">` +
				`<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
				`<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
				`<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
				`</cellXfs>` +
				`</styleSheet>`,
		},
		{
			name: "xl/workbook.xml",
			body: fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`+
				`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`+
				`<sheets><sheet name="%s" sheetId="1" r:id="rId1"/></sheets></workbook>`, escapeXML(sheetName)),
		},
		{
			name: "xl/worksheets/sheet1.xml",
			body: buildTypedSheetXML(headers, rows),
		},
	}

	for _, f := range files {
		w, err := zw.Create(f.name)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write([]byte(f.body)); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func buildTypedSheetXML(headers []string, rows [][]Cell) string {
	var sb strings.Builder
	sb.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`)
	sb.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)

	writeCell := func(rowIdx, colIdx int, cell Cell) {
		ref := colName(colIdx) + fmt.Sprintf("%d", rowIdx)
		if cell.Kind == CellNumber && validNumeric.MatchString(cell.Value) {
			if cell.Style > 0 {
				fmt.Fprintf(&sb, `<c r="%s" t="n" s="%d"><v>%s</v></c>`, ref, int(cell.Style), cell.Value)
			} else {
				fmt.Fprintf(&sb, `<c r="%s" t="n"><v>%s</v></c>`, ref, cell.Value)
			}
			return
		}
		fmt.Fprintf(&sb, `<c r="%s" t="inlineStr"><is><t>%s</t></is></c>`, ref, escapeXML(sanitizeCell(cell.Value)))
	}

	rowIdx := 1
	if len(headers) > 0 {
		fmt.Fprintf(&sb, `<row r="%d">`, rowIdx)
		for colIdx, h := range headers {
			writeCell(rowIdx, colIdx, StringCell(h))
		}
		sb.WriteString(`</row>`)
		rowIdx++
	}
	for _, r := range rows {
		fmt.Fprintf(&sb, `<row r="%d">`, rowIdx)
		for colIdx, c := range r {
			writeCell(rowIdx, colIdx, c)
		}
		sb.WriteString(`</row>`)
		rowIdx++
	}
	sb.WriteString(`</sheetData></worksheet>`)
	return sb.String()
}

func sanitizeCell(s string) string {
	if s == "" {
		return s
	}
	switch s[0] {
	case '=', '+', '@', '\t', '\r':
		return "'" + s
	case '-':
		if !numericMinus.MatchString(s) {
			return "'" + s
		}
	}
	return s
}

func colName(idx int) string {
	res := ""
	for idx >= 0 {
		res = string(rune('A'+(idx%26))) + res
		idx = idx/26 - 1
	}
	return res
}

func escapeXML(s string) string {
	var b bytes.Buffer
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}
