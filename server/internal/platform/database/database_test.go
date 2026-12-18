package database

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/config"
)

func TestNewDialectorUsesPostgresWithoutConnecting(t *testing.T) {
	dialector, err := newDialector(config.DatabaseConfig{
		Driver:   DriverPostgres,
		URL:      "postgres://127.0.0.1:1/unused?sslmode=disable",
		Username: "unused",
		Password: "unused",
	})
	if err != nil {
		t.Fatalf("newDialector() error = %v", err)
	}
	if got := dialector.Name(); got != DriverPostgres {
		t.Fatalf("dialector name = %q, want %q", got, DriverPostgres)
	}
}

func TestNewDialectorRejectsUnsupportedDriverAndIncompleteConfiguration(t *testing.T) {
	_, err := newDialector(config.DatabaseConfig{Driver: "sqlite"})
	if err == nil || !strings.Contains(err.Error(), "not supported") {
		t.Fatalf("unsupported driver error = %v", err)
	}

	_, err = newDialector(config.DatabaseConfig{Driver: DriverPostgres})
	if err == nil || !strings.Contains(err.Error(), "database.url") {
		t.Fatalf("empty database URL error = %v", err)
	}
}

func TestBuildDSNCombinesURLAndCredentials(t *testing.T) {
	dsn, err := buildDSN(config.DatabaseConfig{
		URL:      "postgres://127.0.0.1:5432/weighbridge?sslmode=disable",
		Username: "api-user",
		Password: "p@ss word",
	})
	if err != nil {
		t.Fatalf("buildDSN() error = %v", err)
	}
	if want := "postgres://api-user:p%40ss%20word@127.0.0.1:5432/weighbridge?sslmode=disable"; dsn != want {
		t.Errorf("buildDSN() = %q, want %q", dsn, want)
	}
}

func TestBuildDSNRejectsCredentialsInURL(t *testing.T) {
	_, err := buildDSN(config.DatabaseConfig{
		URL:      "postgres://api-user:password@127.0.0.1:5432/weighbridge",
		Username: "api-user",
		Password: "password",
	})
	if err == nil || !strings.Contains(err.Error(), "must not include username or password") {
		t.Fatalf("buildDSN() error = %v", err)
	}
}

func TestDatabaseDialectHelpers(t *testing.T) {
	if got, err := GooseDialect(DriverPostgres); err != nil || got != "postgres" {
		t.Fatalf("GooseDialect(postgres) = (%q, %v)", got, err)
	}

	if got, err := Rebind(DriverPostgres, "UPDATE table_name SET a = ?, b = ?"); err != nil || got != "UPDATE table_name SET a = $1, b = $2" {
		t.Fatalf("Rebind(postgres) = (%q, %v)", got, err)
	}

}

func TestReadyRejectsUninitializedPoolWithoutConnecting(t *testing.T) {
	var database Database
	err := database.Ready(context.Background())
	if err == nil || !strings.Contains(err.Error(), "not initialized") {
		t.Fatalf("Ready() error = %v", err)
	}
	if err := database.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
}

func TestGormConfigRedactsParameterizedQueryValues(t *testing.T) {
	var buf bytes.Buffer
	cfg := newGormConfig(&buf)
	if !cfg.TranslateError {
		t.Fatal("expected TranslateError to be enabled")
	}

	sqlQuery := "INSERT INTO sys_user(username, password) VALUES ($1, $2)"
	if pf, ok := cfg.Logger.(interface {
		ParamsFilter(context.Context, string, ...any) (string, []any)
	}); ok {
		gotSQL, gotParams := pf.ParamsFilter(context.Background(), sqlQuery, "cust_1", "$2a$10$secretBcryptHash")
		if gotSQL != sqlQuery || gotParams != nil {
			t.Fatalf("ParamsFilter = (%q, %v), want (%q, nil)", gotSQL, gotParams, sqlQuery)
		}
	}

	cfg.Logger.Trace(
		context.Background(),
		time.Now().Add(-time.Second),
		func() (string, int64) { return sqlQuery, 1 },
		errors.New("duplicate key"),
	)
	if strings.Contains(buf.String(), "$2a$10$secretBcryptHash") {
		t.Fatalf("logged SQL leaked secret param: %s", buf.String())
	}
}
