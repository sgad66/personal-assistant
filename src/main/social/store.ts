import initSqlJs, { type Database, type SqlValue, type SqlJsStatic } from 'sql.js'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const schema = `
CREATE TABLE IF NOT EXISTS identity (
  id INTEGER PRIMARY KEY CHECK (id=1), pubkey TEXT NOT NULL UNIQUE, secret TEXT NOT NULL,
  nickname TEXT NOT NULL, address TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
  focus_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS friends (
  pubkey TEXT PRIMARY KEY, nickname TEXT NOT NULL, address TEXT NOT NULL,
  trusted INTEGER NOT NULL DEFAULT 1, focus_until INTEGER NOT NULL DEFAULT 0,
  focus_version TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS contact_settings (
  peer TEXT PRIMARY KEY REFERENCES friends(pubkey), remark TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL DEFAULT 0, read_through INTEGER NOT NULL DEFAULT 0, bio TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS contact_avatars (
  peer TEXT PRIMARY KEY REFERENCES friends(pubkey), photo TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS my_status (
  id INTEGER PRIMARY KEY CHECK (id=1), away INTEGER NOT NULL DEFAULT 0, bio TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO my_status(id) VALUES(1);
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, msg_id TEXT UNIQUE NOT NULL,
  peer TEXT NOT NULL REFERENCES friends(pubkey), incoming INTEGER NOT NULL,
  type TEXT NOT NULL, envelope TEXT NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER, notified INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS conversation ON messages(peer,seq);
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY REFERENCES messages(seq), peer TEXT NOT NULL REFERENCES friends(pubkey),
  urgent INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  next_try INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pending ON outbox(peer,seq);
CREATE TABLE IF NOT EXISTS invitations (
  msg_id TEXT PRIMARY KEY REFERENCES messages(msg_id), conflict INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined'))
);
CREATE TABLE IF NOT EXISTS knowledge (
  msg_id TEXT PRIMARY KEY REFERENCES messages(msg_id), capsule TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skills (
  msg_id TEXT PRIMARY KEY REFERENCES messages(msg_id), config TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checklist (
  peer TEXT NOT NULL, list_id TEXT NOT NULL, item_id TEXT NOT NULL,
  version TEXT NOT NULL, text TEXT NOT NULL, checked INTEGER NOT NULL,
  deleted INTEGER NOT NULL, PRIMARY KEY(peer,list_id,item_id)
);
CREATE TABLE IF NOT EXISTS pomodoros (
  peer TEXT NOT NULL, session_id TEXT NOT NULL, started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL, state TEXT NOT NULL, checkin TEXT,
  PRIMARY KEY(peer,session_id)
);
CREATE TABLE IF NOT EXISTS meetups (
  msg_id TEXT PRIMARY KEY REFERENCES messages(msg_id), expires_at INTEGER NOT NULL,
  on_way INTEGER NOT NULL DEFAULT 0
);`

/** One owner per file. sql.js exports a whole SQLite image, so acknowledge only after replacement. */
export class SocialStore {
  private db: Database
  private constructor(private readonly sql: SqlJsStatic, private readonly path?: string) {
    this.db = this.load()
    this.db.run(schema)
  }

  static async open(path?: string): Promise<SocialStore> {
    return new SocialStore(await initSqlJs(), path)
  }

  private load(): Database {
    const db = new this.sql.Database(this.path && existsSync(this.path) ? readFileSync(this.path) : undefined)
    db.run('PRAGMA foreign_keys=ON')
    return db
  }

  run(query: string, ...args: SqlValue[]): void {
    this.db.run(query, args)
  }

  rows<T>(query: string, ...args: SqlValue[]): T[] {
    const statement = this.db.prepare(query, args)
    try {
      const rows: T[] = []
      while (statement.step()) rows.push(statement.getAsObject() as T)
      return rows
    } finally {
      statement.free()
    }
  }

  one<T>(query: string, ...args: SqlValue[]): T | undefined {
    return this.rows<T>(query, ...args)[0]
  }

  transaction<T>(fn: () => T): T {
    this.db.run('BEGIN IMMEDIATE')
    let result: T
    try {
      result = fn()
      this.db.run('COMMIT')
    } catch (error) {
      this.db.run('ROLLBACK')
      throw error
    }
    if (this.path) {
      try {
        mkdirSync(dirname(this.path), { recursive: true })
        const tmp = this.path + '.tmp'
        writeFileSync(tmp, this.db.export(), { mode: 0o600, flush: true })
        this.db.run('PRAGMA foreign_keys=ON')
        renameSync(tmp, this.path)
      } catch (error) {
        this.db.close()
        this.db = this.load()
        this.db.run(schema)
        throw error
      }
    }
    return result
  }

  close(): void {
    this.db.close()
  }
}
