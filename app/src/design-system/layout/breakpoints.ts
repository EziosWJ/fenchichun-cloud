import { useWindowDimensions } from 'react-native';

/**
 * 项目唯一响应式断点定义（逻辑 dp/pt）
 * Compact:  < 600
 * Medium:   600–839
 * Expanded: >= 840
 */
export const BREAKPOINTS = {
  medium: 600,
  expanded: 840,
} as const;

export type Breakpoint = 'compact' | 'medium' | 'expanded';

export function getBreakpoint(width: number): Breakpoint {
  if (width >= BREAKPOINTS.expanded) return 'expanded';
  if (width >= BREAKPOINTS.medium) return 'medium';
  return 'compact';
}

export function getHorizontalPaddingClass(breakpoint: Breakpoint): 'px-4' | 'px-6' | 'px-8' {
  switch (breakpoint) {
    case 'expanded':
      return 'px-8';
    case 'medium':
      return 'px-6';
    default:
      return 'px-4';
  }
}

export function useBreakpoint() {
  const { width, height } = useWindowDimensions();
  const breakpoint = getBreakpoint(width);

  return {
    width,
    height,
    breakpoint,
    isCompact: breakpoint === 'compact',
    isMedium: breakpoint === 'medium',
    isExpanded: breakpoint === 'expanded',
    horizontalPaddingClass: getHorizontalPaddingClass(breakpoint),
  };
}
