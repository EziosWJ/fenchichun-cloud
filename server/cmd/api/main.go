// Command api starts the Go REST API.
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

	_ "fenchichun.local/server/docs"
	"fenchichun.local/server/internal/app"
	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/config"
	"fenchichun.local/server/internal/deduction"
	"fenchichun.local/server/internal/dept"
	"fenchichun.local/server/internal/dictionary"
	"fenchichun.local/server/internal/filemgmt"
	"fenchichun.local/server/internal/finance"
	"fenchichun.local/server/internal/grainintake"
	"fenchichun.local/server/internal/grainoutbound"
	"fenchichun.local/server/internal/granary"
	"fenchichun.local/server/internal/laboratory"
	"fenchichun.local/server/internal/logmgmt"
	"fenchichun.local/server/internal/miniprogram"
	"fenchichun.local/server/internal/mobile"
	"fenchichun.local/server/internal/monitoring"
	"fenchichun.local/server/internal/notification"
	"fenchichun.local/server/internal/patrol"
	platformdatabase "fenchichun.local/server/internal/platform/database"
	"fenchichun.local/server/internal/rbac"
	"fenchichun.local/server/internal/settlement"
	"fenchichun.local/server/internal/sysconfig"
	"fenchichun.local/server/internal/usermgmt"
	"fenchichun.local/server/internal/weighbridge"
	"fenchichun.local/server/internal/workflow"
)

const defaultUserPassword = "admin123"

