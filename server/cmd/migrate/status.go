package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

type streamStatus struct {
	Applied []int64 `json:"applied"`
	Pending []int64 `json:"pending"`
}

// GetDBVersion may create a table. Inspect both streams in a read-only snapshot.
func printStatus(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result := map[string]streamStatus{}
	for _, kind := range migrationKinds(migrationKindAll) {
		table := migrationTableName(kind)
		var exists bool
		if err := tx.QueryRowContext(ctx, "SELECT to_regclass($1) IS NOT NULL", table).Scan(&exists); err != nil {
			return err
		}
		var applied []int64
		if exists {
			rows, err := tx.QueryContext(ctx, "SELECT version_id FROM "+table+" WHERE is_applied AND version_id > 0 ORDER BY version_id")
			if err != nil {
				return err
			}
			for rows.Next() {
				var v int64
				if err := rows.Scan(&v); err != nil {
					rows.Close()
					return err
				}
				applied = append(applied, v)
			}
			if err := rows.Err(); err != nil {
				return err
			}
		}
		paths, err := filepath.Glob(filepath.Join(migrationDirectory(kind), "*.sql"))
		if err != nil {
			return err
		}
		state, err := compareVersions(paths, applied)
		if err != nil {
			return fmt.Errorf("%s: %w", kind, err)
		}
		result[kind] = state
	}
	return json.NewEncoder(os.Stdout).Encode(result)
}

func compareVersions(paths []string, applied []int64) (streamStatus, error) {
	versions := make([]int64, 0, len(paths))
	for _, path := range paths {
		prefix, _, ok := strings.Cut(filepath.Base(path), "_")
		v, err := strconv.ParseInt(prefix, 10, 64)
		if !ok || err != nil || v <= 0 {
			return streamStatus{}, fmt.Errorf("invalid migration %s", path)
		}
		versions = append(versions, v)
	}
	sort.Slice(versions, func(i, j int) bool { return versions[i] < versions[j] })
	for i, v := range versions {
		if i > 0 && versions[i-1] == v {
			return streamStatus{}, fmt.Errorf("duplicate migration %d", v)
		}
	}
	for i, v := range applied {
		if i >= len(versions) || versions[i] != v {
			return streamStatus{}, fmt.Errorf("migration history diverged at %d", v)
		}
	}
	return streamStatus{append([]int64{}, applied...), versions[len(applied):]}, nil
}
