import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const ok = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data; };

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return reply({ error: 'Sign in first' }, 401);
    if (!ok(await db.from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle())) return reply({ error: 'Not an admin' }, 403);
    // the token was verified above; require the two-factor level
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (claims.aal !== 'aal2') return reply({ error: 'Two-factor code required' }, 403);

    const { action, businessId, amount, months, reference, suspended, date } = await req.json();
    const log = async (what: string) => ok(await db.from('platform_log').insert({ admin_id: user.id, action: what, business_id: businessId }));

    if (action === 'pay') {
      ok(await db.rpc('platform_add_payment', { b: businessId, amt: Number(amount), m: Number(months), ref: String(reference || '') }));
      await log(`payment ${amount} for ${months} month(s)`);
    } else if (action === 'suspend') {
      ok(await db.from('platform_accounts').upsert({ business_id: businessId, suspended: !!suspended }));
      await log(suspended ? 'suspend' : 'reactivate');
    } else if (action === 'setDate') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return reply({ error: 'Choose a date' }, 400);
      ok(await db.from('platform_accounts').upsert({ business_id: businessId, paid_until: date }));
      await log(`paid until set to ${date}`);
    } else if (action === 'cancelDeletion') {
      ok(await db.from('platform_deletions').update({ cancelled_at: new Date().toISOString() }).eq('business_id', businessId).is('cancelled_at', null).is('purged_at', null));
      await log('cancel deletion');
    } else if (action === 'purge') {
      const orphans = ok(await db.rpc('platform_purge_shop', { b: businessId })) as any[];
      let failed = 0;
      for (const id of orphans) if ((await db.auth.admin.deleteUser(typeof id === 'string' ? id : id.platform_purge_shop)).error) failed++;
      await log(`shop deleted${failed ? `; ${failed} login(s) need removing by hand` : ''}`);
    } else if (action !== 'list') return reply({ error: 'Unknown action' }, 400);

    const businesses = ok(await db.from('businesses').select('id,name,business_type,created_at').order('created_at', { ascending: false })) as any[];
    const accounts = ok(await db.from('platform_accounts').select('*')) as any[];
    const payments = ok(await db.from('platform_payments').select('*').order('paid_at', { ascending: false }).limit(1000)) as any[];
    const history = ok(await db.from('platform_log').select('action,business_id,at').order('at', { ascending: false }).limit(50)) as any[];
    const deletions = ok(await db.from('platform_deletions').select('*').is('cancelled_at', null).is('purged_at', null).order('due_on')) as any[];
    const rows = await Promise.all(businesses.map(async b => {
      const members = ok(await db.from('memberships').select('role, profiles(name,email)').eq('business_id', b.id)) as any[];
      const last = ok(await db.from('sales').select('created_at').eq('store_id', b.id).order('created_at', { ascending: false }).limit(1)) as any[];
      const a = accounts.find(x => x.business_id === b.id);
      return {
        ...b, payments: payments.filter(p => p.business_id === b.id).slice(0, 12),
        ownerEmails: members.filter(m => m.role === 'owner').map(m => m.profiles?.email).filter(Boolean), users: members.length, lastSale: last[0]?.created_at || null, paidUntil: a?.paid_until || null, suspended: !!a?.suspended,
        owners: members.filter(m => m.role === 'owner').map(m => `${m.profiles?.name || ''} ${m.profiles?.email || ''}`.trim()),
      };
    }));
    return reply({ rows, history, deletions });
  } catch (e) {
    return reply({ error: (e as Error).message }, 500);
  }
});
