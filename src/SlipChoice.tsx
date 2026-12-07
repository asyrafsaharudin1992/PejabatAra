// Which figures a report or file is made from for the staff whose payslip was worked out again (November 2026): payslip 2, or payslip 1 as paid.
export type SlipNo = '1' | '2';
export function SlipChoice({ value, onChange, label = 'Figures', className = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold' }: { value: SlipNo; onChange: (value: SlipNo) => void; label?: string; className?: string }) {
  return <label className="text-xs font-bold text-slate-600">{label}
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as SlipNo)} className={`mt-1 block ${className}`}>
      <option value="2">Payslip 2 · worked out again</option><option value="1">Payslip 1 · as paid</option>
    </select></label>;
}
