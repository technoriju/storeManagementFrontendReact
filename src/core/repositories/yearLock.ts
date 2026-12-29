import { financialYearLabel, financialYearOf } from '../../shared/utils/financialYear';
import { settingRepository, YEAR_LOCK_KEY } from './SettingRepository';

/** Last closed financial year: 2026 closes everything up to 31 March 2027. Null when none is closed. */
export async function closedYear(): Promise<number | null> {
  try {
    const year = JSON.parse((await settingRepository.get(YEAR_LOCK_KEY))?.value || 'null')?.closedYear;
    return Number.isInteger(year) ? year : null;
  } catch {
    return null;
  }
}

/**
 * The server refuses entries of a closed year; checked here first, so that they are not saved on
 * this device either. Pass every date the change touches: the stored one and the new one.
 */
export async function assertYearOpen(...dates: Array<string | null | undefined>): Promise<void> {
  const closed = await closedYear();
  if (closed === null) return;
  const hit = dates.filter(Boolean).map((d) => financialYearOf(d as string)).find((y) => y <= closed);
  if (hit !== undefined) {
    throw new Error(
      `The financial year ${financialYearLabel(hit)} is closed. Its entries cannot be added, changed or deleted. The owner can open it again in Settings > Financial Year.`,
    );
  }
}
