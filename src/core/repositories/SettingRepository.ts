import { db } from '../database/db';
import { Setting } from '../../types/models';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { OutboxItem, outboxRepo } from '../sync/outbox';

/** Settings of the shop, the same on every device. All other keys (paper size, shortcuts) stay on this device. */
export const SHARED_SETTINGS = ['business_profile', 'invoice_settings', 'gst_settings', 'payment_accounts'] as const;
export type SharedSettingKey = (typeof SHARED_SETTINGS)[number];

/** Closed financial years. Only the owner changes it, on the server; the devices just read it. */
export const YEAR_LOCK_KEY = 'year_lock';

/** The sync queue wants a number per record */
const idOfKey = (key: string) => SHARED_SETTINGS.indexOf(key as SharedSettingKey) + 1;

export class SettingRepository {
  /** Set by the settings store: a shared setting arrived from the server */
  public onShared: (key: SharedSettingKey, value: any) => void = () => undefined;

  async get(key: string): Promise<Setting | null> {
    const res = await db.execute(
      'SELECT * FROM settings WHERE key = ?',
      [key]
    );
    if (res.rows?.length) {
      const row = res.rows[0] as any;
      return {
        key: row.key,
        value: row.value,
        updatedAt: row.updatedAt,
      };
    }
    return null;
  }

  async getAll(): Promise<Setting[]> {
    const res = await db.execute('SELECT * FROM settings');
    const items: Setting[] = [];
    if (res.rows) {
      for (let i = 0; i < res.rows.length; i++) {
        const row = res.rows[i] as any;
        items.push({
          key: row.key,
          value: row.value,
          updatedAt: row.updatedAt,
        });
      }
    }
    return items;
  }

  /** On this device only */
  async set(key: string, value: string): Promise<void> {
    const updatedAt = new Date().toISOString();
    await db.execute(
      'INSERT INTO settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = ?, updatedAt = ?',
      [key, value, updatedAt, value, updatedAt]
    );
  }

  async delete(key: string): Promise<void> {
    await db.execute('DELETE FROM settings WHERE key = ?', [key]);
  }

  /** "Save" on a settings page: for every device of the shop. */
  async saveShared(key: SharedSettingKey, value: unknown): Promise<void> {
    await this.set(key, JSON.stringify(value));
    await outboxRepo.removeForEntity('settings', idOfKey(key));
    await outboxRepo.add('settings', idOfKey(key), 'UPDATE', { key, value });
    const { syncEngine } = await import('../sync/SyncEngine');
    await syncEngine.syncNow();
    await syncEngine.refreshPendingCount();
  }

  async syncOutboxItem(item: OutboxItem): Promise<void> {
    const { key, value } = JSON.parse(item.payload || '{}');
    await apiClient.put(API_ENDPOINTS.SETTINGS.BY_KEY(key), { value: JSON.stringify(value) });
  }

  /** What was saved on any device. A change waiting to be sent from here is newer and stays. */
  public async fetchFromApi(): Promise<void> {
    const response = await apiClient.get<any>(API_ENDPOINTS.SETTINGS.BASE);
    const list: any[] = response.data?.data || response.data || [];
    const waiting = new Set((await outboxRepo.getAll()).filter((i) => i.entityType === 'settings').map((i) => i.entityId));
    for (const { key, value } of list) {
      if (key === YEAR_LOCK_KEY && value) await this.set(key, value);
      if (!SHARED_SETTINGS.includes(key) || !value || waiting.has(idOfKey(key))) continue;
      try {
        const parsed = JSON.parse(value);
        await this.set(key, value);
        this.onShared(key, parsed);
      } catch {
        console.warn(`Setting ${key} from the server is not readable`);
      }
    }
  }
}

export const settingRepository = new SettingRepository();
