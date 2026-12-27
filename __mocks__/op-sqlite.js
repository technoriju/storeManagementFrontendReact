/* eslint-env browser */
/**
 * Web version of @op-engineering/op-sqlite: real SQLite (sql.js) kept in IndexedDB.
 *
 * The database lives in memory and is written to IndexedDB shortly after a change, and at once
 * when the outbox changes, so a sale made offline survives closing the tab.
 *
 * Two tabs share the stored file. A tab that finds newer data there takes it over and repeats its
 * own unsaved changes on top, so an unsent bill of the other tab is never overwritten.
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';

const LEGACY_KEY = 'billing_app.sqlite.mock';
const STORE = 'files';
const SAVE_DELAY_MS = 400;

const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const openIndexedDb = () => {
  const req = indexedDB.open('billing_app', 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  return request(req);
};

const toSqlValue = (value) => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return Number(value);
  return value;
};

const readLegacyRows = () => {
  try {
    return JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
  } catch {
    return null;
  }
};

/** Rows of the earlier web storage (plain JSON in localStorage), taken over once. */
const importLegacyRows = (run, saved) => {
  let lost = 0;
  const tables = new Set(run("SELECT name FROM sqlite_master WHERE type = 'table'").rows.map((t) => t.name));
  for (const [table, rows] of Object.entries(saved)) {
    if (!tables.has(table) || !Array.isArray(rows)) continue;
    const columns = run(`PRAGMA table_info(${table})`).rows;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const values = [];
      for (const c of columns) {
        const value = toSqlValue(row[c.name]);
        if (value !== null) values.push([c.name, typeof value === 'object' ? JSON.stringify(value) : value]);
        else if (c.notnull && c.dflt_value === null && !c.pk) values.push([c.name, c.type === 'TEXT' ? '' : 0]);
      }
      if (values.length === 0) continue;
      try {
        run(
          `INSERT OR REPLACE INTO ${table} (${values.map(([name]) => name).join(', ')}) VALUES (${values.map(() => '?').join(', ')})`,
          values.map(([, value]) => value),
        );
      } catch (error) {
        // Rows the server already has come back with the next sync
        if (table === 'outbox' || (row.syncStatus && row.syncStatus !== 'synced')) {
          lost += 1;
          console.error(`Could not take over a ${table} row from the old storage`, error);
        }
      }
    }
  }
  return lost;
};

export const openAsync = async () => {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const store = await openIndexedDb().catch((error) => {
    console.error('IndexedDB is not available, data is kept only until the tab closes', error);
    return null;
  });
  const files = (mode) => store.transaction(STORE, mode).objectStore(STORE);

  let database;
  let version = 0;
  let newestVersion = 0;
  let timer = null;
  let unsaved = []; // changes since the last save, as functions that repeat them
  let schemaReady = false;

  const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('billing_app_db');
  if (tabs) tabs.onmessage = (event) => (newestVersion = Math.max(newestVersion, event.data));

  /** Switch to the stored file and repeat what this tab has not saved yet. */
  const take = (file) => {
    database?.close();
    database = new SQL.Database(file?.bytes);
    version = file?.version || 0;
    for (const change of unsaved) {
      try {
        change();
      } catch (error) {
        // The other tab already did the same: column added, or the same server row stored
        console.warn('Local change was already there', error?.message);
      }
    }
  };
  const load = async () => take(store ? await request(files('readonly').get('db')) : null);

  const run = (sql, args = []) => {
    const statement = database.prepare(sql);
    try {
      statement.bind(args.map(toSqlValue));
      const rows = [];
      while (statement.step()) rows.push(statement.getAsObject());
      return { rows };
    } finally {
      statement.free();
    }
  };

  const save = async () => {
    clearTimeout(timer);
    timer = null;
    if (unsaved.length === 0 || !store) return;
    const target = files('readwrite');
    const stored = await request(target.get('db'));
    if ((stored?.version || 0) !== version) take(stored);
    const next = version + 1;
    await request(target.put({ version: next, bytes: database.export() }, 'db'));
    version = next;
    unsaved = [];
    tabs?.postMessage(version);
  };

  // One thing at a time: statements, saves and reloads never overlap
  let queue = load();
  const enqueue = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  };
  const saveSafely = () => enqueue(save).catch((error) => console.error('Local database was not saved', error));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveSafely();
  });
  window.addEventListener('pagehide', saveSafely);

  const execute = (sql, args) =>
    enqueue(async () => {
      if (newestVersion > version) await load();

      const isSchema = /^\s*(CREATE|ALTER)\b/i.test(sql);
      if (!isSchema && !schemaReady) {
        schemaReady = true;
        const legacy = readLegacyRows();
        if (legacy) {
          let lost = importLegacyRows(run, legacy);
          unsaved.push(() => (lost = importLegacyRows(run, legacy)));
          await save();
          if (lost === 0) localStorage.removeItem(LEGACY_KEY);
        }
      }
      if (/^\s*(SELECT|PRAGMA|EXPLAIN)\b/i.test(sql)) return { ...run(sql, args), rowsAffected: 0 };

      let result;
      const change = () => {
        const { rows } = run(sql, args);
        const rowsAffected = database.getRowsModified();
        result = { rows, rowsAffected, insertId: run('SELECT last_insert_rowid() AS id').rows[0].id };
      };
      change();
      if (store) unsaved.push(change);
      if (/\boutbox\b/i.test(sql) && !isSchema) await save();
      else if (!timer) timer = setTimeout(saveSafely, SAVE_DELAY_MS);
      return result;
    });

  await queue;
  return { execute };
};

export const open = () => {
  throw new Error('Use openAsync on web');
};
