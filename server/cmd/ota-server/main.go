// Command ota-server serves signed Android releases from a read-only directory.
// Place it behind the HTTPS endpoint configured in the APK.
package main

import (
	"context"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"fenchichun.local/server/internal/ota"
)

func main() {
	root := flag.String("root", "", "OTA release directory (required)")
	addr := flag.String("addr", "0.0.0.0:8110", "HTTP listen address")
	flag.Parse()
	if *root == "" {
		flag.Usage()
		os.Exit(2)
	}
	if err := run(*root, *addr); err != nil {
		slog.Error("OTA server failed", "error", err)
		os.Exit(1)
	}
}

func run(dir, addr string) error {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	server := &http.Server{
		Addr:         addr,
		Handler:      ota.Handler(root),
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 5 * time.Minute,
		IdleTimeout:  time.Minute,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		timeout, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		return server.Shutdown(timeout)
	}
}
