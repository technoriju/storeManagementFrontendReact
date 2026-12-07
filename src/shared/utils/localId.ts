/**
 * Unique numeric ids for records created on the device (audit MOB-07).
 *
 * The old `Date.now() + random(10000)` could repeat inside a loop or across two quick writes and
 * break the primary key. This is strictly increasing within the app session and stays far below
 * Number.MAX_SAFE_INTEGER. Values stay above 1e12, which the sync code treats as "not yet on the server".
 */
let last = 0;

export function nextLocalId(): number {
  const candidate = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  last = candidate > last ? candidate : last + 1;
  return last;
}
