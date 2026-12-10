import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

export interface AppSettings {
  bot_token: string;
  api_id: string;
  api_hash: string;
  admin_id: string;
  welcome_message: string;
  force_subscribe_message: string;
  private_welcome_message: string;
  admin_password_hash: string;
}

export interface GroupRecord {
  chat_id: string;
  title: string;
  type: string;
  member_count: number;
  is_active: number;
  added_at: string;
  updated_at: string;
}

export interface SubscriberRecord {
  user_id: string;
  first_name: string;
  last_name: string;
  username: string;
  subscribed_at: string;
  last_active_at: string;
}

export interface PendingMemberRecord {
  user_id: string;
  first_name: string;
  last_name: string;
  username: string;
  group_id: string;
  group_title: string;
  first_seen_at: string;
  last_seen_at: string;
}

export interface BroadcastRecord {
  id: number;
  message: string;
  image_url: string;
  total_groups: number;
  success_count: number;
  failed_count: number;
  created_at: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  bot_token: '',
  api_id: '',
  api_hash: '',
  admin_id: '',
  welcome_message:
    'أهلاً بك يا {name} في مجموعتنا! نتمنى لك وقتاً مفيداً وممتعاً معنا.',
  force_subscribe_message:
    'عذراً {name}، يجب عليك تفعيل حسابك عبر خاص البوت أولاً لتتمكن من إرسال الرسائل في المجموعة.',
  private_welcome_message:
    'مرحباً بك يا {name}!\nتم تفعيل حسابك بنجاح، يمكنك الآن المشاركة والكتابة في جميع المجموعات بشكل طبيعي.\nإذا كان لديك أي استفسار يمكنك إرسال رسالتك هنا وسيتواصل معك المشرف مباشرة.',
  admin_password_hash: '',
};

let db: Database | null = null;
let dbFilePath = '';
let persistTimer: NodeJS.Timeout | null = null;

function resolveDataDir(): string {
  const customDir = process.env.DATA_DIR?.trim();
  if (customDir) {
    return path.resolve(customDir);
  }
  return path.resolve(process.cwd(), 'data');
}

