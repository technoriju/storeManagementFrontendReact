/**
 * Unique numeric ids for records created on the device (audit MOB-07).
 *
 * The old `Date.now() + random(10000)` could repeat inside a loop or across two quick writes and
 * break the primary key. This is strictly increasing within the app session and stays far below
 * Number.MAX_SAFE_INTEGER. Values stay above 1e12, which the sync code treats as "not yet on the server".
 */
let last = 0;

/** Given on this device; the server has not given its own id yet. Master data uses random negative ids. */
export const isLocalId = (id: unknown): boolean => Number(id) > 1_000_000_000_000 || Number(id) < 0;

/** Id of another record to send with a document; a record made offline has to reach the server first. */
export function serverIdOf(id: unknown, what: string): number | undefined {
  if (!Number(id)) return undefined;
  if (isLocalId(id)) throw new Error(`Its ${what} is not on the server yet; will retry`);
  return Number(id);
}

export function nextLocalId(): number {
  const candidate = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  last = candidate > last ? candidate : last + 1;
  return last;
}
