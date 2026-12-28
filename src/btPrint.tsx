/**
 * Receipt printing to a paired Bluetooth (classic / SPP) thermal printer, using ESC/POS over Web Serial.
 * Works in Chrome (Android 138+ and desktop) over HTTPS. Not in the Android WebView, iOS, or for BLE-only printers.
 */
import { useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Bluetooth } from 'lucide-react';
import { BusinessInfo, EMPTY_BUSINESS } from './brand';

const serial = () => (navigator as any).serial;
let port: any = null;

// Inside the Android app there is no Web Serial: a small native plugin does the sending.
const native = Capacitor.getPlatform() === 'android';
const BtPrinter = registerPlugin<{
  list(): Promise<{ devices: { name: string; address: string }[] }>;
  print(o: { address: string; data: string }): Promise<void>;
}>('BtPrinter');
const SAVED = 'bt-printer';
const savedPrinter = () => { try { return localStorage.getItem(SAVED) || ''; } catch { return ''; } };
const base64 = (b: Uint8Array) => btoa(Array.from(b, x => String.fromCharCode(x)).join(''));

// Cheap printers only understand plain ASCII.
const ascii = (v: unknown) => String(v ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\u00a0|\u202f/g, ' ').replace(/[·•]/g, '-').replace(/[^\x20-\x7e\n]/g, '');

export function receiptBytes(r: any): Uint8Array {
  const b: BusinessInfo = { ...EMPTY_BUSINESS, ...(r.business || {}) };
  const cols = b.paper === '58' ? 32 : 48;
  const m = r.money as (n: any) => string;
  const out: number[] = [];
  const raw = (...x: number[]) => { out.push(...x); };
  const text = (s: string) => { for (const c of ascii(s)) out.push(c.charCodeAt(0)); raw(10); };
  const wrap = (s: unknown) => { for (const part of ascii(s).split('\n')) for (let i = 0; i < Math.max(1, part.length); i += cols) text(part.slice(i, i + cols)); };
  const row = (a: string, v: string) => {
    a = ascii(a); v = ascii(v);
    if (a.length + v.length + 1 > cols) { wrap(a); text(v.padStart(cols)); } else text(a + v.padStart(cols - a.length));
  };
  const align = (n: 0 | 1) => raw(0x1b, 0x61, n);
  const bold = (on: boolean) => raw(0x1b, 0x45, on ? 1 : 0);
  const rule = () => text('-'.repeat(cols));

  raw(0x1b, 0x40); // reset
  align(1); bold(true); wrap(r.businessName); bold(false);
  [b.tagline, b.address, b.phone, b.email, b.website, b.tpin && 'TPIN: ' + b.tpin, b.vatNo && 'VAT Reg: ' + b.vatNo, b.hours]
    .filter(Boolean).forEach(wrap);
  rule(); bold(true); wrap(b.docTitle); bold(false); align(0);
  row('No.', String(r.txId));
  row('Date', `${r.date} ${r.timestamp}`);
  if (b.showCashier && r.cashier) row('Served by', r.cashier);
  if (r.customer && r.customer !== 'Walk-In Guest') row('Customer', r.customer);
  rule();
  for (const i of r.items || []) {
    wrap(i.name + (i.variant ? ` (${i.variant})` : ''));
    row(`  ${i.qty} x ${m(i.price)}`, m(i.price * i.qty));
  }
  rule();
  if (b.showItemCount) row('Items', String((r.items || []).reduce((n: number, i: any) => n + (Number(i.qty) || 0), 0)));
  row('Subtotal', m(r.subtotal));
  if (r.discountAmount) row('Discount', '-' + m(r.discountAmount));
  if (r.tax) row(`VAT (${r.taxPct}%)`, m(r.tax));
  bold(true); row('TOTAL', m(r.grandTotal)); bold(false);
  if (r.vat) row('VAT included', m(r.vat));
  if (r.paymentMethod === 'credit') {
    row('Paid by', 'ON CREDIT');
    if (r.credit?.customerName) row('Account', r.credit.customerName);
    if (r.credit?.dueDate) row('Pay by', r.credit.dueDate);
  } else row('Paid by', r.paymentMethod || '');
  if (r.tendered != null) { row('Cash received', m(r.tendered)); row('Change', m(r.change || 0)); }
  rule(); align(1);
  if (b.payNote) wrap(b.payNote);
  if (b.signature !== 'none') {
    text(''); text(''); text('_'.repeat(24)); text('Customer signature');
    if (b.signature === 'both') { text(''); text(''); text('_'.repeat(24)); text('Authorised signature / stamp'); }
  }
  if (b.policy) wrap(b.policy);
  if (r.footer) wrap(r.footer);

  const qr = ascii(b.qrMode === 'receipt' ? `${r.businessName}\nReceipt ${r.txId}\nTotal ${m(r.grandTotal)}`
    : b.qrMode !== 'none' ? (b.qrText || '').trim() : '');
  if (qr) {
    const k = (...x: number[]) => raw(0x1d, 0x28, 0x6b, ...x);
    const n = qr.length + 3;
    k(3, 0, 49, 67, 6);                       // module size
    k(3, 0, 49, 69, 49);                      // error correction M
    k(n & 255, n >> 8, 49, 80, 48, ...Array.from(qr, c => c.charCodeAt(0)));
    k(3, 0, 49, 81, 48);                      // print
    raw(10);
    if (b.qrCaption) wrap(b.qrCaption);
  }
  if (r.product) wrap(r.product);
  raw(10, 10, 10, 10);
  return new Uint8Array(out);
}

