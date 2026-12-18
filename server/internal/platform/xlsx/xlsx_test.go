package xlsx

import (
	"archive/zip"
	"bytes"
	"io"
	"strings"
	"testing"
)

func readZipEntries(t *testing.T, data []byte) map[string]string {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatalf("invalid zip output: %v", err)
	}
	entries := make(map[string]string, len(zr.File))
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatalf("open %s: %v", f.Name, err)
		}
		b, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil {
			t.Fatalf("read %s: %v", f.Name, err)
		}
		entries[f.Name] = string(b)
	}
	return entries
}

func TestBuildSimpleXLSXAndFormulaSanitization(t *testing.T) {
	data, err := BuildSimpleXLSX("汇总", []string{"名称", "金额"}, [][]string{
		{"=SUM(A1:A2)", "-12.50"},
		{"-CMD()", "+1+1"},
	})
	if err != nil {
		t.Fatalf("BuildSimpleXLSX failed: %v", err)
	}
	entries := readZipEntries(t, data)
	body, ok := entries["xl/worksheets/sheet1.xml"]
	if !ok {
		t.Fatal("missing sheet1.xml in xlsx")
	}
	for _, want := range []string{"&#39;=SUM(A1:A2)", ">-12.50<", "&#39;-CMD()", "&#39;+1+1"} {
		if !strings.Contains(body, want) {
			t.Fatalf("sheet missing %q in %s", want, body)
		}
	}
}

func TestBuildTypedXLSXSupportsNumericCellsAndStyles(t *testing.T) {
	data, err := BuildTypedXLSX("对账", []string{"客户", "车次", "净重", "金额"}, [][]Cell{
		{StringCell("=EVIL()"), IntCell(3), TonsCell(12345), MoneyCell(98765)},
		{StringCell("C-P-0001"), IntCell(0), TonsCell(-500), MoneyCell(-105)},
		{StringCell("文本数值校验"), Cell{Kind: CellNumber, Value: "=1+1"}, TonsCell(0), MoneyCell(0)},
	})
	if err != nil {
		t.Fatalf("BuildTypedXLSX failed: %v", err)
	}
	entries := readZipEntries(t, data)
	if !strings.Contains(entries["xl/styles.xml"], `formatCode="0.00"`) ||
		!strings.Contains(entries["xl/styles.xml"], `formatCode="0.000"`) {
		t.Fatalf("missing number formats in styles.xml: %s", entries["xl/styles.xml"])
	}
	if !strings.Contains(entries["[Content_Types].xml"], "/xl/styles.xml") {
		t.Fatalf("missing styles override in [Content_Types].xml")
	}
	sheet := entries["xl/worksheets/sheet1.xml"]
	for _, want := range []string{
		`&#39;=EVIL()`,
		`<c r="B2" t="n"><v>3</v></c>`,
		`<c r="C2" t="n" s="2"><v>12.345</v></c>`,
		`<c r="D2" t="n" s="1"><v>987.65</v></c>`,
		`<c r="C3" t="n" s="2"><v>-0.500</v></c>`,
		`<c r="D3" t="n" s="1"><v>-1.05</v></c>`,
		`<c r="B4" t="inlineStr"><is><t>&#39;=1+1</t></is></c>`,
	} {
		if !strings.Contains(sheet, want) {
			t.Fatalf("sheet missing %q in %s", want, sheet)
		}
	}
}
