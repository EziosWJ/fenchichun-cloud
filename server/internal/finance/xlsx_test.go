package finance

import (
	"archive/zip"
	"bytes"
	"io"
	"strings"
	"testing"
)

func TestBuildSimpleXLSX(t *testing.T) {
	data, err := BuildSimpleXLSX("记账明细", []string{"单号", "金额"}, [][]string{{"PR-001", "40000.00"}})
	if err != nil {
		t.Fatalf("BuildSimpleXLSX failed: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatalf("invalid zip output: %v", err)
	}
	foundSheet := false
	for _, f := range zr.File {
		if f.Name == "xl/worksheets/sheet1.xml" {
			foundSheet = true
			rc, _ := f.Open()
			b, _ := io.ReadAll(rc)
			_ = rc.Close()
			if !strings.Contains(string(b), "PR-001") || !strings.Contains(string(b), "40000.00") {
				t.Fatalf("sheet missing expected cell data: %s", string(b))
			}
		}
	}
	if !foundSheet {
		t.Fatal("missing sheet1.xml in xlsx")
	}
}
