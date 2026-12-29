/**
 * The financial year in India: 1 April to 31 March. A year is named by the calendar year it starts
 * in, so 2026 is 2026-27. Same rule as the server.
 */
export function financialYearOf(date: string | Date = new Date()): number {
  // "2027-04-01" alone would be read as UTC, which is another day in some places
  const d = typeof date === 'string' && date.length === 10 ? new Date(`${date}T00:00:00`) : new Date(date);
  return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
}

export const financialYearLabel = (year: number): string => `${year}-${String((year + 1) % 100).padStart(2, '0')}`;

export const financialYearDates = (year: number) => ({ startDate: `${year}-04-01`, endDate: `${year + 1}-03-31` });
