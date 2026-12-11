//go:build integration

package integration

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
)

func TestPostgresPaymentApproverRename(t *testing.T) {
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("Docker is required for PostgreSQL integration tests")
	}

	type labels struct {
		role, flow, node, remark string
	}
	defaults := labels{"付款审批人", "付款申请-付款审批人单级审批", "付款审批人终审", "V1.0 默认由付款审批人单级审批"}
	for _, tc := range []struct {
		name    string
		prepare []string
		want    labels
	}{
		{name: "defaults", want: defaults},
		{
			name: "customer labels",
			prepare: []string{
				"UPDATE sys_role SET role_name = '资金审核岗' WHERE role_code = 'BOSS'",
				"UPDATE wf_flow_def SET flow_name = '费用审批' WHERE flow_code = 'PAYMENT_DEFAULT' AND version = 1",
				`UPDATE wf_node_def SET node_name = '经理复核' WHERE flow_def_id =
					(SELECT id FROM wf_flow_def WHERE flow_code = 'PAYMENT_DEFAULT' AND version = 1)`,
			},
			want: labels{"资金审核岗", "费用审批", "经理复核", defaults.remark},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			temporary := startPostgres(t)
			db := openTemporaryDatabase(t, temporary.dsn)
			defer db.Close()
			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()
			migrations := filepath.Join(projectRoot(t), "migrations")

			if err := goose.SetDialect("postgres"); err != nil {
				t.Fatal(err)
			}
			goose.SetTableName("goose_schema_db_version")
			if err := goose.UpContext(ctx, db.SQL, filepath.Join(migrations, "schema")); err != nil {
				t.Fatal(err)
			}
			goose.SetTableName("goose_seed_db_version")
			seeds := filepath.Join(migrations, "seed")
			if len(tc.prepare) > 0 {
				if err := goose.UpToContext(ctx, db.SQL, seeds, 38); err != nil {
					t.Fatal(err)
				}
				for _, query := range tc.prepare {
					if _, err := db.SQL.ExecContext(ctx, query); err != nil {
						t.Fatal(err)
					}
				}
			}
			if err := goose.UpContext(ctx, db.SQL, seeds); err != nil {
				t.Fatal(err)
			}

			var got labels
			if err := db.SQL.QueryRowContext(ctx, `
				SELECT r.role_name, f.flow_name, n.node_name, f.remark
				FROM wf_flow_def f
				JOIN wf_node_def n ON n.flow_def_id = f.id
				JOIN sys_role r ON r.id = n.approver_ref_id
				WHERE f.flow_code = 'PAYMENT_DEFAULT' AND f.version = 1
				  AND n.step_order = 1 AND n.approver_type = 'ROLE'
				  AND n.approve_mode = 'OR' AND r.role_code = 'BOSS'
			`).Scan(&got.role, &got.flow, &got.node, &got.remark); err != nil {
				t.Fatal(err)
			}
			if got != tc.want {
				t.Errorf("labels = %+v, want %+v", got, tc.want)
			}
		})
	}
}
