import type { BackupStatus, State } from '../store';
import { downloadText } from './csv';

/** 前回のバックアップからこの日数がたち、その後に変更があれば書き出しを促す */
export const BACKUP_REMIND_DAYS = 14;

const DAY = 86_400_000;

/** バックアップを書き出す。共有をキャンセルした場合などは false(バックアップ済みとして記録しないこと) */
export function downloadBackup(state: State): Promise<boolean> {
  return downloadText(
    `shinkoku-snap-backup-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2),
    'application/json',
  );
}

/**
 * バックアップを促すメッセージ。不要なら null。
 * - 取引があるのに一度もバックアップしていない
 * - 前回のバックアップから BACKUP_REMIND_DAYS 日以上たち、その後に取引・設定を変更している
 */
export function backupReminder(backup: BackupStatus, hasData: boolean, now = Date.now()): string | null {
  if (!hasData) return null;
  if (backup.lastBackupAt === null) return 'まだバックアップを取っていません';
  const days = Math.floor((now - backup.lastBackupAt) / DAY);
  const changed = backup.lastChangeAt !== null && backup.lastChangeAt > backup.lastBackupAt;
  if (changed && days >= BACKUP_REMIND_DAYS) return `前回のバックアップから${days}日たっています`;
  return null;
}
