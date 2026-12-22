import React, { useState } from 'react';
import { X } from 'lucide-react';
import { PhotoPicker } from './ProductPhoto';
import ZraFields from './vat';
import PackEditor, { PackRow } from './PackEditor';
import { baseUnitOf, cleanPacks, packFields, pluralize, specsOf } from './packs';

/** Owner-only: change name, price, cost, bulk price, alert level and photo of an existing product. Stock counts are NOT edited here (use Restock / End of Day). */
export default function ItemEditModal({ item, currency, packNames = [], vatOn, onSave, onClose }: {
  item: any; currency: string; packNames?: string[]; vatOn?: boolean; onSave: (changes: any) => void; onClose: () => void;
}) {
  const [f, setF] = useState({
    name: item.name || '', price: String(item.price ?? ''), cost: String(item.cost ?? ''), unit: item.unit || 'pcs',
    minThreshold: String(item.minThreshold ?? 5), bulkQty: item.bulkQty ? String(item.bulkQty) : '', bulkPrice: item.bulkPrice ? String(item.bulkPrice) : '',
    photo: item.photo || '',
    baseUnit: baseUnitOf(item),
  });
  // the pack sizes as editable rows (an older box/crate product is turned into explicit rows the first time it is edited)
  const [rows, setRows] = useState<PackRow[]>(() => specsOf(item).map(p => ({ id: p.id, name: p.name, qty: String(p.qty), price: p.price ? String(p.price) : '', cost: p.cost ? String(p.cost) : '' })));
  const [zra, setZra] = useState<any>({ vatCat: item.vatCat || '', zraClass: item.zraClass || '', originCountry: item.originCountry || '', pkgUnit: item.pkgUnit || '', qtyUnit: item.qtyUnit || '' });
  const [err, setErr] = useState('');
  const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 mt-1 focus:outline-none focus:border-amber-500';
  const lab = 'text-xs text-slate-400 font-bold';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const price = parseFloat(f.price), cost = parseFloat(f.cost || '0');
    const bq = parseInt(f.bulkQty || '0', 10), bp = parseFloat(f.bulkPrice || '0');
    if (!f.name.trim() || !(price > 0)) { setErr('Name and a price above zero are required.'); return; }
    if ((bq || bp) && (!(bq >= 2) || !(bp > 0))) { setErr('Bulk price needs both a quantity of 2 or more and a price.'); return; }
    const baseUnit = f.baseUnit.trim() || 'piece';
    const cleaned = cleanPacks(rows, baseUnit);
    if (cleaned.error) { setErr(cleaned.error); return; }
    if (bp && bp >= price) { setErr('The bulk price must be lower than the normal price.'); return; }
    onSave({
      name: f.name.trim(), price, cost, baseUnit, unit: pluralize(baseUnit), minThreshold: parseInt(f.minThreshold || '5', 10),
      bulkQty: bq >= 2 ? bq : 0, bulkPrice: bq >= 2 ? bp : 0, photo: f.photo,
      ...packFields(cleaned.packs, price, cost),
      ...(vatOn ? zra : {}),
    });
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <form onSubmit={submit} className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-4 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex justify-between items-center">
          <h3 className="text-xl font-extrabold text-slate-100">Edit {item.name}</h3>
          <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-300"><X className="h-5 w-5" /></button>
        </div>
        <PhotoPicker value={f.photo} emoji={item.image} onChange={photo => setF({ ...f, photo })} />
        <div><label className={lab}>Product name</label><input className={input} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className={lab}>Price ({currency})</label><input className={input} type="number" step="0.01" value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></div>
          <div><label className={lab}>Cost ({currency})</label><input className={input} type="number" step="0.01" value={f.cost} onChange={e => setF({ ...f, cost: e.target.value })} /></div>
          <div><label className={lab}>Unit</label><input className={input} placeholder="e.g. bottle" value={f.baseUnit} onChange={e => setF({ ...f, baseUnit: e.target.value })} /></div>
        </div>
        <PackEditor rows={rows} onChange={setRows} baseUnit={f.baseUnit || 'piece'} currency={currency} suggestions={packNames} />
        <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-3 space-y-2">
          <p className="text-xs font-bold text-amber-400">Cheaper price for big orders (optional)</p>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={lab}>Buy this many or more</label><input className={input} type="number" min="2" placeholder="e.g. 10" value={f.bulkQty} onChange={e => setF({ ...f, bulkQty: e.target.value })} /></div>
            <div><label className={lab}>Price each ({currency})</label><input className={input} type="number" step="0.01" placeholder="e.g. 245.00" value={f.bulkPrice} onChange={e => setF({ ...f, bulkPrice: e.target.value })} /></div>
          </div>
          <p className="text-[11px] text-slate-500">The bulk price is used automatically when the customer buys this many or more. Leave empty if there is only one price.</p>
        </div>
        <div><label className={lab}>Tell me when stock is down to</label><input className={input} type="number" value={f.minThreshold} onChange={e => setF({ ...f, minThreshold: e.target.value })} /></div>
        {vatOn && <ZraFields value={zra} onChange={p => setZra((z: any) => ({ ...z, ...p }))} />}
        {err && <p className="text-xs text-rose-400">{err}</p>}
        <button className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs rounded-xl">Save changes</button>
      </form>
    </div>
  );
}
