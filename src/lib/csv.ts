import { categoryLabel } from '../data/categories';
import { Transaction } from '../types';

export interface ParsedRow {
  date: string;
  description: string;
  amount: number;
}

/** カンマ区切り(ダブルクォート対応)で1行を分割する */
function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseDateCell(cell: string): string | null {
  const m = cell.match(/(20\d{2})[/\-.年](\d{1,2})[/\-.月](\d{1,2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseAmountCell(cell: string): number | null {
  const s = cell.replace(/[¥￥,\s"円]/g, '');
  if (s === '' || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  return Math.round(n);
}

/**
 * 銀行・カード明細などのCSVから「日付・金額・摘要」を推測して取り込む。
 * 各行について、日付らしいセル → 金額らしいセル → 残りで最長のテキストを摘要とする。
 */
export function parseCsv(text: string): ParsedRow[] {
  const rows: ParsedRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = splitLine(line);
    const used = new Set<number>();
    let date: string | null = null;
    let amount: number | null = null;
    let desc = '';

    cells.forEach((c, i) => {
      if (date === null) {
        const d = parseDateCell(c);
        if (d) {
          date = d;
          used.add(i);
        }
      }
    });
    cells.forEach((c, i) => {
      if (amount === null && !used.has(i)) {
        const a = parseAmountCell(c);
        if (a !== null) {
          amount = a;
          used.add(i);
        }
      }
    });
    cells.forEach((c, i) => {
      if (used.has(i)) return;
      const t = c.replace(/"/g, '').trim();
      if (!t) return;
      if (/^-?[\d,.\s¥￥円]+$/.test(t)) return;
      if (t.length > desc.length) desc = t;
    });

    if (date && amount !== null) rows.push({ date, description: desc || '取引', amount });
  }
  return rows;
}

/** UTF-8 → 失敗したら Shift_JIS で読む(国内銀行CSV対応) */
export async function readFileText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('shift_jis').decode(buf);
  }
}

const STATUS_LABEL: Record<string, string> = { pending: '未仕分け', business: '計上', private: '対象外' };

export function transactionsToCsv(transactions: Transaction[]): string {
  const header = ['日付', '種別', '摘要', '金額', '勘定科目', '状態', '事業按分(%)', 'メモ'];
  const lines = transactions.map((t) =>
    [
      t.date,
      t.type === 'income' ? '収入' : '支出',
      `"${t.description.replace(/"/g, '""')}"`,
      t.amount,
      categoryLabel(t.category),
      STATUS_LABEL[t.status] ?? t.status,
      t.type === 'expense' ? t.businessRatio : 100,
      `"${(t.memo ?? '').replace(/"/g, '""')}"`,
    ].join(','),
  );
  // BOM付きでExcelの文字化けを防ぐ
  return '\ufeff' + [header.join(','), ...lines].join('\r\n');
}

export function downloadText(filename: string, text: string, mime = 'text/csv'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
