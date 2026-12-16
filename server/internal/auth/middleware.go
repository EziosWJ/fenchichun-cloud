package auth

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	platformhttp "fenchichun.local/server/internal/platform/http"
)

// BearerMiddleware accepts exactly a Bearer token, normalizes its scheme for
// the Service, and propagates the authenticated identity through context.Context.
func BearerMiddleware(authenticator Authenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		token, ok := normalizedBearerToken(c.GetHeader("Authorization"))
		if !ok {
			writeUnauthorized(c)
			return
		}

		principal, err := authenticator.Authenticate(c.Request.Context(), token)
		if err != nil {
			if platformhttp.IsTemporaryUnavailable(err) {
				c.Abort()
				platformhttp.TemporaryUnavailable(c)
				return
			}
			writeUnauthorized(c)
			return
		}

		ctx := ContextWithPrincipal(c.Request.Context(), principal)
		ctx = platformhttp.ContextWithUserID(ctx, principal.UserID)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}

func normalizedBearerToken(value string) (string, bool) {
	parts := strings.Fields(value)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || parts[1] == "" {
		return "", false
	}
	return "Bearer " + parts[1], true
}

func writeUnauthorized(c *gin.Context) {
	platformhttp.AbortError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, ErrUnauthenticated.Error(), nil)
}

// RequireEmployee rejects unauthenticated requests and non-employee accounts
// (such as external DG_CUSTOMER or restricted accounts).
func RequireEmployee(authorizer Authorizer) gin.HandlerFunc {
	return func(c *gin.Context) {
		principal, ok := PrincipalFromContext(c.Request.Context())
		if !ok || principal.UserID <= 0 {
			writeUnauthorized(c)
			return
		}
		allowed, err := authorizer.IsEmployee(c.Request.Context(), principal.UserID)
		if err != nil {
			abortAuthorizerError(c, err)
			return
		}
		if !allowed {
			platformhttp.AbortError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该资源", nil)
			return
		}
		c.Next()
	}
}

// RequirePermission requires the authenticated employee to hold at least one
// of the specified permission codes.
func RequirePermission(authorizer Authorizer, codes ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		principal, ok := PrincipalFromContext(c.Request.Context())
		if !ok || principal.UserID <= 0 {
			writeUnauthorized(c)
			return
		}
		allowed, err := authorizer.HasAnyPermission(c.Request.Context(), principal.UserID, codes...)
		if err != nil {
			abortAuthorizerError(c, err)
			return
		}
		if !allowed {
			platformhttp.AbortError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该资源", nil)
			return
		}
		c.Next()
	}
}

// RequireAllPermissions requires the authenticated employee to be ADMIN or hold
// all of the specified permission codes.
func RequireAllPermissions(authorizer Authorizer, codes ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		principal, ok := PrincipalFromContext(c.Request.Context())
		if !ok || principal.UserID <= 0 {
			writeUnauthorized(c)
			return
		}
		if len(codes) == 0 {
			platformhttp.AbortError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该资源", nil)
			return
		}
		ctx := c.Request.Context()
		admin, err := authorizer.IsAdmin(ctx, principal.UserID)
		if err != nil {
			abortAuthorizerError(c, err)
			return
		}
		if admin {
			c.Next()
			return
		}
		for _, code := range codes {
			has, permErr := authorizer.HasAnyPermission(ctx, principal.UserID, code)
			if permErr != nil {
				abortAuthorizerError(c, permErr)
				return
			}
			if !has {
				platformhttp.AbortError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该资源", nil)
				return
			}
		}
		c.Next()
	}
}

func abortAuthorizerError(c *gin.Context, err error) {
	if platformhttp.IsTemporaryUnavailable(err) {
		c.Abort()
		platformhttp.TemporaryUnavailable(c)
		return
	}
	platformhttp.AbortError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "权限校验失败", nil)
}

// WithEmployee wraps a handler with RequireEmployee when an Authorizer is provided.
func WithEmployee(authorizers []Authorizer, h gin.HandlerFunc) []gin.HandlerFunc {
	if len(authorizers) > 0 && authorizers[0] != nil {
		return []gin.HandlerFunc{RequireEmployee(authorizers[0]), h}
	}
	return []gin.HandlerFunc{h}
}

// WithPermission wraps a handler with RequirePermission when an Authorizer is provided.
func WithPermission(authorizers []Authorizer, h gin.HandlerFunc, codes ...string) []gin.HandlerFunc {
	if len(authorizers) > 0 && authorizers[0] != nil {
		return []gin.HandlerFunc{RequirePermission(authorizers[0], codes...), h}
	}
	return []gin.HandlerFunc{h}
}
