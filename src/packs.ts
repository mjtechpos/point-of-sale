/**
 * Pack sizes: the ways one product can be sold. Stock is always counted in the product's BASE unit
 * (a bottle, a metre, a tablet...). A pack is "N base units for a price": Half crate = 12, Crate = 24, Roll = 50, Strip = 10.
 *
 * product.baseUnit  singular name of the base unit ('bottle', 'metre', 'tablet'). Older products have none and mean 'bottle'.
 * product.packs     [{ id, name, qty, price, cost }]  the NEW model. A blank price/cost (0) means "base price x qty".
 * product.boxQty / boxPrice / boxCost / halfPrice / halfCost   the OLD drinks-only model. Still understood, so existing
 *                   products keep selling exactly as before until the owner next edits them.
 * When a product is saved with packs, boxQty/boxPrice/boxCost are also written for its LARGEST pack, because the restock,
 * stock-count and Excel code still read them.
 */
export type PackDef = { id: string; label: string; short: string; unit: string; size: number; price: number; cost: number };
export interface PackSpec { id: string; name: string; qty: number; price: number; cost: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const baseUnitOf = (p: any): string => String(p?.baseUnit || 'bottle').trim() || 'bottle';

/** "bottle" -> "bottles", "box" -> "boxes", "strip" -> "strips" */
export const pluralize = (word: string) => (/(s|x|ch|sh)$/i.test(word) ? word + 'es' : word + 's');
export const countUnit = (n: number, unit: string) => `${n} ${n === 1 ? unit : pluralize(unit)}`;
/** "bottle(s)" of this product, by quantity */
export const unitNoun = (p: any, n: number) => (n === 1 ? baseUnitOf(p) : pluralize(baseUnitOf(p)));

// ---- the old drinks-only model ----
const hasLegacyBox = (p: any) => p?.category !== 'Bar' && (Number(p?.boxQty) || 0) >= 2 && (Number(p?.boxPrice) || 0) > 0;
const isLegacyCrate = (p: any) => hasLegacyBox(p) && p.subcategory === 'Beer';

const legacyPacks = (p: any): PackDef[] => {
  const single: PackDef = { id: 'single', label: 'Single bottle', short: 'Bottle', unit: 'bottle', size: 1, price: p.price, cost: p.cost };
  if (!hasLegacyBox(p)) return [single];
  const q = Number(p.boxQty), bp = Number(p.boxPrice), bc = Number(p.boxCost) || (p.cost || 0) * q;
  if (isLegacyCrate(p)) {
    const half = Math.floor(q / 2);
    return [
      single,
      { id: 'half', label: `Half crate (${half})`, short: 'Half crate', unit: 'half crate', size: half,
        price: Number(p.halfPrice) > 0 ? Number(p.halfPrice) : r2(bp * half / q), cost: Number(p.halfCost) > 0 ? Number(p.halfCost) : bc * half / q },
      { id: 'box', label: `Crate of ${q}`, short: 'Crate', unit: 'crate', size: q, price: bp, cost: bc },
    ];
  }
  return [single, { id: 'box', label: `Box of ${q}`, short: 'Box', unit: 'box', size: q, price: bp, cost: bc }];
};

/** The ways this product can be sold at the till, smallest first. Always starts with the single base unit. */
export const packsOf = (p: any): PackDef[] => {
  if (!Array.isArray(p?.packs)) return legacyPacks(p);
  const unit = baseUnitOf(p);
  const single: PackDef = { id: 'single', label: `Single ${unit}`, short: cap(unit), unit, size: 1, price: p.price, cost: p.cost };
  const extra = (p.packs as PackSpec[])
    .filter(s => s && Number(s.qty) >= 2 && String(s.name || '').trim())
    .map((s): PackDef => ({
      id: String(s.id), label: `${s.name.trim()} (${Number(s.qty)})`, short: s.name.trim(), unit: s.name.trim().toLowerCase(), size: Number(s.qty),
      price: Number(s.price) > 0 ? Number(s.price) : r2((Number(p.price) || 0) * Number(s.qty)),
      cost: Number(s.cost) > 0 ? Number(s.cost) : (Number(p.cost) || 0) * Number(s.qty),
    }))
    .sort((a, b) => a.size - b.size);
  return [single, ...extra];
};

export const hasBox = (p: any) => packsOf(p).length > 1;
/** The largest pack (what restock and stock counts call "a box"), or null when the item is only sold singly. */
export const bigPack = (p: any): PackDef | null => { const d = packsOf(p); return d.length > 1 ? d[d.length - 1] : null; };
export const nounOf = (p: any) => bigPack(p)?.unit || 'box';
export const nounPlural = (p: any) => pluralize(nounOf(p));

/** "10 crates" or "10 boxes + 10 bottles" */
export const boxesText = (p: any) => {
  const q = Number(p.boxQty) || bigPack(p)?.size || 1;
  const boxes = Math.floor(p.stock / q), rest = p.stock - boxes * q;
  return `${countUnit(boxes, nounOf(p))}${rest ? ` + ${rest}` : ''}`;
};
/** "240 bottles (10 boxes)" */
export const stockText = (p: any) => (hasBox(p) ? `${p.stock} ${p.unit} (${boxesText(p)})` : `${p.stock} ${p.unit}`);

// ---- editing ----
/** What the pack editor shows for a product: the new list, or the old box/crate fields turned into explicit rows. */
export const specsOf = (p: any): PackSpec[] => {
  if (Array.isArray(p?.packs)) return (p.packs as PackSpec[]).map(s => ({ ...s }));
  return legacyPacks(p).filter(d => d.id !== 'single').map(d => ({ id: d.id, name: d.short, qty: d.size, price: r2(d.price), cost: r2(d.cost) }));
};

/** Check the rows from the editor. Returns the clean list, or an error message for the owner. */
export function cleanPacks(rows: { id?: string; name: string; qty: string | number; price: string | number; cost: string | number }[], baseUnit: string): { packs: PackSpec[]; error: string } {
  const out: PackSpec[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const name = String(r.name || '').trim(), qty = parseInt(String(r.qty || 0), 10), price = parseFloat(String(r.price || 0)) || 0, cost = parseFloat(String(r.cost || 0)) || 0;
    if (!name && !qty && !price && !cost) continue; // an empty row is just ignored
    if (!name) return { packs: [], error: 'Give each pack a name (for example Crate, Roll, Box).' };
    if (!(qty >= 2)) return { packs: [], error: `"${name}" must contain 2 or more ${pluralize(baseUnit)}.` };
    if (price < 0 || cost < 0) return { packs: [], error: `"${name}" cannot have a negative price or cost.` };
    const key = name.toLowerCase();
    if (seen.has(key)) return { packs: [], error: `There are two packs called "${name}".` };
    seen.add(key);
    out.push({ id: r.id || 'pk-' + Math.random().toString(36).slice(2, 8), name, qty, price, cost });
  }
  return { packs: out, error: '' };
}

/** The fields to save on a product for a pack list: `packs`, plus the old box fields for the largest pack (see top of file). */
export function packFields(packs: PackSpec[], price: number, cost: number) {
  const big = [...packs].sort((a, b) => b.qty - a.qty)[0];
  return {
    packs,
    boxQty: big ? big.qty : 0,
    boxPrice: big ? (big.price > 0 ? big.price : r2(price * big.qty)) : 0,
    boxCost: big ? (big.cost > 0 ? big.cost : cost * big.qty) : 0,
    halfPrice: 0, halfCost: 0,
  };
}
