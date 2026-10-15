import { guessCategory } from '../data/categories';
import { TxType } from '../types';

export interface CategorizeItem {
  description: string;
  type: TxType;
}

// サーバー側の上限(MAX_ITEMS=100)に収まるよう分割して送る
const CHUNK = 50;

async function callApi(items: CategorizeItem[], signal?: AbortSignal): Promise<string[]> {
  const res = await fetch('/api/categorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
    signal,
  });
  if (!res.ok) throw new Error(`categorize: ${res.status}`);
  const data: unknown = await res.json();
  const results = (data as { results?: unknown }).results;
  if (!Array.isArray(results) || results.length !== items.length) throw new Error('categorize: bad shape');
  return items.map((it, i) => {
    const c = (results[i] as { category?: unknown })?.category;
    return typeof c === 'string' && c ? c : guessCategory(it.description, it.type);
  });
}

/**
 * 摘要から勘定科目IDをAIで推定する。
 * - 戻り値は items と同じ順序・同じ長さ。
 * - 失敗時(API未設定・通信エラー・不正応答など)は端末内のキーワード判定にフォールバックし、例外は投げない。
 */
export async function aiCategorize(items: CategorizeItem[], signal?: AbortSignal): Promise<string[]> {
  if (items.length === 0) return [];
  try {
    const out: string[] = [];
    for (let i = 0; i < items.length; i += CHUNK) {
      out.push(...(await callApi(items.slice(i, i + CHUNK), signal)));
    }
    return out;
  } catch {
    return items.map((it) => guessCategory(it.description, it.type));
  }
}

/** 1件版。失敗時はキーワード判定にフォールバックする。 */
export async function aiCategorizeOne(description: string, type: TxType, signal?: AbortSignal): Promise<string> {
  const [cat] = await aiCategorize([{ description, type }], signal);
  return cat ?? guessCategory(description, type);
}
