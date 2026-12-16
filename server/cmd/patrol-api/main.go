// Command patrol-api exposes only the patrol endpoints. It shares the main
// production database and JWT configuration so mobile patrol users reuse the
// existing Fenchichun login accounts.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/config"
	"fenchichun.local/server/internal/filemgmt"
	"fenchichun.local/server/internal/patrol"
	platformdatabase "fenchichun.local/server/internal/platform/database"
)

func main() {
	if err := run(); err != nil {
		slog.Error("patrol API failed", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("load configuration: %w", err)
	}
	database, err := platformdatabase.Open(context.Background(), cfg.Database)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer func() {
		if closeErr := database.Close(); closeErr != nil {
			slog.Error("close database", "error", closeErr)
		}
	}()
	authService, err := newAuthService(database, cfg.JWT, cfg.Auth.LoginGuard)
	if err != nil {
		return err
	}

	router := gin.New()
	router.Use(gin.Recovery())
	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	api := router.Group("/api/v1")
	api.Use(auth.BearerMiddleware(authService))
	api.Use(auth.RequireEmployee(authService))
	var patrolHandler = patrol.NewHandler(database.GORM)
	if fileStorage, storageErr := filemgmt.NewLocalStorage(cfg.File.StorageRoot); storageErr == nil {
		if fileService, svcErr := filemgmt.NewService(filemgmt.NewRepository(database.GORM), fileStorage); svcErr == nil {
			patrolHandler = patrolHandler.WithFileService(fileService)
		}
	}
	patrolHandler.Register(api)

	address := os.Getenv("PATROL_API_ADDR")
	if address == "" {
		address = "127.0.0.1:8101"
	}
	server := &http.Server{
		Addr:              address,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		slog.Info("patrol API started", "address", address)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("patrol API listen failed", "error", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	shutdownContext, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return server.Shutdown(shutdownContext)
}

func newAuthService(database *platformdatabase.Database, jwtConfig config.JWTConfig, guardConfig config.LoginGuardConfig) (*auth.Service, error) {
	tokens, err := auth.NewTokenManager(auth.TokenConfig{
		SigningKey: jwtConfig.Secret,
		Issuer:     jwtConfig.Issuer,
		Audience:   jwtConfig.Audience,
		TTL:        jwtConfig.TTL,
	})
	if err != nil {
		return nil, fmt.Errorf("build token manager: %w", err)
	}
	loginGuard, err := auth.NewLoginGuard(auth.LoginGuardConfig{
		IPWindow:            guardConfig.IPWindow,
		IPMaxAttempts:       guardConfig.IPMaxAttempts,
		UsernameWindow:      guardConfig.UsernameWindow,
		UsernameMaxAttempts: guardConfig.UsernameMaxAttempts,
		BackoffInitial:      guardConfig.BackoffInitial,
		BackoffMax:          guardConfig.BackoffMax,
		LockDuration:        guardConfig.LockDuration,
		MaxEntries:          guardConfig.MaxEntries,
	})
	if err != nil {
		return nil, fmt.Errorf("build login guard: %w", err)
	}
	return auth.NewService(auth.NewRepository(database.GORM), tokens, loginGuard)
}
