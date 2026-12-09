import { describe, expect, it } from 'vitest';
import type { CurrentUser } from '@/features/auth/types';
import {
  getAccessibleModules,
  getFeaturedWorkspaceModules,
  getGroupedAccessibleModules,
} from '@/features/workspace/modules';
import { canAccessModule, hasPermission, hasRole, isOutboundOnlyUser } from '@/services/permissions';

function makeUser(roleCodes: string[]): CurrentUser {
  return {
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
  it('grants ADMIN full access', () => {
    const admin = makeUser(['ADMIN']);
    expect(canAccessModule(admin, [], { requiredRoles: ['FINANCE'] })).toBe(true);
    expect(getGroupedAccessibleModules(admin, []).length).toBe(3);
  });

  it('filters modules by role and permissions', () => {
    const financeUser = makeUser(['FINANCE']);
    const modules = getAccessibleModules(financeUser, []);
    const domains = new Set(modules.map((m) => m.domain));
    expect(domains.has('finance')).toBe(true);
    expect(domains.has('grain-intake')).toBe(false);
    expect(domains.has('business')).toBe(true);
  });

  it('validates role and permission helpers', () => {
    const storeUser = makeUser(['STORE']);
    expect(hasRole(storeUser, ['STORE', 'GUARD'])).toBe(true);
    expect(hasRole(storeUser, ['FINANCE'])).toBe(false);
    expect(hasPermission(['finance:bill:view'], ['finance:bill:view'])).toBe(true);
    expect(hasPermission(['finance:bill:view'], ['finance:bill:edit'])).toBe(false);
  });

  it('detects pure GRAIN_OUT users and module visibility', () => {
    const driver = makeUser(['GRAIN_OUT']);
    const driverAdmin = makeUser(['GRAIN_OUT', 'ADMIN']);
    const finance = makeUser(['FINANCE']);

    expect(isOutboundOnlyUser(driver)).toBe(true);
    expect(isOutboundOnlyUser(driverAdmin)).toBe(false);
    expect(isOutboundOnlyUser(finance)).toBe(false);
    expect(isOutboundOnlyUser(null)).toBe(false);

    const driverModuleIds = getAccessibleModules(driver, []).map((m) => m.id);
    expect(driverModuleIds).toContain('grain-outbound-weigh');
    expect(driverModuleIds).not.toContain('finance-distiller-grains');

    const financeModuleIds = getAccessibleModules(finance, []).map((m) => m.id);
    expect(financeModuleIds).toContain('finance-distiller-grains');
    expect(financeModuleIds).not.toContain('grain-outbound-weigh');

    const financeGroups = getGroupedAccessibleModules(finance, []);
    const businessGroup = financeGroups.find((group) => group.key === 'business');
    const financeGroup = financeGroups.find((group) => group.key === 'finance');
    expect(financeGroup?.modules.map((m) => m.id)).toContain('finance-distiller-grains');
    expect(businessGroup?.modules.map((m) => m.id)).not.toContain('finance-distiller-grains');
  });

  it('keeps workspace featured cards contiguous by business domain', () => {
    const admin = makeUser(['ADMIN']);
    const featured = getFeaturedWorkspaceModules(admin, []);
    const domainOrder = ['finance', 'grain-intake', 'business'];
    const domains = featured.map((m) => m.domain);
    expect(domains).toEqual(
      [...domains].sort((a, b) => domainOrder.indexOf(a) - domainOrder.indexOf(b)),
    );
    const businessStart = domains.indexOf('business');
    expect(featured.slice(businessStart).every((m) => m.domain === 'business')).toBe(true);
    const financeBlock = featured.filter((m) => m.domain === 'finance');
    expect(financeBlock.map((m) => m.id)).toContain('finance-distiller-grains');
    expect(featured.filter((m) => m.domain === 'business').map((m) => m.id)).not.toContain(
      'finance-distiller-grains',
    );
  });
});