// @title Base Go API
// @version 0.1.0
// @description Go backend migration platform API.
// @BasePath /
// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization
func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("load configuration", "error", err)
		os.Exit(1)
	}

	database, err := platformdatabase.Open(context.Background(), cfg.Database)
	if err != nil {
		slog.Error("open database", "error", err)
		os.Exit(1)
	}
	defer func() {
		if err := database.Close(); err != nil {
			applicationLogger := slog.Default()
			applicationLogger.Error("close database", "error", err)
		}
	}()

	authService, err := newAuthService(database, cfg.JWT, cfg.Auth.LoginGuard)
	if err != nil {
		slog.Error("build authentication service", "error", err)
		os.Exit(1)
	}

	rbacService, err := rbac.NewService(rbac.NewRepository(database.GORM))
	if err != nil {
		slog.Error("build RBAC service", "error", err)
		os.Exit(1)
	}
	deptService, err := dept.NewService(dept.NewRepository(database.GORM))
	if err != nil {
		slog.Error("build department service", "error", err)
		os.Exit(1)
	}
	notificationRepository := notification.NewRepository(database.GORM)
	userService, err := usermgmt.NewService(usermgmt.NewRepository(database.GORM, notificationRepository), defaultUserPassword)
	if err != nil {
		slog.Error("build user service", "error", err)
		os.Exit(1)
	}
	dictionaryService, err := dictionary.NewService(dictionary.NewRepository(database.GORM))
	if err != nil {
		slog.Error("build dictionary service", "error", err)
		os.Exit(1)
	}
	configService := sysconfig.NewService(sysconfig.NewRepository(database.GORM))
	fileStorage, err := filemgmt.NewLocalStorage(cfg.File.StorageRoot)
	if err != nil {
		slog.Error("build file storage", "error", err)
		os.Exit(1)
	}
	fileService, err := filemgmt.NewService(filemgmt.NewRepository(database.GORM), fileStorage)
	if err != nil {
		slog.Error("build file service", "error", err)
		os.Exit(1)
	}
	logService, err := logmgmt.NewService(logmgmt.NewRepository(database.GORM), configService)
	if err != nil {
		slog.Error("build log service", "error", err)
		os.Exit(1)
	}
	notificationService, err := notification.NewService(notificationRepository)
	if err != nil {
		slog.Error("build notification service", "error", err)
		os.Exit(1)
	}

	var collector monitoring.Collector
	if cfg.Monitoring.Enabled && cfg.Monitoring.Source == "unix" {
		collector = monitoring.NewUnixCollector(cfg.Monitoring.SocketPath)
	} else if cfg.Monitoring.Enabled {
		collector, err = monitoring.NewNativeCollector()
		if err != nil {
			slog.Error("build host resource collector", "error", err)
			os.Exit(1)
		}
	}
	monitoringService := monitoring.NewService(monitoring.NewRepository(database.GORM), collector, nil, monitoring.WithTimeout(cfg.Monitoring.Timeout), monitoring.WithEnabled(cfg.Monitoring.Enabled))
	deductionService := deduction.NewService(deduction.NewRepository(database.GORM))
	grainRepository := grainintake.NewRepository(database.GORM)

	weighService := weighbridge.NewService(weighbridge.NewRepository(database.GORM))

	workflowService := workflow.NewService(workflow.NewRepository(database.GORM).WithMessages(notificationRepository))
	bizNotifier := businessNotifier{repo: notificationRepository}

	financeRepo := finance.NewRepository(database.GORM).WithMessages(notificationRepository)
	financeService := finance.NewService(financeRepo, workflowService)
	financeService.SetM2Store(financeRepo)
	financeService.SetNotifier(bizNotifier)
	workflowService.SetCallback(financeService)
	workflowService.SetRiskContextLoader(financeService)

	application, err := app.New(*cfg, database, app.Dependencies{
		Auth:         authService,
		RBAC:         rbacService,
		Department:   deptService,
		User:         userService,
		Dictionary:   dictionaryService,
		SysConfig:    configService,
		File:         fileService,
		Log:          logService,
		Notification: notificationService,
		Monitoring:   monitoringService,
		GrainIntake:  grainintake.NewHandler(grainintake.NewService(grainRepository)),
		GrainSync:    grainintake.NewSyncHandler(grainintake.NewSyncService(grainRepository, deductionService)),
		Deduction:    deduction.NewHandler(deductionService),
		Granary:      granary.NewHandler(granary.NewService(granary.NewRepository(database.GORM))),
		Laboratory:   laboratory.NewHandler(laboratory.NewService(laboratory.NewRepository(database.GORM))),
		MiniProgram:  miniprogram.NewHandler(miniprogram.NewService(miniprogram.NewRepository(database.GORM))),
		Weighbridge:  weighbridge.NewHandler(weighService),
		Settlement:   settlement.New(database.GORM),
		Mobile:       mobile.New(database.GORM),
		Outbound:     grainoutbound.NewHandler(database.GORM),
		Patrol:       patrol.NewHandler(database.GORM).WithFileService(fileService),
		Workflow:     workflow.NewHandler(workflowService),
		Finance:      finance.NewHandler(financeService),
	})
	if err != nil {
		slog.Error("build application", "error", err)
		os.Exit(1)
	}
	monitoringContext, stopMonitoring := context.WithCancel(context.Background())
	monitoringDone := make(chan struct{})
	if cfg.Monitoring.Enabled {
		go func() {
			defer close(monitoringDone)
			monitoringService.Run(monitoringContext)
		}()
	} else {
		close(monitoringDone)
	}
	defer stopMonitoring()

	reminderCtx, stopReminder := context.WithCancel(context.Background())
	defer stopReminder()
	financeService.StartReminderLoop(reminderCtx)
	settlement.StartReminderLoop(reminderCtx, database.GORM, notificationService)

	server := &http.Server{
		Addr:              cfg.HTTP.Address,
		Handler:           application.Router,
		ReadHeaderTimeout: cfg.HTTP.ReadHeaderTimeout,
		ReadTimeout:       cfg.HTTP.ReadTimeout,
		WriteTimeout:      cfg.HTTP.WriteTimeout,
		IdleTimeout:       cfg.HTTP.IdleTimeout,
	}

	go func() {
		application.Logger.Info("HTTP server started", "address", cfg.HTTP.Address)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			application.Logger.Error("HTTP server failed", "error", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	notificationService.Close()
	stopMonitoring()
	<-monitoringDone

	shutdownContext, cancel := context.WithTimeout(context.Background(), cfg.HTTP.ShutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownContext); err != nil {
		application.Logger.Error("HTTP server shutdown failed", "error", err)
		os.Exit(1)
	}
	application.Logger.Info("HTTP server stopped")
}

func newAuthService(database *platformdatabase.Database, jwtConfig config.JWTConfig, guardConfig config.LoginGuardConfig) (*auth.Service, error) {
	tokens, err := auth.NewTokenManager(auth.TokenConfig{
		SigningKey: jwtConfig.Secret,
		Issuer:     jwtConfig.Issuer,
		Audience:   jwtConfig.Audience,
		TTL:        jwtConfig.TTL,
	})
	if err != nil {
		return nil, err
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

type businessNotifier struct {
	repo *notification.Repository
}

func (n businessNotifier) NotifyUsers(ctx context.Context, actorID int64, userIDs []int64, title, content string) {
	if n.repo == nil || len(userIDs) == 0 {
		return
	}
	if err := n.repo.Publish(ctx, actorID, notification.PublishInput{
		Title:    title,
		Content:  content,
		JumpPath: "/finance/requests",
		UserIDs:  userIDs,
	}, notification.SourceBusiness); err != nil {
		slog.Warn("publish workflow notification failed", "error", err)
	}
}
