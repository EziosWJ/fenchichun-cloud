import { describe, expect, it } from 'vitest';
import { getFieldBoxClass } from '@/components/ui/fieldStyles';
import {
  findFirstErrorOffset,
  resolveBackGuardAction,
  resolveInitialSectionExpanded,
} from '@/components/shared/formUtils';

describe('secondary UI foundation helpers', () => {
  describe('getFieldBoxClass', () => {
    it('uses filled surface-secondary slot with transparent border by default', () => {
      const cls = getFieldBoxClass();
      expect(cls).toContain('bg-surface-secondary');
      expect(cls).toContain('border-transparent');
      expect(cls).toContain('min-h-[48px]');
    });

    it('highlights brand border on focus and danger border on error', () => {
      expect(getFieldBoxClass({ focused: true })).toContain('border-brand');
      expect(getFieldBoxClass({ focused: true })).toContain('bg-surface');
      expect(getFieldBoxClass({ error: true, focused: true })).toContain('border-danger');
    });

    it('supports hero height and outlined appearance', () => {
      const hero = getFieldBoxClass({ minHeight: 'hero' });
      expect(hero).toContain('min-h-[58px]');

      const outlined = getFieldBoxClass({ appearance: 'outlined' });
      expect(outlined).toContain('border-border');
      expect(outlined).toContain('bg-surface');
    });
  });

  describe('resolveInitialSectionExpanded', () => {
    it('always expands non-collapsible sections', () => {
      expect(resolveInitialSectionExpanded({ collapsible: false })).toBe(true);
    });

    it('keeps optional section collapsed by default when empty and error-free', () => {
      expect(resolveInitialSectionExpanded({ collapsible: true })).toBe(false);
    });

    it('auto-expands collapsible sections when populated or containing errors', () => {
      expect(resolveInitialSectionExpanded({ collapsible: true, hasValue: true })).toBe(true);
      expect(resolveInitialSectionExpanded({ collapsible: true, hasError: true })).toBe(true);
    });
  });

  describe('findFirstErrorOffset', () => {
    it('returns the smallest vertical offset with safe top padding', () => {
      const offsets = { company: 40, amount: 220, purpose: 320 };
      expect(findFirstErrorOffset(offsets, ['purpose', 'amount'])).toBe(204);
      expect(findFirstErrorOffset(offsets, ['company'])).toBe(24);
    });

    it('clamps to 0 and returns null when no error keys have recorded offsets', () => {
      expect(findFirstErrorOffset({ plate: 8 }, ['plate'], 16)).toBe(0);
      expect(findFirstErrorOffset({ plate: 100 }, ['unknown'])).toBeNull();
    });
  });

  describe('resolveBackGuardAction', () => {
    it('leaves directly when clean and confirms when dirty or busy', () => {
      expect(resolveBackGuardAction(false)).toBe('leave');
      expect(resolveBackGuardAction(true)).toBe('confirm');
      expect(resolveBackGuardAction(false, true)).toBe('confirm');
    });
  });
});
