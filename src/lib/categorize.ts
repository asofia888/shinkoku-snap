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

export interface CategorizeResult {
  /** 勘定科目ID。items と同じ順序・同じ長さ */
  categories: string[];
  /** AIで判定できず、キーワードで判定した件数 */
  failed: number;
}

/**
 * 摘要から勘定科目IDをAIで推定する。
 * 失敗時(API未設定・通信エラー・不正応答など)は、判定できなかった残りを端末内のキーワード判定にし、
 * その件数を failed で返す。例外は投げない。
 */
export async function aiCategorize(items: CategorizeItem[], signal?: AbortSignal): Promise<CategorizeResult> {
  const out: string[] = [];
  try {
    for (let i = 0; i < items.length; i += CHUNK) {
      out.push(...(await callApi(items.slice(i, i + CHUNK), signal)));
    }
  } catch {
    // 残りは下でキーワード判定にする
  }
  const rest = items.slice(out.length);
  return { categories: [...out, ...rest.map((it) => guessCategory(it.description, it.type))], failed: rest.length };
}

/** AIで判定できなかったときに画面に出す案内 */
export const AI_FAILED_HINT =
  'AIの設定(APIキー・モデル)や通信の状態、利用回数の上限が原因のことがあります。';

/** 1件版。失敗時はキーワード判定にし、failed を true にする */
export async function aiCategorizeOne(
  description: string,
  type: TxType,
  signal?: AbortSignal,
): Promise<{ category: string; failed: boolean }> {
  const { categories, failed } = await aiCategorize([{ description, type }], signal);
  return { category: categories[0], failed: failed > 0 };
}
