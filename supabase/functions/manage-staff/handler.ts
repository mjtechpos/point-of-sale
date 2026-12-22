/**
 * Owner-only people management for ONE business of the POS. Runs on the server (Supabase Edge Function) because creating
 * and deleting login accounts needs the SECRET service-role key, which must never be inside the app.
 *
 * Request: POST { action: 'create' | 'update' | 'delete', businessId, ... }  with the signed-in user's token (Authorization header).
 *   create: { email, password, name, role? }   -> a confirmed login (or, if the email already has one, just adds it to this business)
 *   update: { id, name?, role?, password? }    -> change the ROLE in this business; rename / new password only for people who belong to no other business
 *   delete: { id }                             -> removes them from this business (the login itself is deleted only if they belong to no other business)
 * Only an owner OF THAT BUSINESS is allowed (checked here with the service key). Everyone else gets 403.
 */
export interface Env { url: string; anonKey: string; serviceKey: string }
type MakeClient = (url: string, key: string, opts?: any) => any;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: any) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function handle(req: Request, env: Env, makeClient: MakeClient): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  try {
    // 1. who is calling? (their own token, checked by Supabase)
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return reply(401, { error: 'Not signed in.' });
    const asCaller = makeClient(env.url, env.anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const { data: who, error: whoErr } = await asCaller.auth.getUser(token);
    if (whoErr || !who?.user) return reply(401, { error: 'Your sign-in has expired. Sign in again.' });
    const caller = who.user;

    const body = await req.json().catch(() => ({}));
    const businessId = String(body.businessId || '');
    if (!businessId) return reply(400, { error: 'Missing business.' });

    // 2. are they an owner OF THIS BUSINESS? (read with the service key so the answer cannot be faked)
    const admin = makeClient(env.url, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: me } = await admin.from('memberships').select('role').eq('user_id', caller.id).eq('business_id', businessId).maybeSingle();
    if (me?.role !== 'owner') return reply(403, { error: 'Only the owner can manage staff.' });

    const role = (r: any) => (r === 'owner' || r === 'auditor' ? r : 'staff');
    const membership = async (id: string) =>
      (await admin.from('memberships').select('role').eq('user_id', id).eq('business_id', businessId).maybeSingle()).data;
    const otherBusinesses = async (id: string) =>
      ((await admin.from('memberships').select('business_id').eq('user_id', id).neq('business_id', businessId)).data || []).length;

    if (body.action === 'create') {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const name = String(body.name || '').trim() || email.split('@')[0];
      if (!EMAIL.test(email)) return reply(400, { error: 'That email address does not look right.' });

      // The email may already have a login (for example the person also works for another business): then only add them here.
      const { data: existing } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
      if (existing?.id) {
        if (await membership(existing.id)) return reply(400, { error: 'That person is already in this business.' });
        const { error: mErr } = await admin.from('memberships').insert({ user_id: existing.id, business_id: businessId, role: role(body.role) });
        if (mErr) return reply(500, { error: mErr.message });
        return reply(200, { ok: true, id: existing.id, existing: true });
      }

      if (password.length < 6) return reply(400, { error: 'Password must be at least 6 characters.' });
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
      if (error || !data?.user) return reply(400, { error: /already|registered|exists/i.test(error?.message || '') ? 'That email already has an account.' : (error?.message || 'Could not create the account.') });
      // the database trigger already made the profile; set the name, then put the person in this business
      const { error: pErr } = await admin.from('profiles').upsert({ id: data.user.id, email, name }, { onConflict: 'id' });
      if (pErr) return reply(500, { error: 'Account created, but its profile could not be saved: ' + pErr.message });
      const { error: mErr } = await admin.from('memberships').insert({ user_id: data.user.id, business_id: businessId, role: role(body.role) });
      if (mErr) return reply(500, { error: 'Account created, but it could not be added to the business: ' + mErr.message });
      return reply(200, { ok: true, id: data.user.id });
    }

    if (body.action === 'update') {
      const id = String(body.id || '');
      if (!id) return reply(400, { error: 'Missing person.' });
      if (!(await membership(id))) return reply(404, { error: 'That person is not in this business.' });

      if (body.role !== undefined) {
        const next = role(body.role);
        if (id === caller.id && next !== 'owner') return reply(400, { error: 'You cannot take the owner role away from yourself.' });
        const { error } = await admin.from('memberships').update({ role: next }).eq('user_id', id).eq('business_id', businessId);
        if (error) return reply(500, { error: error.message });
      }

      // Name and password belong to the PERSON, so they can only be changed by an owner if the person works for no other business.
      const wantsName = typeof body.name === 'string' && body.name.trim();
      if (wantsName || body.password !== undefined) {
        if (id !== caller.id && (await otherBusinesses(id)) > 0) return reply(403, { error: 'This person also belongs to another business, so only they can change their name or password.' });
        if (wantsName) {
          const { error } = await admin.from('profiles').update({ name: String(body.name).trim() }).eq('id', id);
          if (error) return reply(500, { error: error.message });
        }
        if (body.password !== undefined) {
          if (String(body.password).length < 6) return reply(400, { error: 'Password must be at least 6 characters.' });
          const { error } = await admin.auth.admin.updateUserById(id, { password: String(body.password) });
          if (error) return reply(400, { error: error.message });
        }
      }
      return reply(200, { ok: true });
    }

    if (body.action === 'delete') {
      const id = String(body.id || '');
      if (!id) return reply(400, { error: 'Missing person.' });
      if (id === caller.id) return reply(400, { error: 'You cannot remove your own account.' });
      const target = await membership(id);
      if (!target) return reply(404, { error: 'That person is not in this business.' });
      if (target.role === 'owner') {
        const { data: owners } = await admin.from('memberships').select('user_id').eq('business_id', businessId).eq('role', 'owner');
        if ((owners || []).length <= 1) return reply(400, { error: 'You cannot remove the last owner.' });
      }
      const { error: dErr } = await admin.from('memberships').delete().eq('user_id', id).eq('business_id', businessId);
      if (dErr) return reply(500, { error: dErr.message });
      // The login itself goes only when they belong to no business any more.
      if ((await otherBusinesses(id)) === 0) {
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) return reply(400, { error: error.message });
      }
      return reply(200, { ok: true });
    }

    return reply(400, { error: 'Unknown action.' });
  } catch (e: any) {
    return reply(500, { error: e?.message || String(e) });
  }
}
