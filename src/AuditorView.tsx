import React, { useState } from 'react';
import { buildStaffRecords, dayKey } from './drawers';
import { downloadExcel } from './exportExcel';

const TABS = ['Summary', 'To check', 'Sales', 'Money out', 'Cash', 'Stock', 'Credit'] as const;
const PAY: Record<string, string> = { cash: 'Cash', mobile: 'Mobile money', card: 'Card', credit: 'On credit' };
const methodOf = (x: any) => x.method || x.paymentMethod || 'cash';
const when = (ts: number) => new Date(ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const add = (list: any[], f: (x: any) => number) => list.reduce((a, x) => a + (f(x) || 0), 0);
const off = (v: any) => typeof v === 'number' && Math.abs(v) >= 0.005;

type Line = { key: string; title: string; detail: string; value: string; bad?: boolean; ts?: number };

/** A list of records, newest first, shown 50 at a time. */
function List({ title, lines, empty = 'Nothing in these dates.' }: { title: string; lines: Line[]; empty?: string }) {
  const [shown, setShown] = useState(50);
  const sorted = [...lines].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
      <h2 className="font-bold text-slate-100 mb-1">{title} ({lines.length})</h2>
      {!lines.length && <p className="text-sm text-slate-500">{empty}</p>}
      {sorted.slice(0, shown).map(l => (
        <div key={l.key} className="flex justify-between gap-3 py-2 border-t border-slate-800 text-sm select-text">
          <div className="min-w-0 break-words"><p className="text-slate-200">{l.title}</p><p className="text-xs text-slate-500">{l.detail}</p></div>
          <p className={'font-bold whitespace-nowrap ' + (l.bad ? 'text-rose-400' : 'text-slate-100')}>{l.value}</p>
        </div>
      ))}
      {sorted.length > shown && <button onClick={() => setShown(shown + 50)} className="w-full py-2 text-sm font-bold text-amber-400">Show more</button>}
    </section>
  );
}

