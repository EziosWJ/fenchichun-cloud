package usermgmt

import (
	"context"
	"errors"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"
)

type fake struct {
	u          User
	users      map[int64]User
	revoked    bool
	roles      []int64
	roleCodes  map[int64]string
	adminUsers map[int64]bool
	avatar     *string
	auditErr   error
	lastEvent  AuditEvent
	auditN     int
}

func (f *fake) Page(context.Context, PageQuery) (Page[User], error) { return Page[User]{}, nil }
func (f *fake) Find(_ context.Context, id int64) (*User, error) {
	if len(f.users) > 0 {
		u, ok := f.users[id]
		if !ok {
			return nil, ErrNotFound
		}
		return &u, nil
	}
	if f.u.ID == 0 {
		return nil, ErrNotFound
	}
	v := f.u
	return &v, nil
}
func (f *fake) UsernameExists(context.Context, string, int64) (bool, error) { return false, nil }
func (f *fake) DeptExists(context.Context, int64) (bool, error)             { return true, nil }
func (f *fake) RolesExist(context.Context, []int64) (bool, error) { return true, nil }
func (f *fake) RoleCodesByIDs(_ context.Context, ids []int64) ([]string, error) {
	if len(f.roleCodes) == 0 {
		return nil, nil
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if code, ok := f.roleCodes[id]; ok {
			out = append(out, code)
		}
	}
	return out, nil
}
func (f *fake) IsUserAdmin(_ context.Context, userID int64) (bool, error) {
	return f.adminUsers[userID], nil
}
func (f *fake) CountEnabledAdmins(context.Context) (int64, error) {
	if len(f.users) > 0 {
		var n int64
		for id, u := range f.users {
			if f.adminUsers[id] && u.Status == StatusEnabled {
				n++
			}
		}
		return n, nil
	}
	if f.u.ID != 0 && f.adminUsers[f.u.ID] && f.u.Status == StatusEnabled {
		return 1, nil
	}
	return 0, nil
}
func (f *fake) Create(_ context.Context, u User, e AuditEvent) (User, error) {
	if f.auditErr != nil {
		return u, f.auditErr
	}
	u.ID = 1
	f.u = u
	f.lastEvent = e
	f.lastEvent.ResourceID = u.ID
	f.auditN++
	return u, nil
}
func (f *fake) Update(_ context.Context, u User, revoke bool, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.u.Status = u.Status
	f.revoked = revoke
	f.lastEvent = e
	f.auditN++
	return nil
}
func (f *fake) Delete(_ context.Context, _ int64, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.revoked = true
	f.lastEvent = e
	f.auditN++
	return nil
}
func (f *fake) DeleteUsers(_ context.Context, _ []int64, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.lastEvent = e
	f.auditN++
	return nil
}
func (f *fake) AssignRoles(_ context.Context, _ int64, ids []int64, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.roles = ids
	f.lastEvent = e
	f.auditN++
	return nil
}
func (f *fake) ResetPassword(_ context.Context, _ int64, p string, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.u.Password = p
	f.revoked = true
	f.lastEvent = e
	f.auditN++
	return nil
}
func (f *fake) ChangePassword(_ context.Context, _ int64, p string, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.u.Password = p
	f.revoked = true
	f.lastEvent = e
	f.auditN++
	return nil
}
func (f *fake) UpdateAvatar(_ context.Context, _ int64, a *string, e AuditEvent) error {
	if f.auditErr != nil {
		return f.auditErr
	}
	f.avatar = a
	f.lastEvent = e
	f.auditN++
	return nil
}

