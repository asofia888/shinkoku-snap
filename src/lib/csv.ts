import { categoryLabel } from '../data/categories';
import { assetLabel, Transaction, TxType } from '../types';

export interface ParsedRow {
  date: string;
  description: string;
  amount: number;
}

export interface ParsedCsv {
  rows: ParsedRow[];
  /** 見出しに入金・出金の列や残高の列がある(銀行明細) */
  bank: boolean;
  /** 金額として選べる列(出金・入金が別の列の明細では空) */
  amountColumns: { index: number; label: string }[];
  /** 金額として読んだ列。見出しから判断できず、行ごとに推測した場合は null */
  amountColumn: number | null;
  /** 日付はあるが金額を読み取れず、取り込まない行の数 */
  skipped: number;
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
  let y: number;
  let mo: number;
  let d: number;
  // 2026/4/1・2026年4月1日・20260401(区切りなし8桁はセル全体が日付の場合のみ)
  const m = cell.match(/(20\d{2})[/\-.年](\d{1,2})[/\-.月](\d{1,2})/) ?? cell.match(/^(20\d{2})(\d{2})(\d{2})$/);
  // 和暦(令和8年4月1日・R8.4.1 など)
  const w = m ? null : cell.match(/(?:^|[^A-Za-z])(?:令和|R)\s*(元|\d{1,2})[/\-.年](\d{1,2})[/\-.月](\d{1,2})/);
  if (m) {
    y = Number(m[1]);
    mo = Number(m[2]);
    d = Number(m[3]);
  } else if (w) {
    y = 2018 + (w[1] === '元' ? 1 : Number(w[1]));
    mo = Number(w[2]);
    d = Number(w[3]);
  } else {
    return null;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseAmountCell(cell: string): number | null {
  const s = cell.replace(/[¥￥,\s"円]/g, '');
  // 0で始まる番号(0012 など)は金額ではない
  if (s === '' || !/^-?\d+(\.\d+)?$/.test(s) || /^-?0\d/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  return Math.round(n);
}

/** 銀行明細で「出金」「入金」が別の列になっている場合の列位置 */
interface SplitColumns {
  out: number;
  in: number;
  /** 金額・摘要として扱わない列(出金・入金・残高) */
  skip: Set<number>;
}

const OUT_HEADER = /出金|支払|引出|払出/;
const IN_HEADER = /入金|預り|預かり|預入|受入/;
// 「入出金」(符号付きの1列)・「支払方法」「入払区分」「お支払日」「入金先」などは金額列ではない
const NOT_AMOUNT_HEADER = /入出金|方法|区分|日|先|内容/;
const BALANCE_HEADER = /残高|現在.{0,4}高/;

// 金額の列の見出し(優先する順)。利用金額と支払総額(手数料込み)があれば利用金額を使う
const AMOUNT_HEADERS = [/利用金額|取引金額|入出金/, /金額/, /利用額|支払額|請求額|総額|代金/];
const NOT_MAIN_AMOUNT = /手数料|外貨|現地|消費税|税額|税率|残高|番号|区分|レート/;
/** 数字が入っていても金額ではない列の見出し */
const NUMBER_HEADER = /番号|コード|回数|件数|残高|手数料|レート|税率|^(no\.?|id|#)$/i;

function detectAmountColumn(cells: string[]): number | null {
  for (const re of AMOUNT_HEADERS) {
    const i = cells.findIndex((c) => re.test(c) && !NOT_MAIN_AMOUNT.test(c));
    if (i >= 0) return i;
  }
  return null;
}

function detectSplitColumns(cells: string[]): SplitColumns | null {
  const find = (re: RegExp) => cells.findIndex((c) => re.test(c) && !NOT_AMOUNT_HEADER.test(c));
  const out = find(OUT_HEADER);
  const inn = find(IN_HEADER);
  if (out < 0 || inn < 0 || out === inn) return null;
  const skip = new Set<number>([out, inn]);
  cells.forEach((c, i) => {
    if (BALANCE_HEADER.test(c)) skip.add(i);
  });
  return { out, in: inn, skip };
}

/**
 * 銀行・カード明細などのCSVから「日付・金額・摘要」を推測して取り込む。
 * 各行について、日付らしいセル → 金額らしいセル → 残りで最長のテキストを摘要とする。
 * 見出し行に「出金」「入金」の列があれば、出金をマイナス・入金をプラスの金額として読む。
 * 見出し行に「利用金額」などの列があれば、その列だけを金額として読む(伝票番号などを金額と読み違えないように)。
 * chosenColumn は画面で選んだ金額の列で、見出しからの判断より優先する。
 */
export function parseCsv(text: string, chosenColumn: number | null = null): ParsedCsv {
  const rows: ParsedRow[] = [];
  let split: SplitColumns | null = null;
  let bank = false;
  let header: string[] = [];
  let amountColumn: number | null = chosenColumn;
  let skipped = 0;
  let dated = 0;
  const numericCells = new Map<number, { count: number; sample: string }>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = splitLine(line);
    const used = new Set<number>(split?.skip);
    let amount: number | null = null;
    let desc = '';

    const dateIdx = cells.findIndex((c, i) => !used.has(i) && parseDateCell(c) !== null);
    if (dateIdx < 0) {
      // 日付のない行は見出し行の候補
      split = detectSplitColumns(cells) ?? split;
      if (split || cells.some((c) => BALANCE_HEADER.test(c))) bank = true;
      const isHeader = cells.length > 1 && cells.every((c) => parseAmountCell(c) === null);
      const col = isHeader ? detectAmountColumn(cells) : null;
      // 明細の途中の「小計金額」などの行を見出しと取り違えないよう、2行目以後は日付の列の見出しがある場合だけにする
      if (isHeader && (cells.some((c) => /日/.test(c)) || (dated === 0 && col !== null))) {
        header = cells;
        if (chosenColumn === null) amountColumn = col;
      }
      continue;
    }
    dated += 1;
    cells.forEach((c, i) => {
      if (parseAmountCell(c) === null || parseDateCell(c) !== null || NUMBER_HEADER.test(header[i] ?? '')) return;
      const n = numericCells.get(i);
      numericCells.set(i, { count: (n?.count ?? 0) + 1, sample: n?.sample ?? c });
    });
    const date = parseDateCell(cells[dateIdx]);
    used.add(dateIdx);
    if (split) {
      const out = parseAmountCell(cells[split.out] ?? '');
      const inn = parseAmountCell(cells[split.in] ?? '');
      const net = Math.abs(inn ?? 0) - Math.abs(out ?? 0);
      if (net !== 0) amount = net;
    } else if (amountColumn !== null) {
      amount = parseAmountCell(cells[amountColumn] ?? '');
      used.add(amountColumn);
    } else {
      cells.forEach((c, i) => {
        if (amount === null && !used.has(i) && parseDateCell(c) === null && !NUMBER_HEADER.test(header[i] ?? '')) {
          const a = parseAmountCell(c);
          if (a !== null) {
            amount = a;
            used.add(i);
          }
        }
      });
    }
    cells.forEach((c, i) => {
      if (used.has(i)) return;
      const t = c.replace(/"/g, '').trim();
      if (!t) return;
      if (/^-?[\d,.\s¥￥円]+$/.test(t)) return;
      if (t.length > desc.length) desc = t;
    });

    if (date && amount !== null) rows.push({ date, description: desc || '取引', amount });
    else skipped += 1;
  }
  const amountColumns = split
    ? []
    : [...numericCells.entries()]
        .filter(([i, n]) => n.count * 2 >= dated || i === amountColumn)
        .sort((a, b) => a[0] - b[0])
        .map(([index, n]) => ({ index, label: `${header[index] || `${index + 1}列目`}(例: ${n.sample})` }));
  return { rows, bank, amountColumns, amountColumn: split ? null : amountColumn, skipped };
}

/**
 * sign: マイナス=支出 / プラス=収入(銀行明細など)
 * expense: すべて支出(クレジットカード明細など)
 * income: すべて収入(売上一覧など)
 */
export type AmountMode = 'sign' | 'expense' | 'income';

export function rowType(r: ParsedRow, mode: AmountMode): TxType {
  return mode === 'income' || (mode === 'sign' && r.amount > 0) ? 'income' : 'expense';
}

/**
 * 金額の扱いの初期値。銀行明細(入出金・残高の列がある)やマイナスが多い明細は符号で収入・支出を分け、
 * それ以外はクレジットカード明細とみなして支出にする(カード明細のマイナスは返品・返金)。
 */
export function defaultAmountMode(csv: ParsedCsv): AmountMode {
  if (csv.bank) return 'sign';
  const negatives = csv.rows.filter((r) => r.amount < 0).length;
  return negatives * 2 >= csv.rows.length ? 'sign' : 'expense';
}

/**
 * 「すべて支出」「すべて収入」のとき、符号が逆の行(カードの返品・返金、売上の取消など)は取り込まずに分ける。
 * 取引の金額はプラスだけなので、返品は元の購入を修正して反映する。
 */
export function splitRefunds(rows: ParsedRow[], mode: AmountMode): { rows: ParsedRow[]; refunds: ParsedRow[] } {
  if (mode === 'sign') return { rows, refunds: [] };
  return { rows: rows.filter((r) => r.amount > 0), refunds: rows.filter((r) => r.amount < 0) };
}

/** 同じ取引かどうかの判定キー(日付・金額・摘要が一致) */
function txKey(date: string, amount: number, description: string): string {
  return `${date}|${Math.abs(amount)}|${description}`;
}

/** 明細の行を見分けるキー。取込時に取引へ記録し、摘要や金額を編集した後の再取込でも同じ行とわかるようにする */
export function rowKey(r: ParsedRow): string {
  return txKey(r.date, r.amount, r.description);
}

/**
 * 登録済みの取引と同じもの(日付・金額・摘要が一致)を除く。二重取込による二重計上を防ぐ。
 * 取込時のキーがある取引はそのキーで比べる。キーのない取引と日付・金額だけが同じ行は、
 * 摘要を編集した取引の可能性があるため similar として知らせる(別の取引のこともあるので除かない)。
 * 件数で突き合わせるので、同じ日に同額の買い物が2回あるような明細は初回は2件とも残る。
 */
export function excludeDuplicates(
  rows: ParsedRow[],
  existing: Transaction[],
): { fresh: ParsedRow[]; duplicates: number; similar: ParsedRow[] } {
  const remaining = new Map<string, number>();
  const unkeyed: { key: string; dateAmount: string }[] = [];
  for (const t of existing) {
    // 源泉徴収を入力した収入は額面で登録されているので、明細の入金額(手取り)と突き合わせる
    // 発生日を直した売上も、明細の日付(入金日)で突き合わせる
    const date = t.paidDate ?? t.date;
    const amount = t.amount - (t.withholding ?? 0);
    const k = t.importKey ?? txKey(date, amount, t.description);
    if (!t.importKey) unkeyed.push({ key: k, dateAmount: txKey(date, amount, '') });
    remaining.set(k, (remaining.get(k) ?? 0) + 1);
  }
  const fresh: ParsedRow[] = [];
  for (const r of rows) {
    const k = rowKey(r);
    const n = remaining.get(k) ?? 0;
    if (n > 0) remaining.set(k, n - 1);
    else fresh.push(r);
  }
  // 完全に一致しなかった、キーのない登録済みの取引
  const left = new Map<string, number>();
  for (const u of unkeyed) {
    const n = remaining.get(u.key) ?? 0;
    if (n <= 0) continue;
    remaining.set(u.key, n - 1);
    left.set(u.dateAmount, (left.get(u.dateAmount) ?? 0) + 1);
  }
  const similar = fresh.filter((r) => {
    const k = txKey(r.date, r.amount, '');
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    return n > 0;
  });
  return { fresh, duplicates: rows.length - fresh.length, similar };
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
  const header = ['日付', '種別', '摘要', '金額', '源泉徴収税額', '勘定科目', '状態', '事業按分(%)', '減価償却', 'メモ', '入金日'];
  const lines = transactions.map((t) =>
    [
      t.date,
      t.type === 'income' ? '収入' : '支出',
      `"${t.description.replace(/"/g, '""')}"`,
      t.amount,
      t.withholding ?? '',
      categoryLabel(t.category),
      STATUS_LABEL[t.status] ?? t.status,
      t.type === 'expense' ? t.businessRatio : 100,
      t.asset ? assetLabel(t.asset) : '',
      `"${(t.memo ?? '').replace(/"/g, '""')}"`,
      t.paidDate ?? '',
    ].join(','),
  );
  // BOM付きでExcelの文字化けを防ぐ
  return '\ufeff' + [header.join(','), ...lines].join('\r\n');
}

/** iPhone・iPad(iPadOS の Safari は Mac として名乗るためタッチ対応で判定) */
function isIOS(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * ファイルとして保存する。保存(iOSでは共有)を最後まで行えば true、共有をキャンセル・失敗したら false。
 * リンクからのダウンロードは結果がわからないため、開始できれば true とする
 */
export async function downloadText(filename: string, text: string, mime = 'text/csv'): Promise<boolean> {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  // iOS(特にホーム画面に追加したアプリ)ではダウンロードリンクが動かないことがあるため、共有シートから「ファイルに保存」してもらう
  const file = new File([blob], filename, { type: blob.type });
  if (isIOS() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return true;
    } catch {
      return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // すぐに解放するとダウンロードが始まる前に失敗するブラウザがあるため、少し待ってから解放する
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
