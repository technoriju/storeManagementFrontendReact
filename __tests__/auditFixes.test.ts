import { generateBillNumber, generateDocumentNumber } from '../src/shared/utils/documentNumber';
import { nextLocalId } from '../src/shared/utils/localId';

describe('audit fixes - device-generated identifiers', () => {
  it('MOB-01: invoice numbers carry date, time and a random suffix and do not repeat', () => {
    const now = new Date(2026, 11, 7, 14, 35, 22);
    const n = generateDocumentNumber('POS', now);
    expect(n).toMatch(/^POS-261207-143522-[0-9A-Z]{4}$/);
    const many = new Set(Array.from({ length: 2000 }, () => generateDocumentNumber('POS', now)));
    expect(many.size).toBeGreaterThan(1990);
  });

  it('bill numbers fit 16 characters, sort by time and differ on two devices in the same second', () => {
    const at = (h: number, m: number, s: number) => generateBillNumber('SL', new Date(2026, 11, 27, h, m, s));
    expect(at(8, 46, 51)).toMatch(/^SL-261227-[0-9A-Z]{6}$/);
    expect(at(23, 59, 59)).toHaveLength(16);
    expect(at(0, 0, 0) < at(8, 46, 51) && at(8, 46, 51) < at(8, 46, 52) && at(8, 46, 52) < at(23, 59, 59)).toBe(true);
    const same = new Set(Array.from({ length: 100 }, () => at(8, 46, 51)));
    expect(same.size).toBeGreaterThan(95);
  });

  it('MOB-07: local ids are strictly increasing, above the temp-id threshold and safe integers', () => {
    const ids = Array.from({ length: 5000 }, () => nextLocalId());
    for (let i = 1; i < ids.length; i++) expect(ids[i]).toBeGreaterThan(ids[i - 1]);
    expect(ids[0]).toBeGreaterThan(1000000000000);
    expect(Number.isSafeInteger(ids[ids.length - 1])).toBe(true);
  });
});