func TestDisableAndPasswordChangeRevokeAndAudit(t *testing.T) {
	h, _ := bcrypt.GenerateFromPassword([]byte("oldpass"), bcrypt.MinCost)
	f := &fake{u: User{ID: 1, Username: "u", Nickname: "u", Password: string(h), Status: 1}}
	s, e := NewService(f, "default123")
	if e != nil {
		t.Fatal(e)
	}
	if e = s.SetUserStatus(context.Background(), AuditMetadata{}, 1, 0); e != nil || !f.revoked {
		t.Fatalf("disable e=%v revoked=%v", e, f.revoked)
	}
	f.revoked = false
	if e = s.ChangeCurrentPassword(context.Background(), AuditMetadata{}, 1, ChangePasswordInput{"oldpass", "newpass"}); e != nil || !f.revoked {
		t.Fatalf("password e=%v revoked=%v", e, f.revoked)
	}
	if f.auditN != 2 {
		t.Fatalf("audit=%d", f.auditN)
	}
	if f.lastEvent.Action != "user.change_password" || f.lastEvent.Resource != "user" || f.lastEvent.ResourceID != 1 {
		t.Fatalf("event=%+v", f.lastEvent)
	}
}

func TestResetPasswordSupportsCustomAndRandom(t *testing.T) {
	f := &fake{u: User{ID: 1, Username: "u", Nickname: "u", Status: 1}}
	s, _ := NewService(f, "default123")
	result, e := s.ResetUserPassword(context.Background(), AuditMetadata{ActorID: 1}, 1, "custom-pass")
	if e != nil || result.Password != "custom-pass" || !f.revoked {
		t.Fatalf("custom reset e=%v result=%+v revoked=%v", e, result, f.revoked)
	}
	if bcrypt.CompareHashAndPassword([]byte(f.u.Password), []byte("custom-pass")) != nil {
		t.Fatal("custom password hash mismatch")
	}
	if f.lastEvent.Summary != "重置用户密码" {
		t.Fatalf("summary=%q", f.lastEvent.Summary)
	}
	if strings.Contains(f.lastEvent.Summary, "custom-pass") {
		t.Fatal("audit summary must not contain password")
	}
	f.revoked = false
	randomResult, e := s.ResetUserPassword(context.Background(), AuditMetadata{ActorID: 1}, 1, "")
	if e != nil || !f.revoked {
		t.Fatalf("random reset e=%v revoked=%v", e, f.revoked)
	}
	if randomResult.Password == "default123" || randomResult.Password == "custom-pass" || len(randomResult.Password) != randomPasswordSize {
		t.Fatalf("random password = %q", randomResult.Password)
	}
	if bcrypt.CompareHashAndPassword([]byte(f.u.Password), []byte(randomResult.Password)) != nil {
		t.Fatal("random password hash mismatch")
	}
	if _, e = s.ResetUserPassword(context.Background(), AuditMetadata{ActorID: 1}, 1, "12345"); !errors.Is(e, ErrInvalid) {
		t.Fatalf("short password err=%v, want ErrInvalid", e)
	}
}

