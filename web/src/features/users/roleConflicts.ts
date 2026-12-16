/** Returns true if candidateCode conflicts with already selected role codes. */
export function isRoleOptionConflicting(
  candidateCode: string,
  selectedRoleCodes: ReadonlySet<string>,
): boolean {
  if (selectedRoleCodes.size === 0 || selectedRoleCodes.has(candidateCode)) {
    return false;
  }
  if (selectedRoleCodes.has('DG_CUSTOMER')) {
    return candidateCode !== 'DG_CUSTOMER';
  }
  if (candidateCode === 'DG_CUSTOMER') {
    return selectedRoleCodes.size > 0;
  }
  if (candidateCode === 'CASHIER') {
    return selectedRoleCodes.has('FINANCE') || selectedRoleCodes.has('GM');
  }
  if (candidateCode === 'FINANCE' || candidateCode === 'GM') {
    return selectedRoleCodes.has('CASHIER');
  }
  return false;
}
