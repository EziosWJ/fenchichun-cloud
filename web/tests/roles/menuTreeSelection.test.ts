import { describe, expect, it } from 'vitest';
import {
  buildSubmitMenuIds,
  computeTreeCheckState,
  normalizeInitialChecked,
  toggleMenuNode,
} from '../../src/features/roles/menuTreeSelection';
import { isRoleOptionConflicting } from '../../src/features/users/roleConflicts';
import type { MenuRecord } from '../../src/types/system';

function makeNode(overrides: Partial<MenuRecord> & Pick<MenuRecord, 'id' | 'menuName' | 'menuType'>): MenuRecord {
  return {
    parentId: 0,
    path: null,
    component: null,
    externalUrl: null,
    icon: null,
    permissionCode: null,
    sortOrder: 1,
    visible: 1,
    status: 1,
    ...overrides,
  };
}

const sampleTree: MenuRecord[] = [
  makeNode({
    id: 1,
    menuName: '原粮入厂',
    menuType: 'DIR',
    children: [
      makeNode({
        id: 10,
        parentId: 1,
        menuName: '流转单',
        menuType: 'MENU',
        children: [
          makeNode({ id: 11, parentId: 10, menuName: '确认卸粮', menuType: 'BUTTON', visible: 0 }),
          makeNode({ id: 12, parentId: 10, menuName: '目测记录', menuType: 'BUTTON', visible: 0 }),
        ],
      }),
      makeNode({
        id: 20,
        parentId: 1,
        menuName: '化验单',
        menuType: 'MENU',
        children: [
          makeNode({ id: 21, parentId: 20, menuName: '化验录入', menuType: 'BUTTON', visible: 0 }),
        ],
      }),
    ],
  }),
  makeNode({
    id: 50,
    menuName: '门卫巡更',
    menuType: 'DIR',
    children: [
      makeNode({ id: 51, parentId: 50, menuName: '巡更打卡', menuType: 'BUTTON', visible: 0 }),
      makeNode({ id: 52, parentId: 50, menuName: '实时监控看板', menuType: 'MENU' }),
    ],
  }),
];

describe('menuTreeSelection', () => {
  it('reopens partially selected directory without expanding all descendants', () => {
    const loaded = normalizeInitialChecked(sampleTree, [1, 10, 50, 51]);
    expect(loaded).toEqual([10, 51]);

    const treeState = computeTreeCheckState(sampleTree, loaded);
    expect(treeState.checked).toEqual([10, 51]);
    expect(treeState.halfChecked).toEqual([1, 50]);

    expect(buildSubmitMenuIds(sampleTree, loaded)).toEqual([1, 10, 50, 51]);
  });

  it('checking MENU keeps child BUTTONs unchecked for read-only page access', () => {
    const next = toggleMenuNode(sampleTree, [], 10, true);
    expect(next).toEqual([10]);
  });

  it('unchecking MENU cascades removal to all child BUTTONs', () => {
    const next = toggleMenuNode(sampleTree, [10, 11, 12], 10, false);
    expect(next).toEqual([]);
  });

  it('checking BUTTON auto-checks parent MENU but not parent DIR or sibling MENU', () => {
    const next = toggleMenuNode(sampleTree, [], 11, true);
    expect(next).toEqual([11, 10]);

    const patrolOnly = toggleMenuNode(sampleTree, [], 51, true);
    expect(patrolOnly).toEqual([51]);
  });

  it('checking/unchecking DIR cascades all descendants', () => {
    const allChecked = toggleMenuNode(sampleTree, [10], 1, true);
    expect(allChecked.sort((a, b) => a - b)).toEqual([10, 11, 12, 20, 21]);
    expect(computeTreeCheckState(sampleTree, allChecked)).toEqual({
      checked: [1, 10, 11, 12, 20, 21],
      halfChecked: [],
    });

    const cleared = toggleMenuNode(sampleTree, allChecked, 1, false);
    expect(cleared).toEqual([]);
  });
});

describe('isRoleOptionConflicting', () => {
  it('enforces DG_CUSTOMER mutex with every other role', () => {
    expect(isRoleOptionConflicting('FINANCE', new Set(['DG_CUSTOMER']))).toBe(true);
    expect(isRoleOptionConflicting('DG_CUSTOMER', new Set(['BIZ_STAFF']))).toBe(true);
    expect(isRoleOptionConflicting('DG_CUSTOMER', new Set(['DG_CUSTOMER']))).toBe(false);
  });

  it('enforces CASHIER mutex with FINANCE and GM while allowing other roles', () => {
    expect(isRoleOptionConflicting('FINANCE', new Set(['CASHIER']))).toBe(true);
    expect(isRoleOptionConflicting('GM', new Set(['CASHIER']))).toBe(true);
    expect(isRoleOptionConflicting('BIZ_STAFF', new Set(['CASHIER']))).toBe(false);
    expect(isRoleOptionConflicting('CASHIER', new Set(['GM']))).toBe(true);
    expect(isRoleOptionConflicting('CASHIER', new Set(['FINANCE']))).toBe(true);
    expect(isRoleOptionConflicting('CASHIER', new Set(['BIZ_STAFF']))).toBe(false);
  });
});
