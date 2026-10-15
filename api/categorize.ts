import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI, Type } from '@google/genai';
import { CATEGORIES, guessCategory } from '../src/data/categories';
import type { TxType } from '../src/types';

// このファイルは Vercel のサーバーレス関数(/api/categorize)として動きます。
// GEMINI_API_KEY はここ(サーバー側の環境変数)にだけ存在し、
// ブラウザに配信されるコードには一切含まれません。

// ── 乱用・コスト対策の上限 ───────────────────────────────
const MAX_ITEMS = 100; // 1リクエストあたりの最大件数
const MAX_DESC_LEN = 200; // 摘要1件あたりの最大文字数
const MODEL = 'gemini-2.5-flash-lite'; // 安価・高速・無料枠あり。変更可
const RATE_LIMIT = 20; // 1分あたり・IPアドレスあたりの最大リクエスト数(CSV取込500件=10回)
const RATE_WINDOW_MS = 60_000;

// 簡易レート制限。サーバーレス関数のインスタンスごとのメモリで数えるため完全ではない
// (インスタンスが複数・再起動でリセット)。確実に制限するには Vercel Firewall のレート制限ルールを使う。
const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string, now = Date.now()): boolean {
  if (hits.size > 10_000) {
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }
  const h = hits.get(ip);
  if (!h || h.resetAt <= now) {
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  h.count += 1;
  return h.count > RATE_LIMIT;
}

function clientIp(req: VercelRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || req.socket?.remoteAddress || 'unknown';
}

const ALL_IDS = CATEGORIES.map((c) => c.id);
const ID_TO_TYPE = new Map(CATEGORIES.map((c) => [c.id, c.type] as const));

// 構造化出力(Structured Output)用スキーマ。category は既知IDのみに制約する。
const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { category: { type: Type.STRING, enum: ALL_IDS } },
        required: ['category'],
      },
    },
  },
  required: ['results'],
};

/** プロンプトに渡す科目一覧(id・名称・キーワード) */
function categoryGuide(): string {
  const fmt = (type: TxType) =>
    CATEGORIES.filter((c) => c.type === type)
      .map((c) => `- ${c.id}: ${c.label}${c.keywords.length ? `（例: ${c.keywords.slice(0, 8).join('、')}）` : ''}`)
      .join('\n');
  return `【収入の科目】\n${fmt('income')}\n\n【経費の科目】\n${fmt('expense')}`;
}

interface InItem {
  description: string;
  type: TxType;
}

function parseItems(body: unknown): InItem[] | null {
  // Vercel は Content-Type: application/json を自動でパースして req.body に入れる
  const raw = typeof body === 'object' && body !== null ? (body as { items?: unknown }).items : undefined;
  if (!Array.isArray(raw)) return null;
  return raw.map((r) => {
    const o = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
    return {
      type: o.type === 'income' ? 'income' : 'expense',
      description: typeof o.description === 'string' ? o.description.slice(0, MAX_DESC_LEN) : '',
    };
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: 'server_not_configured' });
  }
  if (rateLimited(clientIp(req))) {
    res.setHeader('Retry-After', String(RATE_WINDOW_MS / 1000));
    return res.status(429).json({ error: 'rate_limited' });
  }

  const items = parseItems(req.body);
  if (!items) return res.status(400).json({ error: 'invalid_body' });
  if (items.length === 0) return res.status(200).json({ results: [] });
  if (items.length > MAX_ITEMS) return res.status(413).json({ error: 'too_many_items', max: MAX_ITEMS });

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const list = items
      .map((it, i) => `${i + 1}. [${it.type === 'income' ? '収入' : '経費'}] ${it.description || '（摘要なし）'}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: MODEL,
      contents:
        `次の${items.length}件の取引を、一覧の科目IDで分類してください。` +
        `results は入力と同じ順序・同じ件数で返してください。\n\n${list}`,
      config: {
        temperature: 0, // 分類タスクなので決定的に
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        systemInstruction:
          '日本の個人事業主向けの会計アシスタントです。各取引の摘要から、最も適切な勘定科目IDを1つ選びます。' +
          '収入の取引には収入の科目を、経費の取引には経費の科目を選んでください。' +
          '判断に迷う場合は、収入なら sales、経費なら misc を選びます。\n\n' +
          categoryGuide(),
      },
    });

    const parsed = JSON.parse(response.text ?? '') as { results?: { category?: unknown }[] };
    const results = parsed.results;
    if (!Array.isArray(results) || results.length !== items.length) {
      return res.status(502).json({ error: 'bad_ai_response' });
    }

    // 型(収入/経費)に合わない結果はローカル判定で補正してから返す
    const out = results.map((r, i) => {
      const cat = typeof r?.category === 'string' ? r.category : '';
      if (ID_TO_TYPE.get(cat) === items[i].type) return { category: cat };
      return { category: guessCategory(items[i].description, items[i].type) };
    });
    return res.status(200).json({ results: out });
  } catch (err) {
    // APIキー不正・レート制限・障害・パース失敗など。フロント側がキーワード判定にフォールバックする。
    console.error('categorize error:', err);
    return res.status(502).json({ error: 'ai_unavailable' });
  }
}
