import { describe, expect, it } from 'vitest';
import type { CurrentUser } from '@/features/auth/types';
import {
  getAccessibleModules,
  APP_MODULES,
  canOpenPath,
  defaultFavorites,
  resolvePreferences,
  getGroupedAccessibleModules,
} from '@/features/workspace/modules';
import { canAccessModule, hasPermission, hasRole } from '@/services/permissions';

function makeUser(roleCodes: string[]): CurrentUser {
  return {
    appIdentity: 'employee',
    moduleIds: APP_MODULES.filter((m) => roleCodes.includes('ADMIN') || m.domain !== 'grain-intake').map(
      (m) => m.id,
    ),
    id: 1,
    username: 'tester',
    nickname: '测试员',
    avatar: null,
    phone: null,
    email: null,
    dept: { id: 10, deptName: '财务部', deptCode: 'FIN' },
    roles: roleCodes.map((roleCode, index) => ({
      id: index + 1,
      roleName: roleCode,
      roleCode,
    })),
    lastLoginTime: null,
    lastLoginIp: null,
  };
}

describe('services/permissions & workspace modules', () => {
  it('checks operation permissions even for ADMIN', () => {
    const admin = makeUser(['ADMIN']);
    expect(canAccessModule(admin, [], { requiredRoles: ['FINANCE'] })).toBe(true);
    expect(canAccessModule(admin, [], { requiredPermissions: ['grain-intake:trip-edit'] })).toBe(false);
    expect(
      canAccessModule({ ...admin, appIdentity: 'customer' }, ['read'], {
        requiredPermissions: ['read'],
      }),
    ).toBe(false);
    expect(getGroupedAccessibleModules(admin).length).toBe(4);
  });

  it('filters modules by role and permissions', () => {
    const financeUser = makeUser(['FINANCE']);
    const modules = getAccessibleModules(financeUser);
    const domains = new Set(modules.map((m) => m.domain));
    expect(domains.has('finance')).toBe(true);
    expect(domains.has('grain-intake')).toBe(false);
    expect(domains.has('business')).toBe(true);

    const gmUser = makeUser(['GM']);
    expect(defaultFavorites(gmUser).map((m) => m.id)).toContain('finance-approvals');
    expect(defaultFavorites(gmUser).map((m) => m.id)).toContain('grain-settlement-confirm');
    expect(
      resolvePreferences(gmUser, {
        moduleIds: ['grain-settlement-pricing'],
        primaryAction: null,
      }).favorites.map((m) => m.id),
    ).toEqual(['grain-settlement-pricing']);
  });

  it('validates role and permission helpers', () => {
    const storeUser = makeUser(['STORE']);
    expect(hasRole(storeUser, ['STORE', 'GUARD'])).toBe(true);
    expect(hasRole(storeUser, ['FINANCE'])).toBe(false);
    expect(hasPermission(['finance:bill:view'], ['finance:bill:view'])).toBe(true);
    expect(hasPermission(['finance:bill:view'], ['finance:bill:edit'])).toBe(false);
  });

  it('uses one catalog for search, routes, and saved or default favorites', () => {
    const admin = makeUser(['ADMIN']);
    expect(APP_MODULES).toHaveLength(19);
    for (const mod of APP_MODULES) {
      expect(canOpenPath(mod.route.slice(1), [mod.id])).toBe(true);
      expect(canOpenPath(mod.route.slice(1), [])).toBe(false);
      expect(getGroupedAccessibleModules(admin, mod.subtitle)[0]?.modules).toContain(mod);
    }
    expect(canOpenPath('finance/grain-settlement-confirm/123', ['grain-settlement-confirm'])).toBe(
      true,
    );
    expect(canOpenPath('finance/grain-settlement-confirm/123', ['grain-settlement'])).toBe(false);
    expect(getGroupedAccessibleModules(admin, '收款确认')[0]?.modules[0]?.id).toBe(
      'grain-settlement-confirm',
    );
    expect(getGroupedAccessibleModules(admin, '酒糟结算单')[0]?.modules[0]?.id).toBe(
      'grain-settlement-form',
    );
    expect(getGroupedAccessibleModules(admin, '酒糟结算记录')[0]?.modules[0]?.id).toBe(
      'grain-settlement-records',
    );
    expect(getGroupedAccessibleModules(admin, '酒糟定价')[0]?.modules[0]?.id).toBe(
      'grain-settlement-pricing',
    );
    expect(getGroupedAccessibleModules(admin, '出纳与实付流水')[0]?.modules[0]?.id).toBe(
      'finance-cashier',
    );
    expect(getGroupedAccessibleModules(admin, '酒糟统计')[0]?.key).toBe('stats');
    expect(getGroupedAccessibleModules(admin, '不存在')).toEqual([]);
    expect(resolvePreferences(admin, { moduleIds: null, primaryAction: null }).favorites).toHaveLength(
      4,
    );
    expect(resolvePreferences(admin, { moduleIds: [], primaryAction: null }).favorites).toEqual([]);
    expect(
      resolvePreferences(admin, { moduleIds: admin.moduleIds!, primaryAction: null }).favorites,
    ).toHaveLength(8);
    expect(
      resolvePreferences(
        { ...admin, moduleIds: [] },
        { moduleIds: admin.moduleIds!, primaryAction: 'finance-dashboard' },
      ),
    ).toEqual({ favorites: [], primary: undefined });
    expect(getAccessibleModules({ ...admin, appIdentity: 'customer' })).toEqual([]);
  });
});
