/** Stands in for expo-sqlite in tests, backed by the real SQLite that ships with Node. */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

class TestDatabase {
  private readonly db = new DatabaseSync(':memory:');

  async execAsync(sql: string) {
    this.db.exec(sql);
  }

  async runAsync(sql: string, ...params: SQLInputValue[]) {
    const { changes, lastInsertRowid } = this.db.prepare(sql).run(...params);
    return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
  }

  async getFirstAsync(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).get(...params) ?? null;
  }

  async getAllAsync(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).all(...params);
  }

  async withTransactionAsync(task: () => Promise<void>) {
    this.db.exec('BEGIN');
    try {
      await task();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

const databases = new Map<string, TestDatabase>();

/** Opening the same name twice returns the same data, as it would after restarting the app. */
export async function openDatabaseAsync(name: string) {
  const db = databases.get(name) ?? new TestDatabase();
  databases.set(name, db);
  return db;
}
