package settlement

import "testing"

func TestParsePriceHistoryQuery(t *testing.T) {
	cases := []struct {
		name                   string
		party, scope, from, to string
		pageRaw, pageSizeRaw   string
		want                   priceHistoryFilter
		wantErr                bool
	}{
		{name: "defaults", want: priceHistoryFilter{scope: "all", page: 1, pageSize: 20}},
		{name: "normalizes trimmed filters", party: " DG1 ", scope: " exclusive ", from: "2025-01-01", to: "2025-01-31", pageRaw: "2", pageSizeRaw: "15",
			want: priceHistoryFilter{party: "DG1", scope: "exclusive", from: "2025-01-01", to: "2025-01-31", page: 2, pageSize: 15}},
		{name: "uniform", scope: "uniform", want: priceHistoryFilter{scope: "uniform", page: 1, pageSize: 20}},
		{name: "rejects uniform with party", party: "DG1", scope: "uniform", wantErr: true},
		{name: "rejects unknown scope", scope: "customer", wantErr: true},
		{name: "rejects bad from", from: "2025-13-01", wantErr: true},
		{name: "rejects to before from", from: "2025-02-01", to: "2025-01-31", wantErr: true},
		{name: "rejects zero page", pageRaw: "0", wantErr: true},
		{name: "rejects oversized page", pageSizeRaw: "101", wantErr: true},
		{name: "rejects non numeric page", pageRaw: "x", wantErr: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := parsePriceHistoryQuery(tc.party, tc.scope, tc.from, tc.to, tc.pageRaw, tc.pageSizeRaw)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error, got %+v", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tc.want {
				t.Fatalf("got %+v, want %+v", got, tc.want)
			}
		})
	}
}