func TestWriteRollsBackWhenAuditFails(t *testing.T) {
	h, _ := bcrypt.GenerateFromPassword([]byte("oldpass"), bcrypt.MinCost)
	base := User{ID: 1, Username: "u", Nickname: "u", Password: string(h), Status: 1}
	meta := AuditMetadata{ActorID: 1, RequestID: "r"}
	ctx := context.Background()

	t.Run("create", func(t *testing.T) {
		f := &fake{auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		if e := s.CreateUser(ctx, meta, UserCreateInput{Username: "u", Nickname: "u", Status: 1}); e == nil {
			t.Fatal("create must fail when audit fails")
		}
		if f.u.ID != 0 {
			t.Fatal("user must roll back when audit fails")
		}
	})
	t.Run("update", func(t *testing.T) {
		f := &fake{u: base, auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		if e := s.SetUserStatus(ctx, meta, 1, 0); e == nil {
			t.Fatal("update must fail when audit fails")
		}
		if f.u.Status != 1 || f.revoked {
			t.Fatalf("status must roll back: status=%d revoked=%v", f.u.Status, f.revoked)
		}
	})
	t.Run("delete", func(t *testing.T) {
		f := &fake{u: base, auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		if e := s.DeleteUser(ctx, meta, 1); e == nil {
			t.Fatal("delete must fail when audit fails")
		}
		if f.revoked {
			t.Fatal("session revoke must roll back when audit fails")
		}
	})
	t.Run("roles", func(t *testing.T) {
		f := &fake{u: base, auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		if e := s.AssignUserRoles(ctx, meta, 1, []int64{3}); e == nil {
			t.Fatal("assign must fail when audit fails")
		}
		if f.roles != nil {
			t.Fatal("roles must roll back when audit fails")
		}
	})
	t.Run("reset password", func(t *testing.T) {
		f := &fake{u: base, auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		if _, e := s.ResetUserPassword(ctx, meta, 1, ""); e == nil {
			t.Fatal("reset must fail when audit fails")
		}
		if f.u.Password != string(h) || f.revoked {
			t.Fatal("password and session must roll back when audit fails")
		}
	})
	t.Run("change password", func(t *testing.T) {
		f := &fake{u: base, auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		if e := s.ChangeCurrentPassword(ctx, meta, 1, ChangePasswordInput{"oldpass", "newpass"}); e == nil {
			t.Fatal("change must fail when audit fails")
		}
		if f.u.Password != string(h) || f.revoked {
			t.Fatal("password and session must roll back when audit fails")
		}
	})
	t.Run("avatar", func(t *testing.T) {
		f := &fake{u: base, auditErr: errors.New("audit write failed")}
		s, _ := NewService(f, "default123")
		a := "x.png"
		if e := s.UpdateCurrentAvatar(ctx, meta, 1, &a); e == nil {
			t.Fatal("avatar must fail when audit fails")
		}
		if f.avatar != nil {
			t.Fatal("avatar must roll back when audit fails")
		}
	})
}

func TestAssignUserRolesMutex(t *testing.T) {
	s, _ := NewService(&fake{
		u: User{ID: 1, Status: 1},
		roleCodes: map[int64]string{
			1: "CASHIER",
			2: "FINANCE",
			3: "GM",
			4: "BIZ_STAFF",
			5: "DG_CUSTOMER",
		},
	}, "default123")
	ctx, meta := context.Background(), AuditMetadata{ActorID: 9}
	if err := s.AssignUserRoles(ctx, meta, 1, []int64{1, 2}); !errors.Is(err, ErrRoleConflict) {
		t.Fatalf("expected ErrRoleConflict for CASHIER+FINANCE, got %v", err)
	}
	if err := s.AssignUserRoles(ctx, meta, 1, []int64{1, 3}); !errors.Is(err, ErrRoleConflict) {
		t.Fatalf("expected ErrRoleConflict for CASHIER+GM, got %v", err)
	}
	if err := s.AssignUserRoles(ctx, meta, 1, []int64{4, 5}); !errors.Is(err, ErrRoleConflict) {
		t.Fatalf("expected ErrRoleConflict for BIZ_STAFF+DG_CUSTOMER, got %v", err)
	}
	if err := s.AssignUserRoles(ctx, meta, 1, []int64{5}); err != nil {
		t.Fatalf("unexpected error for DG_CUSTOMER alone: %v", err)
	}
	if err := s.AssignUserRoles(ctx, meta, 1, []int64{1, 4}); err != nil {
		t.Fatalf("unexpected error for CASHIER+BIZ_STAFF: %v", err)
	}
}

func TestBatchDeleteWritesOneAuditEvent(t *testing.T) {
	f := &fake{u: User{ID: 1, Username: "u", Nickname: "u", Status: 1}}
	s, _ := NewService(f, "default123")
	if e := s.DeleteUsers(context.Background(), AuditMetadata{}, []int64{1, 2}); e != nil {
		t.Fatalf("batch delete=%v", e)
	}
	if f.auditN != 1 {
		t.Fatalf("audit=%d", f.auditN)
	}
	if f.lastEvent.Action != "user.delete" || f.lastEvent.ResourceID != 0 {
		t.Fatalf("event=%+v", f.lastEvent)
	}
}

func TestAdminDelegationAndLastAdminGuard(t *testing.T) {
	deptID := int64(1)
	adminUser := User{ID: 1, Username: "admin", Nickname: "超级管理员", DeptID: &deptID, Status: StatusEnabled, IsBuiltin: 1}
	customAdmin := User{ID: 2, Username: "admin2", Nickname: "备用超管", DeptID: &deptID, Status: StatusEnabled, IsBuiltin: 0}
	normalUser := User{ID: 3, Username: "user3", Nickname: "普通员工", DeptID: &deptID, Status: StatusEnabled, IsBuiltin: 0}
	roleCodes := map[int64]string{1: "ADMIN", 2: "BIZ_STAFF"}

	t.Run("non-admin cannot manage admin or assign ADMIN role", func(t *testing.T) {
		f := &fake{
			users:      map[int64]User{1: adminUser, 2: customAdmin, 3: normalUser},
			roleCodes:  roleCodes,
			adminUsers: map[int64]bool{1: true, 2: true},
		}
		s, _ := NewService(f, "default123")
		nonAdmin := AuditMetadata{ActorID: 3}
		ctx := context.Background()

		if err := s.UpdateUser(ctx, nonAdmin, 1, UserUpdateInput{Nickname: "x", DeptID: &deptID, Status: StatusEnabled}); !errors.Is(err, ErrForbidden) {
			t.Fatalf("UpdateUser admin err=%v, want ErrForbidden", err)
		}
		if err := s.SetUserStatus(ctx, nonAdmin, 1, StatusDisabled); !errors.Is(err, ErrForbidden) {
			t.Fatalf("SetUserStatus admin err=%v, want ErrForbidden", err)
		}
		if err := s.DeleteUser(ctx, nonAdmin, 2); !errors.Is(err, ErrForbidden) {
			t.Fatalf("DeleteUser custom admin err=%v, want ErrForbidden", err)
		}
		if err := s.DeleteUsers(ctx, nonAdmin, []int64{3, 2}); !errors.Is(err, ErrForbidden) {
			t.Fatalf("DeleteUsers including admin err=%v, want ErrForbidden", err)
		}
		if _, err := s.ResetUserPassword(ctx, nonAdmin, 1, ""); !errors.Is(err, ErrForbidden) {
			t.Fatalf("ResetUserPassword admin err=%v, want ErrForbidden", err)
		}
		if err := s.AssignUserRoles(ctx, nonAdmin, 1, []int64{2}); !errors.Is(err, ErrForbidden) {
			t.Fatalf("AssignUserRoles target admin err=%v, want ErrForbidden", err)
		}
		if err := s.AssignUserRoles(ctx, nonAdmin, 3, []int64{1}); !errors.Is(err, ErrForbidden) {
			t.Fatalf("AssignUserRoles grant ADMIN err=%v, want ErrForbidden", err)
		}
	})

	t.Run("cannot disable delete or strip role from last enabled admin", func(t *testing.T) {
		f := &fake{
			users:      map[int64]User{1: adminUser, 3: normalUser},
			roleCodes:  roleCodes,
			adminUsers: map[int64]bool{1: true},
		}
		s, _ := NewService(f, "default123")
		adminActor := AuditMetadata{ActorID: 1}
		ctx := context.Background()

		if err := s.SetUserStatus(ctx, adminActor, 1, StatusDisabled); !errors.Is(err, ErrInvalid) {
			t.Fatalf("disable last admin err=%v, want ErrInvalid", err)
		}
		if err := s.UpdateUser(ctx, adminActor, 1, UserUpdateInput{Nickname: "超级管理员", DeptID: &deptID, Status: StatusDisabled}); !errors.Is(err, ErrInvalid) {
			t.Fatalf("update-disable last admin err=%v, want ErrInvalid", err)
		}
		if err := s.AssignUserRoles(ctx, adminActor, 1, []int64{2}); !errors.Is(err, ErrInvalid) {
			t.Fatalf("strip last admin role err=%v, want ErrInvalid", err)
		}

		// Batch deleting all enabled custom admins is also blocked even by ADMIN.
		f.users = map[int64]User{2: customAdmin}
		f.adminUsers = map[int64]bool{2: true}
		if err := s.DeleteUser(ctx, AuditMetadata{ActorID: 2}, 2); !errors.Is(err, ErrInvalid) {
			t.Fatalf("delete last enabled custom admin err=%v, want ErrInvalid", err)
		}
		if err := s.DeleteUsers(ctx, AuditMetadata{ActorID: 2}, []int64{2}); !errors.Is(err, ErrInvalid) {
			t.Fatalf("batch delete last enabled custom admin err=%v, want ErrInvalid", err)
		}
	})
}
