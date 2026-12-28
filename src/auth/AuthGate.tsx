import logo from '../assets/logo.png';
import React, { useEffect, useState } from 'react';
import PasswordInput from './PasswordInput';
import { BRAND, DEVELOPER, EMPTY_BUSINESS } from '../brand';
import { Zap, Sun, Moon } from 'lucide-react';
import { usePersistentCollection, usePersistentState } from '../storage';
import { supabase } from '../sync/supabase';
import { hashPassword, newSalt, uid } from './crypto';
import { BUSINESS_TYPES, configForType } from '../presets';
import { LEGACY_BUSINESS_ID, Membership, createBusiness, fetchMemberships, fetchTeam, normalizeMemberships, workspaceKey } from './tenant';
import TermsAgree, { TERMS_VERSION } from '../terms';

export type Role = 'owner' | 'staff' | 'auditor';
export interface User { id: string; email: string; name: string; role: Role }

/**
 * The businesses a cached account belongs to. Accounts saved on a device BEFORE multi-business support have no list:
 * they all belonged to the one business that existed then, with the role they had.
 */
const membershipsOf = (acc: any): Membership[] =>
  acc?.memberships === undefined
    ? [{ businessId: LEGACY_BUSINESS_ID, name: 'My business', type: 'komboni', role: acc?.role === 'owner' ? 'owner' : 'staff' }]
    : normalizeMemberships(acc.memberships);

// Owner recovery code: lets the OWNER set a new password on this device with no internet or email.
// Change it per venue with VITE_OWNER_RECOVERY_CODE in .env (default below).
const OWNER_RECOVERY_CODE = ((import.meta.env.VITE_OWNER_RECOVERY_CODE as string | undefined) || '2026DC').trim();
const norm = (s: string) => s.trim().toLowerCase();
const isNetworkError = (e: any) => !navigator.onLine || e?.name === 'AuthRetryableFetchError' || /fetch|network|timeout/i.test(e?.message || '');

/**
 * Sign-in screen in front of the whole app.
 *  • Many businesses can use this app. A person belongs to one or more businesses, with a role in EACH (owner or staff).
 *    After signing in they pick the business (skipped when there is only one). Pick the ROLE (Owner or Staff) first:
 *    an account can only enter as Owner where it IS an owner; an owner may also enter as Staff.
 *  • Sign-up creates a login AND a business, and the creator becomes its owner.
 *  • Cloud mode (Supabase configured): email + password checked online, then cached on the device so the same person
 *    can sign in OFFLINE later. Local mode (no Supabase): first run creates the owner on this device.
 *  • Forgot password: emailed 6-digit code, or the owner recovery code (offline).
 */