async function send(data: Uint8Array) {
  if (!port) port = (await serial().getPorts())[0] || (await serial().requestPort());
  try {
    if (!port.writable) await port.open({ baudRate: 9600 });
    const writer = port.writable.getWriter();
    try {
      for (let i = 0; i < data.length; i += 256) {
        await writer.write(data.slice(i, i + 256));
        await new Promise(res => setTimeout(res, 30)); // small printers drop data sent too fast
      }
    } finally { writer.releaseLock(); }
  } catch (e) {
    // Forget the printer so the next tap shows the picker again.
    try { await port.close(); } catch { /* not open */ }
    try { await port.forget(); } catch { /* unsupported */ }
    port = null;
    throw e;
  }
}

export function BtPrintButton({ receipt }: { receipt: () => any }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [printers, setPrinters] = useState<{ name: string; address: string }[] | null>(null);
  if (!native && !serial()) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); }
    catch (e: any) { if (e?.name !== 'NotFoundError') setError(native && e?.message ? e.message : 'Could not print. Check the printer is on and paired, then tap again.'); }
    finally { setBusy(false); }
  };
  const choose = async () => {
    const { devices } = await BtPrinter.list();
    if (!devices.length) throw new Error("Pair the printer in the phone's Bluetooth settings first.");
    setPrinters(devices);
  };
  const toPrinter = async (address: string) => {
    await BtPrinter.print({ address, data: base64(receiptBytes(receipt())) });
    try { localStorage.setItem(SAVED, address); } catch { /* ask again next time */ }
    setPrinters(null);
  };
  const print = () => run(async () => {
    if (!native) return send(receiptBytes(receipt()));
    if (savedPrinter()) return toPrinter(savedPrinter());
    await choose();
  });
  return (
    <div className="space-y-1">
      <button onClick={print} disabled={busy} className="w-full py-2.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5">
        <Bluetooth className="h-4 w-4" /> {busy ? 'Printing…' : 'Print to Bluetooth printer'}
      </button>
      {printers?.map(p => (
        <button key={p.address} disabled={busy} onClick={() => run(() => toPrinter(p.address))} className="w-full py-2 rounded-xl bg-slate-800 text-slate-100 text-xs font-bold">{p.name || p.address}</button>
      ))}
      {native && !printers && savedPrinter() && <button onClick={() => run(choose)} className="text-[11px] text-slate-400 underline">Change printer</button>}
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}
