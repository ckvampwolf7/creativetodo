import { describe, expect, it } from 'vitest';
import { parseBlocks } from './Markdown';

describe('문서 마크다운', () => {
  it('제목·목록·문단을 나눈다', () => {
    const b = parseBlocks('# 목표\n- 출시\n- 홍보\n\n1. 조사\n2. 설계\n문단 첫 줄\n둘째 줄');
    expect(b.map((x) => x.kind)).toEqual(['h', 'ul', 'ol', 'p']);
    expect(b[1]).toEqual({ kind: 'ul', items: ['출시', '홍보'] });
    expect(b[3]).toEqual({ kind: 'p', lines: ['문단 첫 줄', '둘째 줄'] });
  });
});
