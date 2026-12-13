// Package app wires infrastructure dependencies into the HTTP application.
package app

import (
	"fmt"
	"log/slog"
	"os"

	"github.com/gin-gonic/gin"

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
	platformhttp "fenchichun.local/server/internal/platform/http"
	"fenchichun.local/server/internal/rbac"
	"fenchichun.local/server/internal/settlement"
	"fenchichun.local/server/internal/sysconfig"
	"fenchichun.local/server/internal/usermgmt"
	"fenchichun.local/server/internal/webui"
	"fenchichun.local/server/internal/weighbridge"
	"fenchichun.local/server/internal/workflow"
)

// Dependencies holds the named business services the HTTP application assembles.
// Core management services are required; notification routes are enabled when
// the optional Notification service is supplied.
type Dependencies struct {
	Auth         *auth.Service
	RBAC         *rbac.Service
	Department   *dept.Service
	User         *usermgmt.Service
	Dictionary   *dictionary.Service
	SysConfig    *sysconfig.Service
	File         *filemgmt.Service
	Log          *logmgmt.Service
	Notification *notification.Service
	Monitoring   *monitoring.Service
	Weighbridge  *weighbridge.Handler
	Settlement   *settlement.Handler
	Mobile       *mobile.Handler
	Laboratory   *laboratory.Handler
	GrainIntake  *grainintake.Handler
	GrainSync    *grainintake.SyncHandler
	Deduction    *deduction.Handler
	Granary      *granary.Handler
	MiniProgram  *miniprogram.Handler
	Outbound     *grainoutbound.Handler
	Patrol       *patrol.Handler
	Workflow     *workflow.Handler
	Finance      *finance.Handler
}

// Application is the assembled HTTP application and its process logger.
type Application struct {
	Router *gin.Engine
	Logger *slog.Logger
}

