import { describe, expect, it } from 'vitest';
import { layoutFor } from './layout';

describe('B6 화면 배치', () => {
  it('폭 360 휴대전화, 768 태블릿, 1280 PC', () => {
    expect(layoutFor(360, 16)).toBe('narrow');
    expect(layoutFor(768, 16)).toBe('mid');
    expect(layoutFor(1024, 16)).toBe('mid');
    expect(layoutFor(1280, 16)).toBe('wide');
  });

  it('글꼴 200% 에서는 한 단계 좁은 배치를 쓴다', () => {
    expect(layoutFor(768, 32)).toBe('narrow');
    expect(layoutFor(1280, 32)).toBe('narrow');
    expect(layoutFor(1920, 32)).toBe('mid');
    expect(layoutFor(2560, 32)).toBe('wide');
  });
});
