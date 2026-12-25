import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiCategorize, aiCategorizeOne } from './categorize';

const items = (n: number) => Array.from({ length: n }, () => ({ description: '東京ガス', type: 'expense' as const }));
const ok = (n: number) => new Response(JSON.stringify({ results: Array(n).fill({ category: 'books' }) }));

describe('aiCategorize', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('AIの判定を返す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(2)));
    expect(await aiCategorize(items(2))).toEqual({ categories: ['books', 'books'], failed: 0 });
  });

  it('失敗したらキーワードで判定し、件数を返す', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 502 })));
    expect(await aiCategorize(items(2))).toEqual({ categories: ['utilities', 'utilities'], failed: 2 });
    expect(await aiCategorizeOne('東京ガス', 'expense')).toEqual({ category: 'utilities', failed: true });
  });

  it('途中で失敗したら、判定できた分は残し、残りだけキーワードで判定する', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(ok(50)).mockRejectedValueOnce(new Error('offline')));
    const r = await aiCategorize(items(60));
    expect(r.failed).toBe(10);
    expect(r.categories).toHaveLength(60);
    expect(r.categories[49]).toBe('books');
    expect(r.categories[50]).toBe('utilities');
  });
});