export default function AuthGate({ theme, onToggleTheme, children }: {
  theme: string; onToggleTheme: () => void; children: (auth: any) => React.ReactNode;
}) {
  const [staff, setStaff] = usePersistentCollection('staff', []);
  const [business, setLocalBusiness] = usePersistentState('business', EMPTY_BUSINESS);
  const [, setLocalConfig] = usePersistentState(`${workspaceKey(LEGACY_BUSINESS_ID)}:config`, null as any); // offline-only install: the shop's catalog preset // the single-business (offline-only) install's name, for the sign-in title
  const bizName = supabase ? '' : (business?.name || '').trim();
  const [session, setSession] = usePersistentState('auth:session', null);
  // After sign-in: no business yet (create one) or several (pick one). Not saved: it is decided again at every sign-in.
  const [pending, setPending] = useState<{ acc: any; mode: 'setup' | 'pick' | 'unlock'; m?: Membership; role?: Role; unset?: boolean; forgot?: boolean } | null>(null);
  const [shopPw, setShopPw] = useState('');
  const [accPw, setAccPw] = useState('');
  const [newBiz, setNewBiz] = usePersistentState('auth:newBusiness', { email: '', name: '', type: '' }); // typed at sign-up, used after the email is confirmed
  const [bizForm, setBizForm] = useState({ name: '', type: '' });
  const [asRole, setAsRole] = useState<Role>('owner') // only owners get this choice; team members always open as staff;
  const [screen, setScreen] = useState<'login' | 'recover' | 'signup'>('login');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [method, setMethod] = useState<'email' | 'owner'>(supabase ? 'email' : 'owner');
  const [fails, setFails] = usePersistentState('auth:recoveryFails', { count: 0, until: 0 });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // Cloud mode: whenever the device is online, mirror the cloud list of people of the business that is open. A person removed in the
  // Team screen is dropped from this device (so they cannot sign in offline any more), and names / roles changed by the owner are picked up.
  // The signed-in person's own list of businesses is refreshed too, and if they lost access to this one they are signed out.
  const sessionBiz: string = session ? (session.businessId || LEGACY_BUSINESS_ID) : '';
  useEffect(() => {
    if (!supabase || !session) return;
    let stop = false;
    const refresh = async () => {
      if (!navigator.onLine) return;
      try {
        const [mine, team] = await Promise.all([fetchMemberships(session.id), fetchTeam(sessionBiz)]);
        if (stop) return;
        const live = new Map<string, any>(team.map((p: any) => [p.id, p]));
        setStaff((prev: any[]) => {
          const next = prev.flatMap((s: any) => {
            let ms = membershipsOf(s);
            if (s.id === session.id) { if (mine.length) ms = mine; }   // never wipe the signed-in person's list on an empty answer
            else if (ms.some(m => m.businessId === sessionBiz)) {
              const p = live.get(s.id);
              ms = p ? ms.map(m => (m.businessId === sessionBiz ? { ...m, role: p.role } : m)) : ms.filter(m => m.businessId !== sessionBiz);
              if (!p && ms.length === 0) return [];                         // removed from their only business: gone from this device
            }
            const p = live.get(s.id);
            const name = p?.name || s.name;
            const role = ms.find(m => m.businessId === sessionBiz)?.role ?? s.role;
            const same = JSON.stringify(ms) === JSON.stringify(membershipsOf(s)) && name === s.name && role === s.role && s.memberships !== undefined;
            return [same ? s : { ...s, name, role, memberships: ms }];
          });
          return next.length === prev.length && next.every((s, i) => s === prev[i]) ? prev : next;
        });
      } catch { /* offline, or the multi-business migration is not applied yet: keep what this device has */ }
    };
    refresh();
    const t = setInterval(refresh, 5 * 60000);
    window.addEventListener('online', refresh);
    return () => { stop = true; clearInterval(t); window.removeEventListener('online', refresh); };
  }, [session?.id, sessionBiz]);

  const account = session ? staff.find((s: any) => s.id === session.id) : null;
  const myBusiness = account ? membershipsOf(account).find(m => m.businessId === sessionBiz) : undefined;
  if (account && session && myBusiness) {
    const user: User = {
      id: account.id, email: account.email, name: account.name,
      role: myBusiness.role === 'auditor' ? 'auditor' : myBusiness.role === 'owner' && session.role === 'owner' ? 'owner' : 'staff', // never above the account's real role in THIS business
    };
    // the people of THIS business only, each with their role here
    const people = staff.filter((s: any) => membershipsOf(s).some(m => m.businessId === sessionBiz))
      .map((s: any) => ({ ...s, role: membershipsOf(s).find(m => m.businessId === sessionBiz)!.role }));
    const myList = membershipsOf(account);
    return <>{children({
      user, workspace: session.workspace || workspaceKey(sessionBiz), business: myBusiness, businessId: sessionBiz,
      logout: () => setSession(null),
      switchBusiness: myList.length > 1 || (supabase && myList[0]?.role === 'owner') ? () => { setSession(null); setPending({ acc: account, mode: 'pick' }); } : null,
      staff: people, setStaff,
    })}</>;
  }

  /** Save the account on this device (with a salted password hash, so the same person can sign in offline later). */
  const cacheAccount = async (u: any, pw: string): Promise<any> => {
    let salt = '', hash = '';
    try { salt = newSalt(); hash = await hashPassword(pw, salt); } catch { /* no WebCrypto: online-only login */ }
    const acc = { ...u, salt, hash, shopKeys: staff.find((s: any) => s.id === u.id)?.shopKeys };
    setStaff((prev: any[]) => [...prev.filter(s => s.id !== u.id), acc]);
    return acc;
  };

  const finishCloudLogin = async (authUser: any, mail: string, pw: string): Promise<any> => {
    const cached = staff.find((s: any) => s.id === authUser.id);
    const { data: prof } = await supabase!.from('profiles').select('name').eq('id', authUser.id).maybeSingle();
    let ms: Membership[];
    try { ms = await fetchMemberships(authUser.id); }
    catch (e: any) {
      if (!cached) throw new Error(`Could not load your businesses (${e?.message || e}). Has supabase/migrations/9_multitenant.sql been run?`);
      ms = membershipsOf(cached); // offline-ish: keep what this device already knows
    }
    return cacheAccount({
      id: authUser.id, email: mail, name: prof?.name || cached?.name || mail.split('@')[0],
      role: ms.some(m => m.role === 'owner') ? 'owner' : 'staff', memberships: ms,
    }, pw);
  };

  /** Final gate: the business and the role chosen on the sign-in screen. */
  const enterBusiness = (acc: any, m: Membership, role: Role = m.role) => {
    if (role === 'owner' && m.role !== 'owner') { setMsg('You are staff here, not the owner.'); return false; }
    // The sign-in password opens the owner's FIRST shop. Only the second shop asks for its own password.
    const firstOwned = membershipsOf(acc).find(x => x.role === 'owner');
    if (supabase && m.role === 'owner' && m.businessId !== firstOwned?.businessId) {
      setShopPw(''); setAccPw(''); setMsg(''); setPending({ acc, mode: 'unlock', m, role });
      // no password yet? ask the owner to create one straight away
      supabase.rpc('check_shop_password', { p_business: m.businessId, p_password: '' }).then(({ data }) => {
        if (data === 'unset') setPending(p => (p?.mode === 'unlock' && p.m?.businessId === m.businessId ? { ...p, unset: true } : p));
      });
      return true;
    }
    openShop(acc, m, role);
    return true;
  };

  const openShop = (acc: any, m: Membership, role: Role) => {
    setSession({ id: acc.id, businessId: m.businessId, workspace: workspaceKey(m.businessId), role });
    setPending(null); setShopPw(''); setAccPw('');
  };

  /** Check (or first set) the shop password online; a hashed copy on this device allows switching offline. */
  const unlockShop = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    const { acc, m, role, unset } = pending!;
    const id = m!.businessId;
    const saved = acc.shopKeys?.[id];
    const { data, error } = unset
      ? await supabase!.rpc('set_shop_password', { p_business: id, p_password: shopPw, p_account_password: accPw })
      : await supabase!.rpc('check_shop_password', { p_business: id, p_password: shopPw });
    if (error) {
      const offline = /fetch|network/i.test(error.message);
      if (offline && !unset && saved && (await hashPassword(shopPw, saved.salt)) === saved.hash) { openShop(acc, m!, role!); return; }
      setMsg(offline ? (saved ? 'Wrong shop password.' : 'Connect to the internet to open this shop the first time.') : error.message); return;
    }
    if (data === 'unset') { setPending({ ...pending!, unset: true }); setShopPw(''); setInfo('Create a password for this shop. It must differ from your sign-in and other shop passwords.'); return; }
    if (data === 'wrong') { setMsg('Wrong shop password.'); return; }
    const salt = newSalt();
    const next = { ...acc, shopKeys: { ...acc.shopKeys, [id]: { salt, hash: await hashPassword(shopPw, salt) } } };
    setStaff((prev: any[]) => prev.map(x => (x.id === acc.id ? next : x)));
    openShop(next, m!, role!);
  }); };

  /** After a successful sign-in: no business yet -> create one; several -> pick one; one -> straight in. */
  const proceed = (acc: any, role?: Role) => {
    const ms = membershipsOf(acc);
    if (ms.length === 0) {
      const mine = newBiz.email === acc.email;
      setBizForm({ name: mine ? newBiz.name : '', type: mine ? newBiz.type : '' });
      setPending({ acc, mode: 'setup' });
    } else if (ms.length === 1 && (role || ms[0].role !== 'owner')) enterBusiness(acc, ms[0], role); // owners choose Owner or Staff first
    else setPending({ acc, mode: 'pick' });
  };

  const offlineLogin = async (mail: string, pw: string) => {
    const acc = staff.find((s: any) => norm(s.email) === mail);
    if (!acc) { setMsg(supabase ? 'This account has not signed in on this device before. Connect to the internet to sign in the first time.' : 'Unknown account.'); return; }
    let ok = false;
    try { ok = !!acc.hash && (await hashPassword(pw, acc.salt)) === acc.hash; } catch { /* ignore */ }
    if (!ok) { setMsg('Wrong email or password.'); return; }
    proceed(acc);
  };

  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(''); setInfo(''); try { await fn(); } catch (e: any) { setMsg(e?.message || String(e)); } finally { setBusy(false); } };

  const login = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    const mail = norm(email);
    if (supabase && navigator.onLine) {
      const { data, error } = await supabase.auth.signInWithPassword({ email: mail, password });
      if (!error && data.user) { proceed(await finishCloudLogin(data.user, mail, password)); return; }
      if (error && !isNetworkError(error)) {
        // Password was reset on THIS device with the owner recovery code: cloud still has the old one.
        if (staff.find((s: any) => norm(s.email) === mail && s.localReset)) { await offlineLogin(mail, password); return; }
        setMsg(error.message); return;
      }
    }
    await offlineLogin(mail, password);
  }); };

  /** Local (no cloud) install: the first run creates the owner of the one business on this device. */
  const setupOwner = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (password.length < 6) { setMsg('Password must be at least 6 characters.'); return; }
    if (!bizForm.name.trim()) { setMsg('Enter your shop name.'); return; }
    if (!bizForm.type) { setMsg('Choose your business type.'); return; }
    setLocalBusiness({ ...EMPTY_BUSINESS, ...(business || {}), name: bizForm.name.trim() });
    setLocalConfig(configForType(bizForm.type));
    const acc = await cacheAccount({ id: uid(), email: norm(email), name: name.trim() || 'Owner', role: 'owner' }, password);
    setSession({ id: acc.id, businessId: LEGACY_BUSINESS_ID, workspace: workspaceKey(LEGACY_BUSINESS_ID), role: 'owner' });
  }); };

  /** Sign-up: a new login AND a new business. The creator is its owner. */
  const signUp = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (!supabase) return;
    if (!bizForm.name.trim()) { setMsg('Enter your shop name.'); return; }
    if (!bizForm.type) { setMsg('Choose your business type.'); return; }
    if (password.length < 6) { setMsg('Password must be at least 6 characters.'); return; }
    const mail = norm(email);
    const { data, error } = await supabase.auth.signUp({ email: mail, password, options: { data: { name: name.trim(), terms_version: TERMS_VERSION } } });
    if (error) { setMsg(error.message); return; }
    if (!data.session || !data.user) {
      // the project asks for the email to be confirmed first: remember the business, finish at the first sign-in
      setNewBiz({ email: mail, name: bizForm.name.trim(), type: bizForm.type });
      setScreen('login'); setInfo('Check your email and confirm your account, then sign in here. Your shop is set up when you sign in.');
      return;
    }
    await createBusiness(bizForm.name.trim(), bizForm.type);
    setNewBiz({ email: '', name: '', type: '' });
    proceed(await finishCloudLogin(data.user, mail, password), 'owner');
  }); };

  /** Signed in but no business yet (or "create another"): create one and become its owner. */
  const createFirst = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (!pending) return;
    if (!bizForm.name.trim()) { setMsg('Enter your shop name.'); return; }
    if (!bizForm.type) { setMsg('Choose your business type.'); return; }
    const id = await createBusiness(bizForm.name.trim(), bizForm.type);
    const ms = await fetchMemberships(pending.acc.id);
    const acc = { ...pending.acc, memberships: ms, role: 'owner' };
    setStaff((prev: any[]) => prev.map(s => (s.id === acc.id ? acc : s)));
    setNewBiz({ email: '', name: '', type: '' });
    const m = ms.find(x => x.businessId === id);
    if (m) enterBusiness(acc, m, 'owner'); else { setPending({ acc, mode: 'pick' }); }
  }); };

  const sendCode = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    const { error } = await supabase!.auth.resetPasswordForEmail(norm(email));
    if (error) { setMsg(error.message); return; }
    setStage('code'); setInfo('If that email has an account, a 6-digit code is on its way.');
  }); };

  const resetPassword = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (password.length < 6) { setMsg('New password must be at least 6 characters.'); return; }
    const mail = norm(email);
    const { data, error } = await supabase!.auth.verifyOtp({ email: mail, token: code.trim(), type: 'recovery' });
    if (error || !data.user) { setMsg(error?.message || 'The code is wrong or has expired.'); return; }
    const { error: e2 } = await supabase!.auth.updateUser({ password });
    if (e2) { setMsg(e2.message); return; }
    proceed(await finishCloudLogin(data.user, mail, password));
  }); };

  const ownerRecover = (e: React.FormEvent) => { e.preventDefault(); run(async () => {
    if (Date.now() < fails.until) { setMsg(`Too many wrong codes. Try again in ${Math.ceil((fails.until - Date.now()) / 60000)} min.`); return; }
    if (password.length < 6) { setMsg('New password must be at least 6 characters.'); return; }
    if (code.trim().toUpperCase() !== OWNER_RECOVERY_CODE.toUpperCase()) {
      const count = fails.count + 1;
      setFails(count >= 5 ? { count: 0, until: Date.now() + 10 * 60000 } : { count, until: 0 });
      setMsg('Wrong recovery code.'); return;
    }
    const acc = staff.find((s: any) => norm(s.email) === norm(email) && s.role === 'owner');
    if (!acc) { setMsg('No owner account with that email on this device.'); return; }
    const salt = newSalt();
    const hash = await hashPassword(password, salt);
    const updated = { ...acc, salt, hash, localReset: true };
    setStaff((prev: any[]) => prev.map(s => (s.id === acc.id ? updated : s)));
    setFails({ count: 0, until: 0 });
    proceed(updated, 'owner');
  }); };

  const field = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-100 mt-1 focus:outline-none focus:border-amber-500';
  const label = 'text-xs font-bold text-slate-400';
  const primary = 'w-full py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm rounded-2xl transition-colors';
  const link = 'text-xs text-amber-400 hover:underline';
  const firstRun = !supabase && staff.length === 0;
  const live = !firstRun && !pending; // the normal sign-in / recovery / sign-up forms

  const seg = (title: string, options: [string, string][], value: string, onChange: (v: string) => void) => (
    <div>
      <p className={label + ' mb-1'}>{title}</p>
      <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-sm font-bold">
        {options.map(([id, text]) => (
          <button type="button" key={id} onClick={() => onChange(id)}
            className={`flex-1 py-2 rounded-lg transition-all ${value === id ? (id === 'retail' ? 'bg-indigo-500 text-white' : 'bg-amber-500 text-slate-950') : 'text-slate-400 hover:text-slate-200'}`}>{text}</button>
        ))}
      </div>
    </div>
  );
  const rolePicker = seg('Sign in as', [['staff', 'Staff'], ['owner', 'Owner']], asRole, v => setAsRole(v as Role));

  return (
    <div className="app-bg min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 relative">
      <button onClick={onToggleTheme} className="absolute top-4 right-4 p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-100" title="Toggle light/dark">
        {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>

      <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-7 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <img src={logo} alt="MjTech" className="h-16 w-16 shrink-0 rounded-2xl bg-white object-contain shadow-lg" />
          <div>
            <h1 className="font-extrabold text-xl tracking-wide">{bizName || <>{BRAND.lead}<span className="text-amber-400">{BRAND.tail}</span></>}</h1>
            <p className="text-xs text-slate-400">{firstRun ? 'Register your shop' : pending ? (pending.mode === 'pick' ? 'Choose your shop' : pending.mode === 'unlock' ? 'Shop password' : 'Set up your shop') : screen === 'recover' ? 'Reset your password' : screen === 'signup' ? 'Register your shop' : 'Sign in to continue'}</p>
          </div>
        </div>

        

        {firstRun && (
          <form onSubmit={setupOwner} className="space-y-3">
            <div><label className={label}>Your name</label><input className={field} value={name} onChange={e => setName(e.target.value)} required /></div>
            <div><label className={label}>Email</label><input className={field} type="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>
            <div><label className={label}>Password</label><PasswordInput className={field} value={password} onChange={e => setPassword(e.target.value)} required /></div>
            <div><label className={label}>Shop name</label><input className={field} value={bizForm.name} onChange={e => setBizForm({ ...bizForm, name: e.target.value })} required /></div>
            <div><label className={label}>What type of business is it?</label>
              <select className={field} value={bizForm.type} required onChange={e => setBizForm({ ...bizForm, type: e.target.value })}>
                <option value="" disabled>Choose your business type</option>
                {BUSINESS_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <TermsAgree />
            <button className={primary} disabled={busy}>Register my shop</button>
            <p className="text-[11px] text-slate-500">You become the owner. Everything is saved on this device.</p>
          </form>
        )}

        {live && screen === 'login' && (
          <form onSubmit={login} className="space-y-3">
            <div><label className={label}>Email</label><input className={field} type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></div>
            <div><label className={label}>Password</label><PasswordInput className={field} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></div>
            <button className={primary} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <button type="button" className={link} onClick={() => { setScreen('recover'); setStage('email'); setMethod(supabase ? 'email' : 'owner'); setMsg(''); setInfo(''); setPassword(''); setCode(''); }}>Forgot password?</button>
            {supabase && (
              <div className="pt-3 mt-1 border-t border-slate-800 space-y-2 text-center">
                <p className="text-xs text-slate-400">New here? Start your own shop.</p>
                <button type="button" className="w-full py-3 rounded-2xl border border-amber-500 text-amber-400 font-extrabold text-sm hover:bg-amber-500/10"
                  onClick={() => { setScreen('signup'); setMsg(''); setInfo(''); setPassword(''); setBizForm({ name: '', type: '' }); }}>Register your shop</button>
              </div>
            )}
          </form>
        )}

        {live && screen === 'recover' && (
          <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-bold">
            {supabase && (
              <button type="button" onClick={() => { setMethod('email'); setMsg(''); setInfo(''); }}
                className={`flex-1 py-2 rounded-lg ${method === 'email' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'}`}>Email code</button>
            )}
            <button type="button" onClick={() => { setMethod('owner'); setMsg(''); setInfo(''); }}
              className={`flex-1 py-2 rounded-lg ${method === 'owner' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'}`}>Owner recovery code</button>
          </div>
        )}

        {live && screen === 'recover' && method === 'owner' && (
          <form onSubmit={ownerRecover} className="space-y-3">
            <div><label className={label}>Owner email</label><input className={field} type="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>
            <div><label className={label}>Owner recovery code</label><input className={field + ' tracking-widest font-mono uppercase'} value={code} onChange={e => setCode(e.target.value)} required /></div>
            <div><label className={label}>New password</label><PasswordInput className={field} value={password} onChange={e => setPassword(e.target.value)} required /></div>
            <button className={primary} disabled={busy}>Reset owner password</button>
            <p className="text-[11px] text-slate-500">Works without internet. This changes the password on this device only. Use the email code to change the online password too.</p>
            <button type="button" className={link} onClick={() => setScreen('login')}>Back to sign in</button>
          </form>
        )}

        {live && screen === 'recover' && method === 'email' && stage === 'email' && (
          <form onSubmit={sendCode} className="space-y-3">
            <div><label className={label}>Account email</label><input className={field} type="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>
            <button className={primary} disabled={busy}>Email me a code</button>
            <button type="button" className={link} onClick={() => setScreen('login')}>Back to sign in</button>
          </form>
        )}

        {live && screen === 'recover' && method === 'email' && stage === 'code' && (
          <form onSubmit={resetPassword} className="space-y-3">
            <div><label className={label}>6-digit code from email</label><input className={field + ' tracking-widest font-mono'} inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} required /></div>
            <div><label className={label}>New password</label><PasswordInput className={field} value={password} onChange={e => setPassword(e.target.value)} required /></div>
            <button className={primary} disabled={busy}>Set password &amp; sign in</button>
            <button type="button" className={link} onClick={() => setStage('email')}>Send a new code</button>
          </form>
        )}

        {live && screen === 'signup' && (
          <form onSubmit={signUp} className="space-y-3">
            <div><label className={label}>Your name</label><input className={field} value={name} onChange={e => setName(e.target.value)} required /></div>
            <div><label className={label}>Email</label><input className={field} type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></div>
            <div><label className={label}>Password</label><PasswordInput className={field} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required /></div>
            <div><label className={label}>Shop name</label><input className={field} value={bizForm.name} onChange={e => setBizForm({ ...bizForm, name: e.target.value })} required /></div>
            <div><label className={label}>What type of business is it?</label>
              <select className={field} value={bizForm.type} required onChange={e => setBizForm({ ...bizForm, type: e.target.value })}>
                <option value="" disabled>Choose your business type</option>
                {BUSINESS_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <TermsAgree />
            <button className={primary} disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
            <button type="button" className={link} onClick={() => { setScreen('login'); setMsg(''); }}>Back to sign in</button>
          </form>
        )}

        {pending?.mode === 'pick' && (
          <div className="space-y-2">
            {membershipsOf(pending.acc).some(m => m.role === 'owner') && rolePicker}
            <p className={label}>Which shop?</p>
            {membershipsOf(pending.acc).filter(m => asRole !== 'owner' || m.role === 'owner' || !membershipsOf(pending.acc).some(x => x.role === 'owner')).map(m => (
              <button key={m.businessId} type="button" onClick={() => enterBusiness(pending.acc, m, m.role === 'owner' ? asRole : m.role)}
                className="w-full text-left bg-slate-950 border border-slate-800 hover:border-amber-500 rounded-xl px-4 py-3 transition-colors">
                <p className="text-sm font-bold text-slate-100">{m.name}</p>
                <p className="text-[11px] text-slate-500">{m.role === 'auditor' ? 'Auditor, view only' : m.role !== 'owner' ? 'Staff' : m.businessId === membershipsOf(pending.acc).find(x => x.role === 'owner')?.businessId ? 'Main shop, opens with your sign-in password' : 'Second shop, has its own password'}</p>
              </button>
            ))}
            {supabase && membershipsOf(pending.acc).filter(m => m.role === 'owner').length < 2 && !membershipsOf(pending.acc).some(m => m.role === 'staff') && <button type="button" className={link} onClick={() => { setBizForm({ name: '', type: '' }); setPending({ acc: pending.acc, mode: 'setup' }); }}>+ Add another shop</button>}
            <button type="button" className={link + ' block'} onClick={() => { setPending(null); setScreen('login'); }}>Back to sign in</button>
          </div>
        )}

        {pending?.mode === 'unlock' && (
          <form onSubmit={unlockShop} className="space-y-3">
            <div><label className={label}>{pending.unset ? 'New password for' : 'Password for'} {pending.m!.name}</label><PasswordInput className={field} value={shopPw} onChange={e => setShopPw(e.target.value)} autoComplete="off" required minLength={6} /></div>
            {msg && <p className="text-xs text-rose-400">{msg}</p>}
            {info && <p className="text-xs text-slate-400">{info}</p>}
            {pending.forgot || /sign-in password is wrong/.test(msg) ? <div><label className={label}>Sign-in password</label><PasswordInput className={field} value={accPw} onChange={e => setAccPw(e.target.value)} /></div> : null}
            {pending.unset && !pending.forgot && <p className="text-xs text-slate-400">Choose one that differs from your sign-in and other shop passwords.</p>}
            <button type="submit" disabled={busy} className="w-full bg-amber-500 text-slate-950 font-bold rounded-xl py-3">{pending.unset ? 'Save and open' : 'Open shop'}</button>
            {!pending.unset && <button type="button" className={link} onClick={() => { setPending({ ...pending, unset: true, forgot: true }); setShopPw(''); setAccPw(''); setMsg(''); setInfo('Enter a new shop password and your sign-in password.'); }}>Forgot shop password?</button>}
            <button type="button" className={link} onClick={() => { setPending({ acc: pending.acc, mode: 'pick' }); setMsg(''); setInfo(''); }}>Back to my shops</button>
          </form>
        )}

        {pending?.mode === 'setup' && (
          <form onSubmit={createFirst} className="space-y-3">
            <p className="text-xs text-slate-400">{membershipsOf(pending.acc).length ? 'Add a new shop. You will be its owner.' : 'This account has no shop yet. Create yours, or ask the shop owner to add you.'}</p>
            <div><label className={label}>Shop name</label><input className={field} value={bizForm.name} onChange={e => setBizForm({ ...bizForm, name: e.target.value })} required /></div>
            <div><label className={label}>What type of business is it?</label>
              <select className={field} value={bizForm.type} required onChange={e => setBizForm({ ...bizForm, type: e.target.value })}>
                <option value="" disabled>Choose your business type</option>
                {BUSINESS_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <button className={primary} disabled={busy}>{busy ? 'Creating…' : 'Create my shop'}</button>
            <button type="button" className={link} onClick={() => { setPending(membershipsOf(pending.acc).length ? { acc: pending.acc, mode: 'pick' } : null); setMsg(''); }}>{membershipsOf(pending.acc).length ? 'Back' : 'Sign out'}</button>
          </form>
        )}

        {info && <p className="text-xs text-emerald-400">{info}</p>}
        {msg && <p className="text-xs text-rose-400 break-words">{msg}</p>}
        <p className="text-[11px] text-slate-500 text-center pt-2 border-t border-slate-800">
          {BRAND.product}
          <span className="block mt-1">Support: <a className="text-amber-400" href={DEVELOPER.phoneLink}>{DEVELOPER.phone}</a> · <a className="text-amber-400" href={DEVELOPER.site} target="_blank" rel="noreferrer">{DEVELOPER.siteShort}</a></span>
        </p>
      </div>
    </div>
  );
}
