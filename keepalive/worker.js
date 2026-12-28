export default {
  async scheduled(_event, env) {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/ping`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: '{}',
    });
    // a failure shows as a failed run in the Cloudflare dashboard
    if (!res.ok) throw new Error(`Supabase ping failed: ${res.status} ${await res.text()}`);
    console.log('pinged', await res.text());
  },
};
