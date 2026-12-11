import type { CurrentUser } from '@/features/auth/types';

export interface AccessRequirement {
  requiredRoles?: string[];
  requiredPermissions?: string[];
}

export function hasRole(user: CurrentUser | null, roles?: string[]): boolean {
  if (!roles || roles.length === 0) return true;
  if (!user) return false;
  const userRoles = new Set(user.roles.map((role) => role.roleCode.toUpperCase()));
  if (userRoles.has('ADMIN')) return true;
  return roles.some((role) => userRoles.has(role.toUpperCase()));
}

export function hasPermission(permissions: string[], required?: string[]): boolean {
  if (!required || required.length === 0) return true;
  const owned = new Set(permissions);
  return required.some((code) => owned.has(code));
}

export function canAccessModule(
  user: CurrentUser | null,
  permissions: string[],
  requirement: AccessRequirement,
): boolean {
  if (!user) return false;
  if (user.roles.some((role) => role.roleCode.toUpperCase() === 'ADMIN')) {
    return true;
  }
  return (
    hasRole(user, requirement.requiredRoles) &&
    hasPermission(permissions, requirement.requiredPermissions)
  );
}
