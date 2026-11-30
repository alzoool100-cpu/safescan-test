const { createClient } = require('@supabase/supabase-js');
const { randomUUID, createHash } = require('crypto');

exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': process.env.APP_ORIGIN || 'https://calm-chebakia-9ddff4.netlify.app',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };

  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: '{}' };

  try {
    const { sticker_id, message, fingerprint } = JSON.parse(event.body || '{}');
    if (!sticker_id) return { statusCode: 400, headers, body: JSON.stringify({ error: 'missing sticker_id' }) };

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

    const { data: sticker } = await supabase.from('stickers').select('vehicle_id, status').eq('id', sticker_id).maybeSingle();
    if (!sticker) { console.log('sticker not found:', sticker_id); return { statusCode: 200, headers, body: JSON.stringify({ error: 'no_sticker' }) }; }
    if (sticker.status !== 'active') { return { statusCode: 200, headers, body: JSON.stringify({ error: 'owner_inactive' }) }; }

    const { data: vehicle } = await supabase.from('vehicles').select('user_id, is_active').eq('id', sticker.vehicle_id).maybeSingle();
    if (!vehicle) { console.log('vehicle not found'); return { statusCode: 200, headers, body: JSON.stringify({ error: 'no_vehicle' }) }; }

    if (!vehicle.is_active) {
      return { statusCode: 200, headers, body: JSON.stringify({ error: 'owner_inactive' }) };
    }

    const { data: profile } = await supabase.from('profiles')
      .select('onesignal_sub_id, is_admin_blocked, blocked_ips')
      .eq('id', vehicle.user_id).maybeSingle();

    if (profile?.is_admin_blocked) {
      return { statusCode: 200, headers, body: JSON.stringify({ error: 'blocked' }) };
    }

    // C3: use IP as fallback identifier so rate limits apply even without a fingerprint
    const ip = (event.headers['x-nf-client-connection-ip'] || (event.headers['x-forwarded-for'] || '').split(',')[0] || '').trim();
    // The IP itself is never stored — only a salted one-way hash (privacy / PDPL)
    const ipHash = ip
      ? createHash('sha256').update((process.env.IP_HASH_SALT || process.env.SUPABASE_URL || 'waqen') + '|' + ip).digest('hex').slice(0, 32)
      : null;
    const identifier = fingerprint || ip || 'unknown';

    // Block check: fingerprint-based only (owner blocks specific visitors)
    if (fingerprint) {
      let blocked = [];
      try { blocked = JSON.parse(profile?.blocked_ips || '[]'); } catch (e) {}
      if (blocked.includes(fingerprint)) {
        return { statusCode: 200, headers, body: JSON.stringify({ error: 'blocked' }) };
      }
    }

    // Rate limit: always enforced — max 3 messages per identifier per sticker per hour
    const oneHourAgo = new Date(Date.now() - 3600000).toISOString();
    const { count } = await supabase.from('scan_logs')
      .select('*', { count: 'exact', head: true })
      .eq('sticker_id', sticker_id)
      .eq('visitor_fingerprint', identifier)
      .gte('created_at', oneHourAgo);
    if (count >= 3) {
      return { statusCode: 200, headers, body: JSON.stringify({ error: 'rate_limited' }) };
    }

    // Second layer: per-network limits, so changing the browser fingerprint does not bypass the limit.
    // Limits are generous because many phones can share one mobile-carrier IP.
    let ipColumnReady = false;
    if (ipHash) {
      const perSticker = await supabase.from('scan_logs')
        .select('*', { count: 'exact', head: true })
        .eq('sticker_id', sticker_id)
        .eq('visitor_ip_hash', ipHash)
        .gte('created_at', oneHourAgo);
      if (!perSticker.error) {
        ipColumnReady = true;
        if ((perSticker.count || 0) >= 6) {
          return { statusCode: 200, headers, body: JSON.stringify({ error: 'rate_limited' }) };
        }
        const allStickers = await supabase.from('scan_logs')
          .select('*', { count: 'exact', head: true })
          .eq('visitor_ip_hash', ipHash)
          .gte('created_at', oneHourAgo);
        if (!allStickers.error && (allStickers.count || 0) >= 20) {
          return { statusCode: 200, headers, body: JSON.stringify({ error: 'rate_limited' }) };
        }
      }
    }

    const sessionToken = randomUUID();

    const newLog = {
      sticker_id,
      visitor_message: (message || '').substring(0, 500),
      session_token: sessionToken,
      status: 'pending',
      visitor_fingerprint: identifier,
    };
    // Only write the hash once the column exists, so sending never breaks before the migration
    if (ipColumnReady && ipHash) newLog.visitor_ip_hash = ipHash;

    const { error: logError } = await supabase.from('scan_logs').insert([newLog]);

    if (logError) {
      console.error('scan_logs insert error:', logError);
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'db_error' }) };
    }

    const pushBody = message ? message.substring(0, 80) : 'زائر أرسل رسالة لمركبتك';
    const targeting = profile?.onesignal_sub_id
      ? { include_subscription_ids: [profile.onesignal_sub_id] }
      : { include_aliases: { external_id: [vehicle.user_id] } };

    console.log('targeting method:', profile?.onesignal_sub_id ? 'subscription_id' : 'external_id');

    const res = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Authorization': `Key ${process.env.ONESIGNAL_REST_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        app_id: process.env.ONESIGNAL_APP_ID,
        target_channel: 'push',
        ...targeting,
        headings: { en: '🚗 WAQEN', ar: '🚗 واجن' },
        contents: { en: pushBody, ar: pushBody },
        url: `${process.env.APP_BASE_URL || 'https://calm-chebakia-9ddff4.netlify.app'}/dashboard.html?ns=1`,
        priority: 10,
        android_visibility: 1,
        ttl: 86400,
        chrome_web_sound: { url: `${process.env.APP_BASE_URL || 'https://calm-chebakia-9ddff4.netlify.app'}/notification.mp3` },
      }),
    });

    const result = await res.json();
    const recipients = result.recipients ?? 0;
    console.log('OneSignal result:', JSON.stringify(result), '| target user_id:', vehicle.user_id);
    if (!recipients) console.warn('0 recipients — OneSignal.login() may not be linked for user:', vehicle.user_id);

    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, session_token: sessionToken, recipients, errors: result.errors }) };

  } catch (err) {
    console.error('send-push error:', err.message);
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