/** Read-only records for an auditor. Nothing here can change anything. */
export default function AuditorView(p: any) {
  const { money } = p;
  const today = dayKey(Date.now());
  const [fromDay, setFrom] = useState(today.slice(0, 8) + '01'); // this month so far
  const [toDay, setTo] = useState(today);
  const [tab, setTab] = useState<typeof TABS[number]>('Summary');
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');

  const from = new Date(`${fromDay}T00:00:00`).getTime(), to = new Date(`${toDay}T23:59:59.999`).getTime();
  const within = (ts: number) => ts >= from && ts <= to;
  const inRange = (list: any[], key = 'ts') => list.filter(x => within(x[key]));

  const sales = inRange(p.sales);
  const refunds = inRange(p.refunds);
  const voided = new Set(p.expenses.filter((e: any) => e.kind === 'void').map((e: any) => e.voidOf));
  const moneyOut = inRange(p.expenses).filter(e => e.kind !== 'void');
  const spent = moneyOut.filter(e => e.kind !== 'stockbuy' && !voided.has(e.id));
  const pays = inRange(p.creditPayments);
  const cancelled = new Set(p.creditPayments.filter((x: any) => x.kind === 'void').map((x: any) => x.voidOf));
  const shifts = inRange(p.closedShifts, 'closedAt');
  const moves = inRange(p.stockLog);
  const staffRows = buildStaffRecords({ drawers: p.drawers, open: Object.values(p.openDrawers || {}) as any[], sales: p.sales, staff: p.staff, from })
    .flatMap(r => r.rows.filter(x => x.openedAt <= to).map(x => ({ ...x, name: r.name })));

  const saleLine = (s: any): Line => ({
    key: s.id, ts: s.ts, title: `${s.txId} · ${(s.items || []).map((i: any) => `${i.qty} × ${i.name}`).join(', ')}`,
    detail: [when(s.ts), s.cashier, PAY[methodOf(s)], s.customer, s.discountAmount ? `discount ${money(s.discountAmount)}` : ''].filter(Boolean).join(' · '),
    value: money(s.total),
  });
  const refundLines: Line[] = refunds.map(r => ({
    key: r.id, ts: r.ts, title: `Refund on ${r.txId}: ${r.reason || 'no reason given'}`,
    detail: [when(r.ts), `by ${r.by}`, PAY[r.method], `sold by ${p.sales.find((s: any) => s.id === r.saleId)?.cashier || 'unknown'}`].join(' · '), value: money(r.amount), bad: true,
  }));
  const outLines: Line[] = moneyOut.map(e => ({
    key: e.id, ts: e.ts, title: [e.kind === 'stockbuy' ? 'Stock bought' : e.category, e.payee, e.note].filter(Boolean).join(' · '),
    detail: [when(e.ts), e.by, `paid from ${e.paidFrom}`, voided.has(e.id) ? 'CANCELLED' : '', e.afterClose ? 'entered after shift close' : ''].filter(Boolean).join(' · '),
    value: money(e.amount), bad: voided.has(e.id),
  }));
  const drawerLines: Line[] = staffRows.map(d => ({
    key: d.id, ts: d.ts, title: `${d.name}${d.noCount ? ': sold without a counted drawer' : d.open ? ': drawer still open' : ''}`,
    detail: d.expected === null ? `${when(d.openedAt)} · sales ${money(d.salesTotal)}` : `${when(d.openedAt)} · should be ${money(d.expected)}, counted ${money(d.counted || 0)}${off(d.mobileVariance) ? ` · mobile money out by ${money(d.mobileVariance!)}` : ''}`,
    value: off(d.variance) ? `✗ ${d.variance! < 0 ? 'short' : 'over'} ${money(Math.abs(d.variance!))}` : d.verdict === 'ok' ? '✓ accurate' : 'not counted',
    bad: off(d.variance) || off(d.mobileVariance) || d.noCount,
  }));
  const shiftLines: Line[] = shifts.map(s => ({
    key: s.id, ts: s.closedAt, title: `Shift closed by ${s.closedBy}`,
    detail: [when(s.closedAt), `${s.count} sales`, off(s.cashVariance) ? `cash out by ${money(s.cashVariance)}` : s.cashVariance === null ? 'cash not counted' : 'cash accurate',
      off(s.mobileVariance) ? `mobile money out by ${money(s.mobileVariance)}` : '', s.shrinkageUnits ? `${s.shrinkageUnits} units missing (${money(s.shrinkageValue)})` : ''].filter(Boolean).join(' · '),
    value: money(s.total), bad: off(s.cashVariance) || off(s.mobileVariance) || s.shrinkageUnits > 0,
  }));
  const moveLines: Line[] = moves.map(m => ({
    key: m.id, ts: m.ts, title: `${m.name}: ${m.type === 'restock' ? 'delivery' : m.type === 'adjust_out' ? 'taken off' : 'added'}${m.reason ? ` (${m.reason})` : ''}`,
    detail: [when(m.ts), m.by, m.note, `cost ${money((m.cost || 0) * m.qty)}`].filter(Boolean).join(' · '),
    value: `${m.type === 'adjust_out' ? '-' : '+'}${m.qty}`, bad: m.type === 'adjust_out',
  }));
  const nameOf = (id: string) => p.customers.find((c: any) => c.id === id)?.name;
  const payLines: Line[] = pays.filter(x => x.kind === 'creditpay').map(x => ({
    key: x.id, ts: x.ts, title: `Payment from ${x.customerName || nameOf(x.customerId)}`,
    detail: [when(x.ts), x.by, PAY[x.method], cancelled.has(x.id) ? 'CANCELLED' : ''].filter(Boolean).join(' · '), value: money(x.amount), bad: cancelled.has(x.id),
  }));
  const owing: Line[] = p.customers.map((c: any) => ({ key: c.id, title: c.name, detail: 'owed today', value: money(p.ledger.get(c.id)?.balance || 0), ts: p.ledger.get(c.id)?.balance || 0 }))
    .filter((l: Line) => (l.ts || 0) > 0.005);
  const stockNow: Line[] = p.products.map((x: any) => ({ key: x.id, title: x.name, detail: `cost ${money(x.cost)} · sells at ${money(x.price)}`, value: `${x.stock} left`, bad: x.stock <= x.minThreshold }));

  // Everything an auditor would want explained
  const exceptions: Line[] = [
    ...drawerLines.filter(l => l.bad), ...shiftLines.filter(l => l.bad), ...refundLines,
    ...outLines.filter(l => l.bad), ...moveLines.filter(l => l.bad), ...payLines.filter(l => l.bad),
    ...sales.filter(s => s.discountAmount > 0).map(s => ({ ...saleLine(s), key: `disc-${s.id}`, bad: true })),
  ];

  const sold = add(sales, s => s.total), refunded = add(refunds, r => r.amount), expensesTotal = add(spent, e => e.amount);
  const summary: [string, string][] = [
    [`Sales (${sales.length})`, money(sold)],
    ...Object.entries(PAY).map(([id, label]) => [`  ${label}`, money(add(sales.filter(s => methodOf(s) === id), s => s.total))] as [string, string]),
    ['Refunds', money(refunded)], ['Expenses', money(expensesTotal)], ['Sales less refunds and expenses', money(sold - refunded - expensesTotal)],
    ['Stock bought with drawer cash', money(add(moneyOut.filter(e => e.kind === 'stockbuy' && !voided.has(e.id)), e => e.amount))],
    ['Credit payments received', money(add(pays.filter(x => x.kind === 'creditpay' && !cancelled.has(x.id)), x => x.amount))],
    ['Stock on hand, at cost (today)', money(add(p.products, x => x.stock * x.cost))],
    ['Customers owe (today)', money(add(owing, l => l.ts!))],
  ];

  const q = search.trim().toLowerCase();
  const found = sales.map(saleLine).filter(l => !q || `${l.title} ${l.detail} ${l.value}`.toLowerCase().includes(q));
  const exportAll = async () => {
    setMsg('Preparing the file...');
    try { await downloadExcel({ currency: p.currency, businessName: p.shop, exportedBy: p.name, staffNames: p.staff.map((s: any) => s.name), workspace: p.workspace }); setMsg(''); }
    catch (e: any) { setMsg(`Could not export: ${e?.message || e}`); }
  };
  const btn = 'px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-200';
  const field = 'w-full min-w-0 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100';

  return (
    <div className="app-bg h-screen overflow-y-auto bg-slate-950 text-slate-100">
      <div className="max-w-2xl mx-auto p-3 space-y-3">
        <header>
          <h1 className="font-extrabold text-lg break-words">{p.shop}</h1>
          <p className="text-xs text-slate-400">{p.name} · Auditor, view only · {p.syncLabel}</p>
          <div className="flex flex-wrap gap-2 mt-2"><button className={btn} onClick={exportAll}>Export all to Excel</button><button className={btn} onClick={p.onRefresh}>Refresh</button><button className={btn} onClick={p.onLogout}>Sign out</button></div>
          {msg && <p className="text-xs text-amber-400 mt-1">{msg}</p>}
        </header>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-slate-400">From<input type="date" className={field} value={fromDay} max={toDay} onChange={e => e.target.value && setFrom(e.target.value)} /></label>
          <label className="text-xs text-slate-400">To<input type="date" className={field} value={toDay} min={fromDay} onChange={e => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <nav className="flex gap-2 overflow-x-auto scrollbar-none">
          {TABS.map(t => <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 rounded-xl text-sm font-bold whitespace-nowrap ${tab === t ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 text-slate-300'}`}>{t}{t === 'To check' && exceptions.length ? ` (${exceptions.length})` : ''}</button>)}
        </nav>
        {tab === 'Summary' && <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
          {summary.map(([a, b]) => <div key={a} className="flex justify-between gap-3 text-sm"><span className="text-slate-400 whitespace-pre">{a}</span><span className="font-bold whitespace-nowrap">{b}</span></div>)}
          <p className="text-[11px] text-slate-500">This is not profit: the cost of goods sold is not taken off.</p>
        </section>}
        {tab === 'To check' && <List title="Needs an explanation" lines={exceptions} empty="Nothing unusual in these dates." />}
        {tab === 'Sales' && <>
          <input className={field} placeholder="Find a receipt, item, staff or customer" value={search} onChange={e => setSearch(e.target.value)} />
          <List title="Sales" lines={found} />
          <List title="Refunds" lines={refundLines} />
        </>}
        {tab === 'Money out' && <List title="Expenses and stock bought" lines={outLines} />}
        {tab === 'Cash' && <><List title="Staff drawers" lines={drawerLines} /><List title="Closed shifts" lines={shiftLines} /></>}
        {tab === 'Stock' && <><List title="Deliveries and corrections" lines={moveLines} /><List title="Stock today" lines={stockNow} /></>}
        {tab === 'Credit' && <><List title="Customers who owe" lines={owing} empty="Nobody owes." /><List title="Credit payments" lines={payLines} /></>}
      </div>
    </div>
  );
}
