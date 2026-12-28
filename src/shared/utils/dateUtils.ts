/**
 * Returns YYYY-MM-DD in the user's LOCAL timezone.
 * Prevents UTC-shift bug where new Date().toISOString().split('T')[0]
 * returns yesterday's date after midnight (e.g. 00:00 - 05:30 in IST).
 */
export const getLocalDateString = (d?: Date | string | null): string => {
  if (!d) {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  if (typeof d === 'string') {
    const trimmed = d.trim();
    // If it's already plain YYYY-MM-DD without time/timezone, keep it
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const dateObj = new Date(trimmed);
    if (!isNaN(dateObj.getTime())) {
      const year = dateObj.getFullYear();
      const month = String(dateObj.getMonth() + 1).padStart(2, '0');
      const day = String(dateObj.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    return '';
  }

  const dateObj = d;
  if (isNaN(dateObj.getTime())) return '';
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** What is wrong with a typed date, or null: it must be a real day, written YYYY-MM-DD. */
export const dateError = (value: string, label = 'date'): string | null => {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})(T.*)?$/.exec(String(value || '').trim()) || [];
  const real = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number(year) >= 1950 && Number(year) < 2100 && real.getMonth() === Number(month) - 1 && real.getDate() === Number(day)) {
    return null;
  }
  return `Enter the ${label} as YYYY-MM-DD, e.g. ${getLocalDateString()}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Money taken with a bill counts on the day of the bill, also when it is typed later (same rule on the server). */
export const billMoneyDate = (billDate?: string | null): string => {
  const day = getLocalDateString(billDate);
  return day === getLocalDateString() ? new Date().toISOString() : day;
};

/** How every list and detail page shows a date: 27 Dec 2026 */
export const showDate = (value?: string | null): string => {
  if (!value) return '-';
  const [year, month, day] = getLocalDateString(value).split('-');
  return MONTHS[Number(month) - 1] ? `${day} ${MONTHS[Number(month) - 1]} ${year}` : value;
};

/** The same with the time: 27 Dec 2026 04:36 PM */
export const showDateTime = (value: string): string =>
  `${showDate(value)} ${new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
