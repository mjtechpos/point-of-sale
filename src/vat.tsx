import React from 'react';

/** ZRA tax categories this app handles. Shelf prices already INCLUDE VAT, so turning VAT on never changes what a customer pays. */
export const VAT_CATS = [
  { id: 'A', label: 'Standard rated, 16%', rate: 0.16 },
  { id: 'C1', label: 'Export, 0%', rate: 0 },
  { id: 'C2', label: 'Zero-rated LPO, 0%', rate: 0 },
  { id: 'C3', label: 'Zero-rated by nature, 0%', rate: 0 },
  { id: 'D', label: 'Exempt', rate: 0 },
];

/** The VAT already inside an amount. 0 when the item has no category. */
export const vatInside = (amount: number, cat?: string) => {
  const rate = VAT_CATS.find(c => c.id === cat)?.rate || 0;
  return Math.round((amount * rate / (1 + rate)) * 100) / 100;
};

/** Optional product fields needed later for Smart Invoice. */
export default function ZraFields({ value, onChange }: { value: any; onChange: (patch: any) => void }) {
  const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 mt-1';
  const lab = 'text-xs text-slate-400 font-bold';
  const text = (key: string, label: string, hint: string) => (
    <label className={lab}>{label}<input className={input} placeholder={hint} value={value[key] || ''} onChange={e => onChange({ [key]: e.target.value.trim().toUpperCase() })} /></label>
  );
  return (
    <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-3 space-y-2">
      <p className="text-xs font-bold text-amber-400">VAT and ZRA details (optional)</p>
      <label className={lab}>VAT category
        <select className={input} value={value.vatCat || ''} onChange={e => onChange({ vatCat: e.target.value })}>
          <option value="">Not set</option>
          {VAT_CATS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {text('zraClass', 'ZRA item class code', 'UNSPSC code')}
        {text('originCountry', 'Country of origin', 'e.g. ZM')}
        {text('pkgUnit', 'Packaging unit code', 'From ZRA list')}
        {text('qtyUnit', 'Quantity unit code', 'From ZRA list')}
      </div>
    </div>
  );
}
