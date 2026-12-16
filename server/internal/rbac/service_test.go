package rbac

import (
	"context"
	"errors"
	"slices"
	"testing"
)

type memoryStore struct {
	roles       map[int64]Role
	menus       map[int64]Menu
	roleMenus   map[int64][]int64
	usersByRole map[int64]int64
	adminUsers  map[int64]bool
	userMenus   map[int64][]int64
	auditError  error
	lastEvent   AuditEvent
}

func newMemoryStore() *memoryStore {
	return &memoryStore{
		roles:       map[int64]Role{},
		menus:       map[int64]Menu{},
		roleMenus:   map[int64][]int64{},
		usersByRole: map[int64]int64{},
		adminUsers:  map[int64]bool{},
		userMenus:   map[int64][]int64{},
	}
}
func (s *memoryStore) PageRoles(context.Context, RolePageQuery) (Page[Role], error) {
	return Page[Role]{}, nil
}
func (s *memoryStore) FindRole(_ context.Context, id int64) (*Role, error) {
	v, ok := s.roles[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &v, nil
}
func (s *memoryStore) RoleCodeExists(_ context.Context, c string, x int64) (bool, error) {
	for id, v := range s.roles {
		if id != x && v.RoleCode == c {
			return true, nil
		}
	}
	return false, nil
}
func (s *memoryStore) CreateRole(_ context.Context, v Role, e AuditEvent) (Role, error) {
	if s.auditError != nil {
		return v, s.auditError
	}
	v.ID = int64(len(s.roles) + 1)
	s.roles[v.ID] = v
	s.lastEvent = e
	s.lastEvent.ResourceID = v.ID
	return v, nil
}
func (s *memoryStore) UpdateRole(_ context.Context, v Role, e AuditEvent) (Role, error) {
	if s.auditError != nil {
		return v, s.auditError
	}
	old := s.roles[v.ID]
	v.IsBuiltin = old.IsBuiltin
	s.roles[v.ID] = v
	return v, nil
}
func (s *memoryStore) CountUsersByRole(_ context.Context, id int64) (int64, error) {
	return s.usersByRole[id], nil
}
func (s *memoryStore) DeleteRole(_ context.Context, id int64, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	delete(s.roles, id)
	delete(s.roleMenus, id)
	return nil
}
func (s *memoryStore) DeleteRoles(_ context.Context, ids []int64, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	for _, id := range ids {
		delete(s.roles, id)
		delete(s.roleMenus, id)
	}
	return nil
}
func (s *memoryStore) SetRoleStatus(_ context.Context, id int64, status int, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	v := s.roles[id]
	v.Status = status
	s.roles[id] = v
	return nil
}
func (s *memoryStore) RoleMenuIDs(_ context.Context, id int64) ([]int64, error) {
	return s.roleMenus[id], nil
}
func (s *memoryStore) IsUserAdmin(_ context.Context, userID int64) (bool, error) {
	return s.adminUsers[userID], nil
}
func (s *memoryStore) UserMenuIDs(_ context.Context, userID int64) ([]int64, error) {
	return s.userMenus[userID], nil
}
func (s *memoryStore) ReplaceRoleMenus(_ context.Context, id int64, ids []int64, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	s.roleMenus[id] = ids
	return nil
}
func (s *memoryStore) EnabledRoles(context.Context) ([]Role, error) { return nil, nil }
func (s *memoryStore) ListMenus(context.Context) ([]Menu, error) {
	v := []Menu{}
	for _, m := range s.menus {
		v = append(v, m)
	}
	return v, nil
}
func (s *memoryStore) PageMenus(context.Context, MenuPageQuery) (Page[Menu], error) {
	return Page[Menu]{}, nil
}
func (s *memoryStore) FindMenu(_ context.Context, id int64) (*Menu, error) {
	v, ok := s.menus[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &v, nil
}
func (s *memoryStore) PermissionCodeExists(_ context.Context, c string, x int64) (bool, error) {
	for id, v := range s.menus {
		if id != x && deref(v.PermissionCode) == c && c != "" {
			return true, nil
		}
	}
	return false, nil
}
func (s *memoryStore) CreateMenu(_ context.Context, v Menu, e AuditEvent) (Menu, error) {
	if s.auditError != nil {
		return v, s.auditError
	}
	v.ID = int64(len(s.menus) + 1)
	s.menus[v.ID] = v
	return v, nil
}
func (s *memoryStore) UpdateMenu(_ context.Context, v Menu, e AuditEvent) (Menu, error) {
	if s.auditError != nil {
		return v, s.auditError
	}
	old := s.menus[v.ID]
	v.IsBuiltin = old.IsBuiltin
	s.menus[v.ID] = v
	return v, nil
}
func (s *memoryStore) CountChildren(_ context.Context, id int64) (int64, error) {
	var n int64
	for _, m := range s.menus {
		if m.ParentID == id {
			n++
		}
	}
	return n, nil
}
func (s *memoryStore) CountRolesByMenu(context.Context, int64) (int64, error) { return 0, nil }
func (s *memoryStore) DeleteMenu(_ context.Context, id int64, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	delete(s.menus, id)
	return nil
}
func (s *memoryStore) DeleteMenus(_ context.Context, ids []int64, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	for _, id := range ids {
		delete(s.menus, id)
	}
	return nil
}
func (s *memoryStore) SetMenuStatus(_ context.Context, id int64, status int, e AuditEvent) error {
	if s.auditError != nil {
		return s.auditError
	}
	v := s.menus[id]
	v.Status = status
	s.menus[id] = v
	return nil
}

func TestBuiltinCodeProtectedAndAdminLockdown(t *testing.T) {
	store := newMemoryStore()
	store.roles[1] = Role{ID: 1, RoleName: "管理员", RoleCode: "ADMIN", Status: 1, IsBuiltin: BuiltinYes}
	store.roles[2] = Role{ID: 2, RoleName: "财务", RoleCode: "FINANCE", Status: 1, IsBuiltin: BuiltinYes}
	s, _ := NewService(store)
	if err := s.SetRoleStatus(context.Background(), AuditMetadata{ActorID: 1, RequestID: "r"}, 1, StatusDisabled); !errors.Is(err, ErrBuiltinProtected) {
		t.Fatalf("ADMIN disable error=%v, want ErrBuiltinProtected", err)
	}
	if err := s.AssignRoleMenus(context.Background(), AuditMetadata{ActorID: 1, RequestID: "r"}, 1, []int64{1}); !errors.Is(err, ErrBuiltinProtected) {
		t.Fatalf("ADMIN assign menus error=%v, want ErrBuiltinProtected", err)
	}
	if _, err := s.UpdateRole(context.Background(), AuditMetadata{}, 1, RoleInput{RoleName: "管理员", RoleCode: "ADMIN", Status: StatusDisabled}); !errors.Is(err, ErrBuiltinProtected) {
		t.Fatalf("ADMIN update disabled error=%v, want ErrBuiltinProtected", err)
	}
	if err := s.SetRoleStatus(context.Background(), AuditMetadata{ActorID: 1, RequestID: "r"}, 2, StatusDisabled); err != nil {
		t.Fatalf("non-ADMIN builtin role status should change: %v", err)
	}
	if store.roles[2].Status != 0 {
		t.Fatal("status missing")
	}
	_, err := s.UpdateRole(context.Background(), AuditMetadata{}, 2, RoleInput{RoleName: "财务", RoleCode: "ROOT", Status: 1})
	if !errors.Is(err, ErrBuiltinProtected) {
		t.Fatalf("builtin code update error=%v", err)
	}
}
func TestRoleDetailAndDeleteProtection(t *testing.T) {
	store := newMemoryStore()
	store.roles[2] = Role{ID: 2, RoleName: "运营", RoleCode: "OPS", Status: 1}
	store.roleMenus[2] = []int64{3, 4}
	store.usersByRole[2] = 1
	s, _ := NewService(store)
	detail, err := s.RoleDetail(context.Background(), 2)
	if err != nil || len(detail.MenuIDs) != 2 {
		t.Fatalf("detail=%+v err=%v", detail, err)
	}
	if err = s.DeleteRole(context.Background(), AuditMetadata{}, 2); !errors.Is(err, ErrConflict) {
		t.Fatalf("bound role delete=%v", err)
	}
}
func TestMenuTreeSortAndParentValidation(t *testing.T) {
	store := newMemoryStore()
	store.menus[1] = Menu{ID: 1, ParentID: 0, MenuName: "root", MenuType: "DIR", SortOrder: 2}
	store.menus[2] = Menu{ID: 2, ParentID: 1, MenuName: "child", MenuType: "MENU", SortOrder: 2}
	store.menus[3] = Menu{ID: 3, ParentID: 1, MenuName: "first", MenuType: "MENU", SortOrder: 1}
	s, _ := NewService(store)
	tree, err := s.MenuTree(context.Background())
	if err != nil || len(tree) != 1 || tree[0].Children[0].ID != 3 {
		t.Fatalf("tree=%+v err=%v", tree, err)
	}
	_, err = s.UpdateMenu(context.Background(), AuditMetadata{}, 1, MenuInput{ParentID: 2, MenuName: "root", MenuType: "DIR", Status: 1, Visible: 1})
	if !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("cycle error=%v", err)
	}
}
func TestWriteRollsBackWhenAuditFails(t *testing.T) {
	store := newMemoryStore()
	store.auditError = errors.New("audit write failed")
	s, _ := NewService(store)
	_, err := s.CreateRole(context.Background(), AuditMetadata{}, RoleInput{RoleName: "运营", RoleCode: "OPS", Status: 1})
	if err == nil {
		t.Fatal("create must fail when audit fails")
	}
	if _, ok := store.roles[1]; ok {
		t.Fatal("role must roll back when audit fails")
	}
}
func TestBatchDeleteWritesOneAuditEvent(t *testing.T) {
	store := newMemoryStore()
	store.roles[2] = Role{ID: 2, RoleName: "运营", RoleCode: "OPS", Status: 1}
	store.roles[3] = Role{ID: 3, RoleName: "测试", RoleCode: "QA", Status: 1}
	s, _ := NewService(store)
	if err := s.DeleteRoles(context.Background(), AuditMetadata{}, []int64{2, 3}); err != nil {
		t.Fatalf("batch delete=%v", err)
	}
	if _, ok := store.roles[2]; ok {
		t.Fatal("role 2 must be deleted")
	}
	if _, ok := store.roles[3]; ok {
		t.Fatal("role 3 must be deleted")
	}
}
func TestAssignRoleMenusDoesNotAutoLinkOtherStatsAndSupportsButtonMenu(t *testing.T) {
	store := newMemoryStore()
	store.roles[2] = Role{ID: 2, RoleName: "运营", RoleCode: "OPS", Status: 1}
	code := func(v string) *string { return &v }
	path := func(v string) *string { return &v }
	s, _ := NewService(store)

	parentMenu, err := s.CreateMenu(context.Background(), AuditMetadata{}, MenuInput{ParentID: 0, MenuName: "酒糟结算", MenuType: "MENU", Path: path("/settlement"), Component: code("grain-settlement/index"), PermissionCode: code("grain-settlement"), Status: 1, Visible: 1})
	if err != nil {
		t.Fatalf("create parent menu=%v", err)
	}
	if _, err := s.CreateMenu(context.Background(), AuditMetadata{}, MenuInput{ParentID: 0, MenuName: "缺少父级", MenuType: "BUTTON", PermissionCode: code("a:b"), Status: 1, Visible: 0}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("top-level button error=%v, want ErrInvalidInput", err)
	}
	if _, err := s.CreateMenu(context.Background(), AuditMetadata{}, MenuInput{ParentID: parentMenu.ID, MenuName: "缺少权限码", MenuType: "BUTTON", Status: 1, Visible: 0}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("button without permissionCode error=%v", err)
	}
	if _, err := s.CreateMenu(context.Background(), AuditMetadata{}, MenuInput{ParentID: parentMenu.ID, MenuName: "非法路径", MenuType: "BUTTON", Path: path("/bad"), PermissionCode: code("a:b"), Status: 1, Visible: 0}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("button with path error=%v", err)
	}
	btn, err := s.CreateMenu(context.Background(), AuditMetadata{}, MenuInput{ParentID: parentMenu.ID, MenuName: "酒糟定价", MenuType: "BUTTON", PermissionCode: code("grain-settlement:price"), Status: 1, Visible: 1})
	if err != nil || btn.Visible != StatusDisabled || btn.MenuType != "BUTTON" {
		t.Fatalf("create button menu=%+v err=%v", btn, err)
	}

	other := Menu{ID: 99, MenuType: "MENU", PermissionCode: code("material-stats:wood-chips")}
	store.menus[other.ID] = other
	if err := s.AssignRoleMenus(context.Background(), AuditMetadata{}, 2, []int64{btn.ID}); err != nil {
		t.Fatalf("assign menus=%v", err)
	}
	if got := store.roleMenus[2]; !slices.Equal(got, []int64{btn.ID}) {
		t.Fatalf("assigned menus=%v want=[%d]", got, btn.ID)
	}
}

func TestAssignRoleMenusScopeAndDGCustomerAndHierarchy(t *testing.T) {
	store := newMemoryStore()
	strPtr := func(v string) *string { return &v }
	store.roles[2] = Role{ID: 2, RoleName: "自定义", RoleCode: "CUSTOM", Status: 1}
	store.roles[3] = Role{ID: 3, RoleName: "酒糟客户", RoleCode: "DG_CUSTOMER", Status: 1, IsBuiltin: BuiltinYes}
	store.menus[1] = Menu{ID: 1, ParentID: 0, MenuName: "目录", MenuType: "DIR", Path: strPtr("/dir"), PermissionCode: strPtr("dir"), Status: 1, Visible: 1}
	store.menus[2] = Menu{ID: 2, ParentID: 1, MenuName: "外链", MenuType: "LINK", ExternalURL: strPtr("https://example.com"), PermissionCode: strPtr("dir:link"), Status: 1, Visible: 1}
	store.menus[3] = Menu{ID: 3, ParentID: 1, MenuName: "页面", MenuType: "MENU", Path: strPtr("/dir/page"), Component: strPtr("dir/page/index"), PermissionCode: strPtr("dir:page"), Status: 1, Visible: 1}
	store.menus[4] = Menu{ID: 4, ParentID: 3, MenuName: "按钮", MenuType: "BUTTON", PermissionCode: strPtr("dir:page:btn"), Status: 1, Visible: 0}
	store.adminUsers[1] = true
	store.userMenus[10] = []int64{1, 3}
	s, _ := NewService(store)
	ctx := context.Background()

	// DG_CUSTOMER menus are locked.
	if err := s.AssignRoleMenus(ctx, AuditMetadata{ActorID: 1}, 3, []int64{1}); !errors.Is(err, ErrBuiltinProtected) {
		t.Fatalf("DG_CUSTOMER assign menus err=%v, want ErrBuiltinProtected", err)
	}

	// Non-ADMIN cannot assign menus outside its own scope.
	if err := s.AssignRoleMenus(ctx, AuditMetadata{ActorID: 10}, 2, []int64{1, 4}); !errors.Is(err, ErrForbidden) {
		t.Fatalf("non-admin out-of-scope assign err=%v, want ErrForbidden", err)
	}
	if err := s.AssignRoleMenus(ctx, AuditMetadata{ActorID: 10}, 2, []int64{1, 3}); err != nil {
		t.Fatalf("non-admin in-scope assign err=%v", err)
	}

	// ADMIN bypasses userMenus scope check.
	if err := s.AssignRoleMenus(ctx, AuditMetadata{ActorID: 1}, 2, []int64{1, 3, 4}); err != nil {
		t.Fatalf("admin assign err=%v", err)
	}

	// Cannot nest under LINK or convert parent with children to BUTTON/LINK.
	if _, err := s.CreateMenu(ctx, AuditMetadata{ActorID: 1}, MenuInput{ParentID: 2, MenuName: "子页", MenuType: "MENU", Path: strPtr("/dir/sub"), Component: strPtr("dir/sub/index"), PermissionCode: strPtr("dir:sub"), Status: 1, Visible: 1}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("create under LINK err=%v, want ErrInvalidInput", err)
	}
	if _, err := s.UpdateMenu(ctx, AuditMetadata{ActorID: 1}, 3, MenuInput{ParentID: 1, MenuName: "页面", MenuType: "BUTTON", PermissionCode: strPtr("dir:page"), Status: 1, Visible: 0}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("convert menu with children to BUTTON err=%v, want ErrInvalidInput", err)
	}
	if _, err := s.UpdateMenu(ctx, AuditMetadata{ActorID: 1}, 3, MenuInput{ParentID: 1, MenuName: "页面", MenuType: "LINK", ExternalURL: strPtr("https://example.com"), PermissionCode: strPtr("dir:page"), Status: 1, Visible: 1}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("convert menu with children to LINK err=%v, want ErrInvalidInput", err)
	}
}
