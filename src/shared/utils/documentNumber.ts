/**
 * Document numbers created on the device (invoice, return).
 *
 * The old format `PREFIX-<last 6 digits of Date.now()>` repeated every ~16.7 minutes and across
 * devices. The server keeps these numbers unique, so a repeat made the sync fail permanently and
 * the document only existed on the device (audit MOB-01).
 *
 * Format: PREFIX-YYMMDD-HHMMSS-XXXX (XXXX = 4 random base-36 chars, ~1.7M combinations per second).
 */
export function generateDocumentNumber(prefix: string, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${String(now.getFullYear()).slice(-2)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += Math.floor(Math.random() * 36).toString(36);
  }
  return `${prefix}-${date}-${time}-${rand.toUpperCase()}`;
}

/**
 * Number offered on a new bill, return, order or quotation: PREFIX-YYMMDD-HHMMSS.
 * 16 characters with a 2-letter prefix, the longest invoice number GST rules allow.
 */
export const generateBillNumber = (prefix: string, now?: Date): string =>
  generateDocumentNumber(prefix, now).slice(0, -5);
