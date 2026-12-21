import { formatBadgeCount } from '../notification-badge';

describe('formatBadgeCount', () => {
  it('shows small counts as they are', () => {
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(9)).toBe('9');
    expect(formatBadgeCount(42)).toBe('42');
  });

  it('shows up to 99 exactly, and anything past it as 99+', () => {
    expect(formatBadgeCount(99)).toBe('99');
    expect(formatBadgeCount(100)).toBe('99+');
    expect(formatBadgeCount(1234)).toBe('99+');
  });

  it('passes strings through (bottom-tabs allows a string badge)', () => {
    expect(formatBadgeCount('!')).toBe('!');
  });
});
