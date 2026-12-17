export interface LoginInput {
  username: string;
  password: string;
}

export interface ChangePasswordInput {
  oldPassword: string;
  newPassword: string;
}

export interface LoginResult {
  tokenName: string;
  tokenValue: string;
  expiresIn: number;
}

export interface CurrentUserDept {
  id: number;
  deptName: string;
  deptCode: string;
}

export interface CurrentUserRole {
  id: number;
  roleName: string;
  roleCode: string;
}

export interface CurrentUser {
  appIdentity?: 'employee' | 'customer' | 'restricted';
  customerParty?: string;
  customerName?: string;
  moduleIds?: string[];
  id: number;
  username: string;
  nickname: string;
  avatar: string | null;
  phone: string | null;
  email: string | null;
  dept: CurrentUserDept | null;
  roles: CurrentUserRole[];
  lastLoginTime: string | null;
  lastLoginIp: string | null;
}

export interface CurrentUserMenu {
  id: number;
  parentId: number;
  menuName: string;
  menuType: string;
  path: string;
  component: string | null;
  externalUrl: string | null;
  icon: string | null;
  permissionCode: string | null;
  sortOrder: number;
  visible: number;
  children: CurrentUserMenu[];
}

export interface AuthSessionSnapshot {
  tokenName: string;
  tokenValue: string;
  expiresIn: number;
  expiresAt: number;
  serverUrl?: string;
}
