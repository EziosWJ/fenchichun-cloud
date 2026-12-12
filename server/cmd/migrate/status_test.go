package main

import "testing"

func TestCompareVersions(t *testing.T) {
	paths := []string{"00003_c.sql", "00001_a.sql"}
	s, err := compareVersions(paths, []int64{1})
	if err != nil || len(s.Pending) != 1 || s.Pending[0] != 3 {
		t.Fatal(s, err)
	}
	for _, v := range [][]int64{{3}, {1, 2}, {1, 3, 4}} {
		if _, err := compareVersions(paths, v); err == nil {
			t.Fatal(v)
		}
	}
	if _, err := compareVersions(append(paths, "1_dup.sql"), nil); err == nil {
		t.Fatal("duplicate")
	}
}
