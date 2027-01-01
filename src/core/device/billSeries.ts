import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { db } from '../database/db';
import { assertYearOpen } from '../repositories/yearLock';
import { generateBillNumber } from '../../shared/utils/documentNumber';
import { financialYearLabel, financialYearOf } from '../../shared/utils/financialYear';

/**
 * Bill numbers of this device: S3/26-27/00001, S3/26-27/00002 ...
 *
 * GST wants consecutive numbers that start again every financial year. Each device has a series of
 * its own (its number comes from the server once), so two devices without internet never give out
 * the same number.
 */
export type BillSeries = 'S' | 'SR' | 'P' | 'PR';

const TABLES: Record<BillSeries, [table: string, column: string]> = {
  S: ['sales', 'invoiceNumber'],
  SR: ['sale_returns', 'returnNumber'],
  P: ['purchases', 'invoiceNumber'],
  PR: ['purchase_returns', 'returnNumber'],
};
/** Used until the server has given this device its number */
const OLD_PREFIX: Record<BillSeries, string> = { S: 'SL', SR: 'SR', P: 'PO', PR: 'PR' };

/** Longest invoice number GST allows */
const MAX_LENGTH = 16;
const KEY = 'bill_series';

interface DeviceSeries {
  token: string;
  /** Given by the server */
  number?: number;
  /** Last number given out in each series, also when that bill was deleted */
  last: Record<string, number>;
}

const read = async (): Promise<DeviceSeries> => {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) || 'null');
    if (saved?.token) return { last: {}, ...saved };
  } catch {}
  const token = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');
  return { token, last: {} };
};
const write = (state: DeviceSeries) => AsyncStorage.setItem(KEY, JSON.stringify(state));

/** One after the other: two bills saved together must not read the same last number. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const run = queue.then(work);
  queue = run.catch(() => undefined);
  return run;
};

/** Ask the server for the number of this device. Without internet the known number stays. */
export async function registerDevice(): Promise<void> {
  const { token } = await inTurn(async () => {
    const state = await read();
    await write(state);
    return state;
  });
  try {
    const res = await apiClient.post(API_ENDPOINTS.DEVICES.REGISTER, { deviceToken: token, name: Platform.OS });
    const number = Number((res.data?.data || res.data)?.number);
    if (number > 0) await inTurn(async () => write({ ...(await read()), number }));
  } catch (e: any) {
    console.warn('This device has no number from the server yet:', e?.message);
  }
}

async function nextOf(state: DeviceSeries, series: BillSeries, date: string) {
  // A date that is still being typed is no date yet
  const year = financialYearOf(date) || financialYearOf();
  const head = `${series}${state.number}/${financialYearLabel(year).slice(2)}/`;
  const [table, column] = TABLES[series];
  const res = await db.execute(`SELECT MAX(CAST(SUBSTR(${column}, ?) AS INTEGER)) AS n FROM ${table} WHERE ${column} LIKE ?`, [
    head.length + 1,
    `${head}%`,
  ]);
  const n = Math.max(state.last[head] || 0, Number((res.rows as any)?.[0]?.n || 0)) + 1;
  const digits = Math.max(3, Math.min(5, MAX_LENGTH - head.length));
  return { head, n, text: `${head}${String(n).padStart(digits, '0')}` };
}

/** The number the next bill of this date will get, to show in a form. Nothing is used up. */
export async function showBillNumber(series: BillSeries, date: string): Promise<string> {
  if (!(await read()).number) await registerDevice();
  return inTurn(async () => {
    const state = await read();
    return state.number ? (await nextOf(state, series, date)).text : generateBillNumber(OLD_PREFIX[series]);
  });
}

/** Give out the next number: call it right before the bill is saved. `shown` is used while this device has no number. */
export function takeBillNumber(series: BillSeries, date: string, shown?: string): Promise<string> {
  return inTurn(async () => {
    // A refused bill must not use up a number
    await assertYearOpen(date);
    const state = await read();
    if (!state.number) return shown || generateBillNumber(OLD_PREFIX[series]);
    const { head, n, text } = await nextOf(state, series, date);
    await write({ ...state, last: { ...state.last, [head]: n } });
    return text;
  });
}
