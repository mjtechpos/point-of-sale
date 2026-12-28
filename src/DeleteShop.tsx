import React, { useEffect, useState } from 'react';
import { supabase } from './sync/supabase';

/** Owner-only, online shops: ask for the shop to be deleted in 30 days, or cancel that. */
export default function DeleteShop({ storeId, shopName }: { storeId: string; shopName: string }) {
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { supabase?.rpc('my_shop_deletion', { b: storeId }).then(r => { if (!r.error) setDue(r.data); }); }, [storeId]);
  if (!supabase) return null;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg('');
    try { await fn(); } catch (e: any) { setMsg(e?.message || String(e)); } finally { setBusy(false); }
  };
  const request = () => run(async () => {
    const { data } = await supabase!.auth.getUser();
    const login = await supabase!.auth.signInWithPassword({ email: data.user!.email!, password });
    if (login.error) throw login.error;
    const r = await supabase!.rpc('request_shop_deletion', { b: storeId, typed_name: name });
    if (r.error) throw r.error;
    setDue(r.data); setPassword('');
    window.dispatchEvent(new Event('subscription-check'));
  });
  const cancel = () => run(async () => {
    const r = await supabase!.rpc('cancel_shop_deletion', { b: storeId });
    if (r.error) throw r.error;
    setDue(null); setMsg('Deletion cancelled. Close and reopen the app.');
    window.dispatchEvent(new Event('subscription-check'));
  });
  const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100';
  return (
    <div className="space-y-2 pt-2 border-t border-slate-800">
      {due ? <>
        <p className="text-xs text-rose-400">This shop is closed and will be deleted on or after {due}.</p>
        <button disabled={busy} onClick={cancel} className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 text-sm font-bold">Cancel deletion</button>
      </> : !open ? <button onClick={() => setOpen(true)} className="w-full py-2 text-sm font-bold text-rose-400">Delete shop</button> : <>
        <p className="text-xs text-slate-400">New sales stop now. After 30 days all this shop's records are deleted for good. Before you continue, sync every phone and export to Excel.</p>
        <label className="block text-xs text-slate-300">To confirm, type <b className="text-slate-100 select-all">{shopName}</b> below.
          <input className={input + ' mt-1'} autoComplete="off" autoCapitalize="off" spellCheck={false} value={name} onChange={e => setName(e.target.value)} />
        </label>
        <input className={input} type="password" placeholder="Your sign-in password" value={password} onChange={e => setPassword(e.target.value)} />
        <button disabled={busy || name !== shopName || !password} onClick={request} className="w-full py-2.5 rounded-xl bg-rose-600 disabled:opacity-50 text-white text-sm font-bold">Delete in 30 days</button>
      </>}
      {msg && <p className="text-xs text-amber-400">{msg}</p>}
    </div>
  );
}
