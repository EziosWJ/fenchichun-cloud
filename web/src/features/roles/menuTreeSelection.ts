import type { MenuRecord } from '../../types/system';

interface MenuIndex {
  byId: Map<number, MenuRecord>;
  parentById: Map<number, number>;
  dirIdsWithChildren: Set<number>;
  descendantsById: Map<number, number[]>;
}

function buildMenuIndex(menus: MenuRecord[]): MenuIndex {
  const byId = new Map<number, MenuRecord>();
  const parentById = new Map<number, number>();
  const dirIdsWithChildren = new Set<number>();
  const descendantsById = new Map<number, number[]>();

  const collect = (node: MenuRecord, parentId: number): number[] => {
    byId.set(node.id, node);
    parentById.set(node.id, parentId);
    const descendants: number[] = [];
    if (node.children?.length) {
      if (node.menuType === 'DIR') {
        dirIdsWithChildren.add(node.id);
      }
      for (const child of node.children) {
        descendants.push(child.id, ...collect(child, node.id));
      }
    }
    descendantsById.set(node.id, descendants);
    return descendants;
  };

  for (const root of menus) {
    collect(root, 0);
  }
  return { byId, parentById, dirIdsWithChildren, descendantsById };
}

/** Strips parent DIR IDs on load so partially granted directories never expand into full selection. */
export function normalizeInitialChecked(menus: MenuRecord[], rawMenuIds: number[]): number[] {
  const { byId, dirIdsWithChildren } = buildMenuIndex(menus);
  const result = new Set<number>();
  for (const id of rawMenuIds) {
    if (!byId.has(id) || dirIdsWithChildren.has(id)) continue;
    result.add(id);
  }
  return [...result];
}

/** Computes checked and halfChecked keys for Ant Design Tree checkStrictly mode. */
export function computeTreeCheckState(
  menus: MenuRecord[],
  selectedIds: number[],
): { checked: number[]; halfChecked: number[] } {
  const { dirIdsWithChildren, descendantsById } = buildMenuIndex(menus);
  const selected = new Set(selectedIds);
  const checked = new Set<number>();
  const halfChecked = new Set<number>();

  const walk = (nodes: MenuRecord[]) => {
    for (const node of nodes) {
      if (dirIdsWithChildren.has(node.id)) {
        const assignable = (descendantsById.get(node.id) ?? []).filter(
          (id) => !dirIdsWithChildren.has(id),
        );
        const count = assignable.filter((id) => selected.has(id)).length;
        if (assignable.length > 0 && count === assignable.length) {
          checked.add(node.id);
        } else if (count > 0) {
          halfChecked.add(node.id);
        }
      } else if (selected.has(node.id)) {
        checked.add(node.id);
      }
      if (node.children?.length) {
        walk(node.children);
      }
    }
  };
  walk(menus);
  return { checked: [...checked], halfChecked: [...halfChecked] };
}

/** Toggles a DIR (cascades all descendants), MENU/LINK (checks only self; unchecks self + child BUTTONs), or BUTTON (auto-checks parent MENU). */
export function toggleMenuNode(
  menus: MenuRecord[],
  currentChecked: number[],
  targetId: number,
  checked: boolean,
): number[] {
  const { byId, parentById, dirIdsWithChildren, descendantsById } = buildMenuIndex(menus);
  const target = byId.get(targetId);
  if (!target) return currentChecked;

  const next = new Set(currentChecked.filter((id) => !dirIdsWithChildren.has(id)));

  if (dirIdsWithChildren.has(targetId)) {
    const assignable = (descendantsById.get(targetId) ?? []).filter(
      (id) => !dirIdsWithChildren.has(id),
    );
    for (const id of assignable) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    return [...next];
  }

  if (checked) {
    next.add(targetId);
    if (target.menuType === 'BUTTON') {
      const parentId = parentById.get(targetId);
      const parent = parentId ? byId.get(parentId) : undefined;
      if (parent && parent.menuType === 'MENU') {
        next.add(parent.id);
      }
    }
  } else {
    next.delete(targetId);
    for (const descId of descendantsById.get(targetId) ?? []) {
      next.delete(descId);
    }
  }
  return [...next];
}

/** Collects selected node IDs together with every ancestor directory required to build the menu tree. */
export function buildSubmitMenuIds(menus: MenuRecord[], checkedIds: number[]): number[] {
  const { byId, parentById } = buildMenuIndex(menus);
  const result = new Set<number>();
  for (const id of checkedIds) {
    if (!byId.has(id)) continue;
    result.add(id);
    let parentId = parentById.get(id) ?? 0;
    while (parentId !== 0) {
      result.add(parentId);
      parentId = parentById.get(parentId) ?? 0;
    }
  }
  return [...result].sort((a, b) => a - b);
}
