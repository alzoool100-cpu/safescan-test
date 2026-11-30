// Scheduled (see netlify.toml): runs every 2 minutes on the live site.
// When an owner's car status (e.g. "short errand · 10 min") ends, send ONE push:
// "Your status ended — extend?" with quick extend buttons.
const { createClient } = require('@supabase/supabase-js');

const BASE = process.env.APP_BASE_URL || 'https://calm-chebakia-9ddff4.netlify.app';

exports.handler = async () => {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  const now = Date.now();
  // Only statuses that ended in the last 15 minutes (older ones are not worth a push)
  const from = new Date(now - 15 * 60000).toISOString();
  const to = new Date(now).toISOString();

  const { data: vehicles, error } = await supabase
    .from('vehicles')
    .select('id, user_id, status_note, status_until, status_expiry_notified')
    .not('status_note', 'is', null)
    .gte('status_until', from)
    .lte('status_until', to)
    .or('status_expiry_notified.is.null,status_expiry_notified.eq.false')
    .limit(200);

  if (error) {
    console.error('status-expiry query error:', error.message);
    return { statusCode: 200, body: 'query_error' };
  }

  let sent = 0;
  for (const v of vehicles || []) {
    // Mark first, so a slow push never causes a duplicate on the next run
    const { error: markErr } = await supabase
      .from('vehicles').update({ status_expiry_notified: true }).eq('id', v.id);
    if (markErr) { console.error('mark error:', markErr.message); continue; }

    const { data: profile } = await supabase
      .from('profiles').select('onesignal_sub_id').eq('id', v.user_id).maybeSingle();
    const targeting = profile?.onesignal_sub_id
      ? { include_subscription_ids: [profile.onesignal_sub_id] }
      : { include_aliases: { external_id: [v.user_id] } };

    const text = `انتهت حالة «${(v.status_note || '').slice(0, 40)}». هل تريد التمديد؟`;
    try {
      const res = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: { 'Authorization': `Key ${process.env.ONESIGNAL_REST_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          app_id: process.env.ONESIGNAL_APP_ID,
          target_channel: 'push',
          ...targeting,
          headings: { en: '⏱ WAQEN', ar: '⏱ واجن' },
          contents: { en: text, ar: text },
          // Tapping the notification opens the extend options on the dashboard
          url: `${BASE}/dashboard.html?status_expired=1`,
          // Buttons appear on Android/desktop; iPhone shows the notification only (tap opens the options)
          web_buttons: [
            { id: 'ext10', text: '+10 دقائق', url: `${BASE}/dashboard.html?extend=10` },
            { id: 'ext30', text: '+30 دقيقة', url: `${BASE}/dashboard.html?extend=30` },
          ],
          priority: 10,
          ttl: 900,
        }),
      });
      if (res.ok) sent++;
      else console.error('onesignal status', res.status, await res.text());
    } catch (e) {
      console.error('push error:', e.message);
    }
  }

  return { statusCode: 200, body: JSON.stringify({ checked: (vehicles || []).length, sent }) };
};
