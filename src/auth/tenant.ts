import { supabase, STORE_ID } from '../sync/supabase';

/** One business a person belongs to, with their role IN THAT business (the same person can be staff in one and owner in another). */
export interface Membership { businessId: string; name: string; type: string; role: 'owner' | 'staff' | 'auditor' }

/**
 * The business that existed before multi-business support. Its cloud store id is kept as the business id, so all its
 * data stays where it is, and its device storage keeps the old 'retail' prefix so nothing saved on a device is lost.
 */
export const LEGACY_BUSINESS_ID = `${STORE_ID}-retail`;
export const LEGACY_WORKSPACE = 'retail';

/** Prefix for everything this business stores on the device, so two businesses on one device never mix. */
export const workspaceKey = (businessId: string) => (businessId === LEGACY_BUSINESS_ID ? LEGACY_WORKSPACE : `b-${businessId}`);

export const normalizeMemberships = (raw: any): Membership[] =>
  (Array.isArray(raw) ? raw : []).filter(m => m && m.businessId).map(m => ({
    businessId: String(m.businessId), name: String(m.name || 'My business'), type: String(m.type || 'other'), role: m.role === 'owner' || m.role === 'auditor' ? m.role : 'staff',
  }));

/** The businesses the signed-in person belongs to (row-level security already limits this to their own memberships). */
export async function fetchMemberships(userId: string): Promise<Membership[]> {
  const { data, error } = await supabase!.from('memberships')
    .select('business_id, role, businesses(name, business_type)').eq('user_id', userId).order('created_at'); // oldest first: the first shop needs no extra password
  if (error) throw error;
  return normalizeMemberships((data || []).map((r: any) => ({
    businessId: r.business_id, role: r.role, name: r.businesses?.name, type: r.businesses?.business_type,
  })));
}

/** Sign-up step: creates the business and makes the caller its owner (server function create_business). */
export async function createBusiness(name: string, type: string): Promise<string> {
  const { data, error } = await supabase!.rpc('create_business', { p_name: name, p_type: type });
  if (error) throw error;
  return String(data);
}

/** The people in one business (for the Team screen and for dropping removed people from this device). */
export async function fetchTeam(businessId: string) {
  const { data, error } = await supabase!.from('memberships')
    .select('user_id, role, profiles(email, name)').eq('business_id', businessId);
  if (error) throw error;
  return (data || []).map((r: any) => ({ id: r.user_id, role: r.role as Membership['role'], email: r.profiles?.email || '', name: r.profiles?.name || '' }))
    .sort((a: any, b: any) => (a.email || '').localeCompare(b.email || ''));
}
