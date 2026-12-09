import { generateDocumentNumber } from '../src/shared/utils/documentNumber';
import { nextLocalId } from '../src/shared/utils/localId';

describe('audit fixes - device-generated identifiers', () => {
  it('MOB-01: invoice numbers carry date, time and a random suffix and do not repeat', () => {
    const now = new Date(2026, 11, 7, 14, 35, 22);
    const n = generateDocumentNumber('POS', now);
    expect(n).toMatch(/^POS-261207-143522-[0-9A-Z]{4}$/);
    const many = new Set(Array.from({ length: 2000 }, () => generateDocumentNumber('POS', now)));
    expect(many.size).toBeGreaterThan(1990);
  });

  it('MOB-07: local ids are strictly increasing, above the temp-id threshold and safe integers', () => {
    const ids = Array.from({ length: 5000 }, () => nextLocalId());
    for (let i = 1; i < ids.length; i++) expect(ids[i]).toBeGreaterThan(ids[i - 1]);
    expect(ids[0]).toBeGreaterThan(1000000000000);
    expect(Number.isSafeInteger(ids[ids.length - 1])).toBe(true);
  });
});