function persistImmediate(): void {
  if (!db || !dbFilePath) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  const tmpPath = `${dbFilePath}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, dbFilePath);
}

function schedulePersist(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      persistImmediate();
    } catch (err) {
      console.error('Failed to persist SQLite database:', err);
    }
  }, 50);
}

function ensureDb(): Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

function queryAll<T>(sql: string, params: SqlValue[] = []): T[] {
  const database = ensureDb();
  const stmt = database.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params);
    }
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

function queryOne<T>(sql: string, params: SqlValue[] = []): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function execute(sql: string, params: SqlValue[] = [], immediate = false): void {
  const database = ensureDb();
  database.run(sql, params);
  if (immediate) {
    persistImmediate();
  } else {
    schedulePersist();
  }
}

export async function initDatabase(): Promise<void> {
  if (db) return;

  const dataDir = resolveDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  dbFilePath = path.join(dataDir, 'bot_system.sqlite');

  const wasmDir = path.resolve(process.cwd(), 'node_modules/sql.js/dist');
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(wasmDir, file),
  });

  if (fs.existsSync(dbFilePath)) {
    const fileBuffer = fs.readFileSync(dbFilePath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS groups (
      chat_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'group',
      member_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      added_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscribers (
      user_id TEXT PRIMARY KEY,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL DEFAULT '',
      subscribed_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_members (
      user_id TEXT PRIMARY KEY,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL DEFAULT '',
      group_id TEXT NOT NULL DEFAULT '',
      group_title TEXT NOT NULL DEFAULT '',
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS broadcasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      total_groups INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      admin_msg_id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Migrate legacy dual-bot setting keys if upgrading an existing database
  const legacyToken = queryOne<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    ['bot1_token'],
  );
  const legacyPrivateMsg = queryOne<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    ['bot2_welcome_message'],
  );

  const envSeed: Partial<AppSettings> = {
    bot_token:
      process.env.BOT_TOKEN?.trim() ||
      process.env.BOT1_TOKEN?.trim() ||
      legacyToken?.value?.trim() ||
      '',
    api_id: process.env.API_ID?.trim() || '',
    api_hash: process.env.API_HASH?.trim() || '',
    admin_id: process.env.ADMIN_ID?.trim() || '',
    private_welcome_message: legacyPrivateMsg?.value?.trim() || '',
  };

  for (const [key, defaultValue] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = queryOne<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      [key],
    );
    if (!existing) {
      const envValue = envSeed[key as keyof AppSettings];
      const initialValue =
        envValue && envValue.length > 0 ? envValue : defaultValue;
      db.run('INSERT INTO settings (key, value) VALUES (?, ?)', [
        key,
        initialValue,
      ]);
    } else if (
      (!existing.value || existing.value.length === 0) &&
      envSeed[key as keyof AppSettings]
    ) {
      db.run('UPDATE settings SET value = ? WHERE key = ?', [
        envSeed[key as keyof AppSettings] as string,
        key,
      ]);
    }
  }

  persistImmediate();
}

export function getSetting(key: keyof AppSettings): string {
  const row = queryOne<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    [key],
  );
  return row ? row.value : DEFAULT_SETTINGS[key];
}

export function getSettings(): AppSettings {
  const rows = queryAll<{ key: string; value: string }>(
    'SELECT key, value FROM settings',
  );
  const result: AppSettings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key in result) {
      (result as unknown as Record<string, string>)[row.key] = row.value;
    }
  }
  return result;
}

export function updateSettings(partial: Partial<AppSettings>): AppSettings {
  const allowedKeys = Object.keys(DEFAULT_SETTINGS) as Array<keyof AppSettings>;
  for (const key of allowedKeys) {
    if (partial[key] !== undefined) {
      execute(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [key, String(partial[key])],
        true,
      );
    }
  }
  return getSettings();
}

export function upsertGroup(input: {
  chatId: string;
  title: string;
  type?: string;
  memberCount?: number;
  isActive?: boolean;
}): void {
  const now = new Date().toISOString();
  const isActive = input.isActive === false ? 0 : 1;
  const existing = queryOne<{ chat_id: string; member_count: number }>(
    'SELECT chat_id, member_count FROM groups WHERE chat_id = ?',
    [input.chatId],
  );

  if (existing) {
    const count =
      typeof input.memberCount === 'number' && input.memberCount >= 0
        ? input.memberCount
        : existing.member_count;
    execute(
      'UPDATE groups SET title = ?, type = ?, member_count = ?, is_active = ?, updated_at = ? WHERE chat_id = ?',
      [input.title, input.type || 'group', count, isActive, now, input.chatId],
    );
  } else {
    execute(
      'INSERT INTO groups (chat_id, title, type, member_count, is_active, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        input.chatId,
        input.title,
        input.type || 'group',
        input.memberCount ?? 0,
        isActive,
        now,
        now,
      ],
    );
  }
}

export function deactivateGroup(chatId: string): void {
  const now = new Date().toISOString();
  execute(
    'UPDATE groups SET is_active = 0, updated_at = ? WHERE chat_id = ?',
    [now, chatId],
  );
}

export function deleteGroup(chatId: string): void {
  execute('DELETE FROM groups WHERE chat_id = ?', [chatId], true);
}

export function getActiveGroups(): GroupRecord[] {
  return queryAll<GroupRecord>(
    'SELECT * FROM groups WHERE is_active = 1 ORDER BY updated_at DESC',
  );
}

export function getAllGroups(): GroupRecord[] {
  return queryAll<GroupRecord>(
    'SELECT * FROM groups ORDER BY is_active DESC, updated_at DESC',
  );
}

export function isSubscriber(userId: string): boolean {
  const row = queryOne<{ user_id: string }>(
    'SELECT user_id FROM subscribers WHERE user_id = ?',
    [userId],
  );
  return row !== null;
}

export function upsertSubscriber(input: {
  userId: string;
  firstName?: string;
  lastName?: string;
  username?: string;
}): void {
  const now = new Date().toISOString();
  const existing = queryOne<{ user_id: string }>(
    'SELECT user_id FROM subscribers WHERE user_id = ?',
    [input.userId],
  );

  if (existing) {
    execute(
      'UPDATE subscribers SET first_name = ?, last_name = ?, username = ?, last_active_at = ? WHERE user_id = ?',
      [
        input.firstName || '',
        input.lastName || '',
        input.username || '',
        now,
        input.userId,
      ],
    );
  } else {
    execute(
      'INSERT INTO subscribers (user_id, first_name, last_name, username, subscribed_at, last_active_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        input.userId,
        input.firstName || '',
        input.lastName || '',
        input.username || '',
        now,
        now,
      ],
    );
  }

  execute('DELETE FROM pending_members WHERE user_id = ?', [input.userId]);
}

export function removeSubscriber(userId: string): void {
  execute('DELETE FROM subscribers WHERE user_id = ?', [userId], true);
}

export function getSubscribers(): SubscriberRecord[] {
  return queryAll<SubscriberRecord>(
    'SELECT * FROM subscribers ORDER BY subscribed_at DESC',
  );
}

export function upsertPendingMember(input: {
  userId: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  groupId?: string;
  groupTitle?: string;
}): void {
  if (isSubscriber(input.userId)) return;

  const now = new Date().toISOString();
  const existing = queryOne<{ user_id: string }>(
    'SELECT user_id FROM pending_members WHERE user_id = ?',
    [input.userId],
  );

  if (existing) {
    execute(
      'UPDATE pending_members SET first_name = ?, last_name = ?, username = ?, group_id = ?, group_title = ?, last_seen_at = ? WHERE user_id = ?',
      [
        input.firstName || '',
        input.lastName || '',
        input.username || '',
        input.groupId || '',
        input.groupTitle || '',
        now,
        input.userId,
      ],
    );
  } else {
    execute(
      'INSERT INTO pending_members (user_id, first_name, last_name, username, group_id, group_title, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        input.userId,
        input.firstName || '',
        input.lastName || '',
        input.username || '',
        input.groupId || '',
        input.groupTitle || '',
        now,
        now,
      ],
    );
  }
}

export function removePendingMember(userId: string): void {
  execute('DELETE FROM pending_members WHERE user_id = ?', [userId], true);
}

export function getPendingMembers(): PendingMemberRecord[] {
  return queryAll<PendingMemberRecord>(
    'SELECT * FROM pending_members ORDER BY last_seen_at DESC',
  );
}

export function saveSupportMessage(adminMsgId: number, userId: string): void {
  const now = new Date().toISOString();
  execute(
    'INSERT INTO support_messages (admin_msg_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT(admin_msg_id) DO UPDATE SET user_id = excluded.user_id',
    [adminMsgId, userId, now],
  );
}

export function getSupportUserByAdminMsgId(adminMsgId: number): string | null {
  const row = queryOne<{ user_id: string }>(
    'SELECT user_id FROM support_messages WHERE admin_msg_id = ?',
    [adminMsgId],
  );
  return row ? row.user_id : null;
}

export function addBroadcast(input: {
  message: string;
  imageUrl?: string;
  totalGroups: number;
  successCount: number;
  failedCount: number;
}): void {
  const now = new Date().toISOString();
  execute(
    'INSERT INTO broadcasts (message, image_url, total_groups, success_count, failed_count, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      input.message,
      input.imageUrl || '',
      input.totalGroups,
      input.successCount,
      input.failedCount,
      now,
    ],
    true,
  );
}

export function getBroadcasts(limit = 20): BroadcastRecord[] {
  return queryAll<BroadcastRecord>(
    'SELECT * FROM broadcasts ORDER BY id DESC LIMIT ?',
    [limit],
  );
}

export function getStats(): {
  totalGroups: number;
  totalSubscribers: number;
  totalPending: number;
  totalBroadcasts: number;
} {
  const groupsRow = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM groups WHERE is_active = 1',
  );
  const subsRow = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM subscribers',
  );
  const pendingRow = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM pending_members',
  );
  const broadcastsRow = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM broadcasts',
  );

  return {
    totalGroups: Number(groupsRow?.count || 0),
    totalSubscribers: Number(subsRow?.count || 0),
    totalPending: Number(pendingRow?.count || 0),
    totalBroadcasts: Number(broadcastsRow?.count || 0),
  };
}