// New assembles the HTTP router. Database readiness is supplied by the caller
// so that the application layer does not depend on a concrete database driver.
func New(cfg config.Config, readiness platformhttp.ReadinessChecker, deps Dependencies) (*Application, error) {
	if err := deps.validate(); err != nil {
		return nil, err
	}

	logger, err := newLogger(cfg)
	if err != nil {
		return nil, err
	}

	router := gin.New()
	if err := router.SetTrustedProxies(cfg.HTTP.TrustedProxies); err != nil {
		return nil, fmt.Errorf("configure trusted proxies: %w", err)
	}
	router.Use(
		platformhttp.RequestMetadata(),
		platformhttp.RequestLogger(logger),
		platformhttp.Recovery(logger),
		platformhttp.CORS(platformhttp.CORSConfig{
			AllowedOrigins: cfg.CORS.AllowedOrigins,
			AllowedMethods: cfg.CORS.AllowedMethods,
			AllowedHeaders: cfg.CORS.AllowedHeaders,
			ExposedHeaders: cfg.CORS.ExposedHeaders,
			MaxAge:         cfg.CORS.MaxAge,
		}),
	)
	router.NoRoute(platformhttp.NotFoundHandler)

	platformhttp.RegisterSystemRoutes(router, platformhttp.SystemRoutes{
		Readiness: readiness,
	})
	api := router.Group("/api/v1")
	authHandler, err := auth.NewHandler(deps.Auth.WithServerMonitoring(cfg.Monitoring.Enabled), deps.Auth)
	if err != nil {
		return nil, fmt.Errorf("create authentication handler: %w", err)
	}
	auth.RegisterRoutes(api, authHandler)
	if deps.Weighbridge != nil {
		weighbridge.RegisterRoutes(api, deps.Weighbridge)
	}
	authenticated := api.Group("")
	authenticated.Use(auth.BearerMiddleware(deps.Auth))
	if deps.Settlement != nil {
		deps.Settlement.WithRealtime(deps.Notification, deps.Auth).Register(authenticated)
	}
	if deps.Mobile != nil {
		deps.Mobile.Register(authenticated)
	}
	if deps.MiniProgram != nil {
		deps.MiniProgram.Register(authenticated)
	}
	if deps.Weighbridge != nil {
		weighbridge.RegisterManagementRoutes(authenticated, deps.Weighbridge)
	}

	if deps.Outbound != nil {
		deps.Outbound.RegisterFactory(api)
		deps.Outbound.RegisterWeb(api)
		deps.Outbound.Register(authenticated)
	}

	if deps.Patrol != nil {
		deps.Patrol.Register(authenticated)
	}

	if deps.Workflow != nil {
		deps.Workflow.Register(authenticated)
	}

	if deps.Finance != nil {
		deps.Finance.Register(authenticated)
	}

	if deps.Laboratory != nil {
		deps.Laboratory.Register(authenticated)
	}

	if deps.GrainIntake != nil {
		deps.GrainIntake.Register(authenticated)
	}

	if deps.GrainSync != nil {
		grainintake.RegisterSyncRoutes(api, deps.GrainSync)
	}

	if deps.Deduction != nil {
		deps.Deduction.Register(authenticated)
	}

	if deps.Granary != nil {
		deps.Granary.Register(authenticated)
	}
	system := authenticated.Group("/system")
	system.Use(
		platformhttp.MultipartProtection(platformhttp.MultipartProtectionConfig{
			Policies: map[string]platformhttp.MultipartPolicy{
				"/api/v1/system/file/upload":       {MaxBodyBytes: filemgmt.MaxSingleBodySize},
				"/api/v1/system/file/upload-batch": {MaxBodyBytes: filemgmt.MaxBatchBodySize},
			},
			MaxConcurrent: 8,
			Logger:        logger,
		}),
	)

	rbacHandler, err := rbac.NewHandler(deps.RBAC)
	if err != nil {
		return nil, fmt.Errorf("create RBAC handler: %w", err)
	}
	rbac.RegisterRoutes(system, rbacHandler)

	deptHandler, err := dept.NewHandler(deps.Department)
	if err != nil {
		return nil, fmt.Errorf("create department handler: %w", err)
	}
	dept.RegisterRoutes(system, deptHandler)

	userHandler, err := usermgmt.NewHandler(deps.User)
	if err != nil {
		return nil, fmt.Errorf("create user handler: %w", err)
	}
	usermgmt.RegisterRoutes(system, userHandler)

	dictionaryHandler, err := dictionary.NewHandler(deps.Dictionary)
	if err != nil {
		return nil, fmt.Errorf("create dictionary handler: %w", err)
	}
	dictionary.RegisterRoutes(system, dictionaryHandler)

	sysconfig.NewHandler(deps.SysConfig).Register(system)

	fileHandler, err := filemgmt.NewHandler(deps.File)
	if err != nil {
		return nil, fmt.Errorf("create file handler: %w", err)
	}
	filemgmt.RegisterRoutes(system, fileHandler)

	logHandler, err := logmgmt.NewHandler(deps.Log)
	if err != nil {
		return nil, fmt.Errorf("create log handler: %w", err)
	}
	logmgmt.RegisterRoutes(system, logHandler)

	if deps.Notification != nil {
		notificationHandler, err := notification.NewHandler(deps.Notification)
		if err != nil {
			return nil, fmt.Errorf("create notification handler: %w", err)
		}
		notification.RegisterRoutes(system, notificationHandler)
		public := api.Group("/public")
		notification.RegisterAnnouncementRoutes(public, system, notificationHandler)
		notification.RegisterRealtimeRoutes(public, system, notificationHandler, deps.Auth)
	}
	if deps.Monitoring != nil {
		if !cfg.Monitoring.Enabled {
			deps.Monitoring = deps.Monitoring.Disabled()
		}
		monitoring.RegisterRoutes(authenticated, monitoring.NewHandler(deps.Monitoring))
	}

	if cfg.Environment == config.EnvironmentDev && cfg.Swagger.Enabled {
		registerSwaggerUI(router)
	}

	if err := webui.Register(router); err != nil {
		return nil, fmt.Errorf("register embedded frontend: %w", err)
	}

	return &Application{Router: router, Logger: logger}, nil
}

func (d Dependencies) validate() error {
	switch {
	case d.Auth == nil:
		return fmt.Errorf("auth service is required")
	case d.RBAC == nil:
		return fmt.Errorf("rbac service is required")
	case d.Department == nil:
		return fmt.Errorf("department service is required")
	case d.User == nil:
		return fmt.Errorf("user service is required")
	case d.Dictionary == nil:
		return fmt.Errorf("dictionary service is required")
	case d.SysConfig == nil:
		return fmt.Errorf("sysconfig service is required")
	case d.File == nil:
		return fmt.Errorf("file service is required")
	case d.Log == nil:
		return fmt.Errorf("log service is required")
	}
	return nil
}

// Build constructs a router for callers that do not need the process logger.
func Build(cfg config.Config, readiness platformhttp.ReadinessChecker, deps Dependencies) (*gin.Engine, error) {
	application, err := New(cfg, readiness, deps)
	if err != nil {
		return nil, err
	}
	return application.Router, nil
}

func newLogger(cfg config.Config) (*slog.Logger, error) {
	level := new(slog.LevelVar)
	if err := level.UnmarshalText([]byte(cfg.Log.Level)); err != nil {
		return nil, fmt.Errorf("parse log level: %w", err)
	}

	options := &slog.HandlerOptions{
		AddSource: cfg.Log.AddSource,
		Level:     level,
	}
	if cfg.Log.Format == "text" {
		return slog.New(slog.NewTextHandler(os.Stdout, options)), nil
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, options)), nil
}
