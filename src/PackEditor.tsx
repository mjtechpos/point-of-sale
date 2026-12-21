import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { pluralize } from './packs';

export interface PackRow { id?: string; name: string; qty: string; price: string; cost: string }

/**
 * The "also sold as" part of a product form. Each row is one pack size: a name, how many base units it holds,
 * and an optional price and cost. Empty price/cost = the single price/cost times the quantity.
 * Examples: Half crate = 12, Crate = 24 (bottles) · Roll = 50 (metres) · Strip = 10, Box = 100 (tablets).
 */
export default function PackEditor({ rows, onChange, baseUnit, currency, suggestions = [] }: {
  rows: PackRow[]; onChange: (rows: PackRow[]) => void; baseUnit: string; currency: string; suggestions?: string[];
}) {
  const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 mt-1 focus:outline-none focus:border-amber-500';
  const lab = 'text-[11px] text-slate-400 font-bold';
  const set = (i: number, patch: Partial<PackRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const unit = pluralize(baseUnit || 'unit');
  const listId = 'pack-name-suggestions';

  return (
    <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-2xl p-3 space-y-3">
      <p className="text-xs font-bold text-indigo-300">Sold by the carton or box too? (optional)</p>
      <datalist id={listId}>{suggestions.map(s => <option key={s} value={s} />)}</datalist>
      {rows.map((r, i) => (
        <div key={r.id || i} className="grid grid-cols-[1.2fr_1fr_1fr_1fr_auto] gap-2 items-end">
          <div><label className={lab}>Name</label><input className={input} list={listId} placeholder="e.g. Carton" value={r.name} onChange={e => set(i, { name: e.target.value })} /></div>
          <div><label className={lab}>Pieces inside</label><input className={input} type="number" min="2" placeholder="e.g. 24" value={r.qty} onChange={e => set(i, { qty: e.target.value })} /></div>
          <div><label className={lab}>Price ({currency})</label><input className={input} type="number" step="0.01" placeholder="auto" value={r.price} onChange={e => set(i, { price: e.target.value })} /></div>
          <div><label className={lab}>Cost ({currency})</label><input className={input} type="number" step="0.01" placeholder="auto" value={r.cost} onChange={e => set(i, { cost: e.target.value })} /></div>
          <button type="button" onClick={() => onChange(rows.filter((_, k) => k !== i))} className="p-2 mb-0.5 text-slate-500 hover:text-rose-400" title="Remove this pack"><Trash2 className="h-4 w-4" /></button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...rows, { id: 'pk-' + Math.random().toString(36).slice(2, 8), name: '', qty: '', price: '', cost: '' }])}
        className="flex items-center gap-1.5 text-xs font-bold text-indigo-300 hover:text-indigo-200"><Plus className="h-3.5 w-3.5" /> Add a carton / box size</button>
      <p className="text-[11px] text-slate-500">
        You can always sell one {baseUnit || 'unit'} at the price above. Selling a carton takes all the {unit} inside it out of stock.
        Leave Price or Cost on "auto" and it is worked out for you: one price × the pieces inside.
      </p>
    </div>
  );
}
