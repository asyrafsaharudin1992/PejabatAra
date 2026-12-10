// Income and deductions from the staff member's earlier employer in the same year (Infotech: Previous Employment Details).
export type PreviousEmployment = {
  companyName: string; companyAddress: string; employerNumber: string; financialYear: number; incomeTaxNumber: string;
  totalSalary: number; totalEpf: number; totalPcb: number; totalSocso: number; totalEis: number; totalSkbbk: number; totalZakat: number;
};
export const AMOUNT_KEYS = ['totalSalary', 'totalEpf', 'totalPcb', 'totalSocso', 'totalEis', 'totalSkbbk', 'totalZakat'] as const;
export const emptyPreviousEmployment = (): PreviousEmployment => ({ companyName: '', companyAddress: '', employerNumber: 'E-', financialYear: 0, incomeTaxNumber: '', totalSalary: 0, totalEpf: 0, totalPcb: 0, totalSocso: 0, totalEis: 0, totalSkbbk: 0, totalZakat: 0 });

export type TaxDetails = {
  disabled: boolean | null;
  spouseDisabled: boolean | null;
  childExemptions: { category: string; percentage: number | null }[];
  previousEmployment?: PreviousEmployment;
};

export const emptyTaxDetails = (): TaxDetails => ({ disabled: null, spouseDisabled: null, childExemptions: [], previousEmployment: emptyPreviousEmployment() });

function validatePreviousEmployment(value: unknown): PreviousEmployment {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid previous employment details.');
  const data = value as Record<string, unknown>;
  const str = (key: string, max: number) => { const v = data[key]; if (v == null || v === '') return ''; if (typeof v !== 'string' || v.length > max) throw new Error('Check the previous employment text fields.'); return v.trim(); };
  const num = (key: string, whole = false) => { const v = data[key] == null || data[key] === '' ? 0 : Number(data[key]); if (!Number.isFinite(v) || v < 0 || v > 100000000 || (whole && !Number.isInteger(v))) throw new Error('Previous employment amounts must be zero or more.'); return whole ? v : Math.round(v * 100) / 100; };
  const financialYear = num('financialYear', true);
  if (financialYear !== 0 && (financialYear < 2000 || financialYear > 2100)) throw new Error('Enter a valid financial year for the previous employment.');
  return { companyName: str('companyName', 160), companyAddress: str('companyAddress', 300), employerNumber: str('employerNumber', 40), financialYear, incomeTaxNumber: str('incomeTaxNumber', 40), totalSalary: num('totalSalary'), totalEpf: num('totalEpf'), totalPcb: num('totalPcb'), totalSocso: num('totalSocso'), totalEis: num('totalEis'), totalSkbbk: num('totalSkbbk'), totalZakat: num('totalZakat') };
}

// Only profile metadata is stored here; existing PCB flags keep their existing payroll keys.
export function validateTaxProfile(value: unknown): TaxDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid tax details.');
  const data = value as Record<string, unknown>;
  const flag = (key: string) => {
    if (data[key] == null) return null;
    if (typeof data[key] !== 'boolean') throw new Error('Choose Yes or No for tax disability status.');
    return data[key] as boolean;
  };
  if (!Array.isArray(data.childExemptions) || data.childExemptions.length > 20) throw new Error('Enter up to 20 child tax exemption rows.');
  const childExemptions = data.childExemptions.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid child tax exemption row.');
    const row = item as Record<string, unknown>;
    const category = typeof row.category === 'string' ? row.category.trim() : '';
    if (!category || category.length > 160) throw new Error('Enter a child tax exemption category.');
    const percentage = row.percentage;
    if (percentage !== null && percentage !== 0 && percentage !== 50 && percentage !== 100) throw new Error('Choose None, 0%, 50% or 100% for the child tax exemption percentage.');
    if (category.toUpperCase() === 'NONE' && percentage !== null) throw new Error('Choose a category before setting a child tax exemption percentage.');
    if (category.toUpperCase() !== 'NONE' && percentage === null) throw new Error('Choose the child tax exemption percentage.');
    return { category, percentage: percentage as number | null };
  });
  return { disabled: flag('disabled'), spouseDisabled: flag('spouseDisabled'), childExemptions, previousEmployment: data.previousEmployment == null ? emptyPreviousEmployment() : validatePreviousEmployment(data.previousEmployment) };
}

export function taxPayrollPatch(payroll: unknown): Record<string, string | boolean> {
  if (!payroll || typeof payroll !== 'object' || Array.isArray(payroll)) throw new Error('Invalid tax payroll settings.');
  const value = payroll as Record<string, unknown>;
  const patch: Record<string, string | boolean> = {};
  for (const key of ['taxResident', 'pcbApplied', 'zakatInsteadOfPcb', 'socsoInPcb']) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== 'boolean') throw new Error('Choose Yes or No for tax residency and PCB.');
      patch[key] = value[key] as boolean;
    }
  }
  if (value.zakatAccNo !== undefined) {
    if (typeof value.zakatAccNo !== 'string' || value.zakatAccNo.length > 40) throw new Error('Enter a valid Zakat account number.');
    patch.zakatAccNo = value.zakatAccNo.trim();
  }
  if (value.taxType !== undefined) {
    if (typeof value.taxType !== 'string' || value.taxType.length > 80) throw new Error('Enter a valid resident type.');
    patch.taxType = value.taxType.trim();
  }
  return patch;
}
