import { useEffect, useState } from 'react';
import { supabase } from './sync/supabase';

const GRACE_DAYS = 7, WARN_DAYS = 5;

/** Has this shop paid? The last answer is kept on the phone, so it still applies without internet. */
export function useSubscription(storeId: string) {
  const key = `sub:${storeId}`;
  const read = () => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const [info, setInfo] = useState<any>(read);
  const [, tick] = useState(0);
  useEffect(() => {
    setInfo(read());
    const check = async () => {
      tick(n => n + 1); // the date may have changed
      if (!supabase || !navigator.onLine) return;
      const { data, error } = await supabase.rpc('my_business_status', { b: storeId });
      if (error) return; // keep what we knew
      const row = data?.[0] || null;
      const del = await supabase.rpc('my_shop_deletion', { b: storeId });
      const next = !del.error && del.data ? { ...row, deletion: del.data } : row;
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage full */ }
      setInfo(next);
    };
    check();
    const timer = setInterval(check, 5 * 60000);
    window.addEventListener('online', check);
    window.addEventListener('subscription-check', check);
    return () => { clearInterval(timer); window.removeEventListener('online', check); window.removeEventListener('subscription-check', check); };
  }, [storeId]);

  let daysLeft: number | null = null;
  if (info?.paid_until) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    daysLeft = Math.round((new Date(`${info.paid_until}T00:00:00`).getTime() - today.getTime()) / 86400000);
  }
  const blocked = !!info?.deletion || !!info?.suspended || (daysLeft !== null && daysLeft < -GRACE_DAYS);
  const notice = info?.deletion ? `This shop is closed and will be deleted on or after ${info.deletion}. The owner can cancel in Team.`
    : blocked ? 'Subscription expired or suspended. New sales are stopped. Your records are safe; contact your provider.'
    : daysLeft === null || daysLeft > WARN_DAYS ? ''
    : daysLeft >= 0 ? `Subscription ends ${daysLeft === 0 ? 'today' : `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}.`
    : `Subscription ended. Sales stop in ${GRACE_DAYS + daysLeft + 1} day(s).`;
  return { blocked, notice };
}
