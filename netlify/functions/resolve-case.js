// Visitor confirms whether the issue was resolved, plus an optional 3-level rating.
// This is the first real measurement of the North Star: resolved situations per month.
const { createClient } = require('@supabase/supabase-js');

exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': process.env.APP_ORIGIN || 'https://calm-chebakia-9ddff4.netlify.app',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: '{}' };

  try {
    const { token, resolved, rating } = JSON.parse(event.body || '{}');
    if (!token || typeof token !== 'string') {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'missing token' }) };
    }

    const update = {};
    if (typeof resolved === 'boolean') {
      update.visitor_resolved = resolved;
      update.visitor_resolved_at = new Date().toISOString();
    }
    if (rating !== undefined && rating !== null) {
      const r = Number(rating);
      if (![1, 2, 3].includes(r)) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'invalid rating' }) };
      }
      update.visitor_rating = r;
    }
    if (!Object.keys(update).length) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'nothing to update' }) };
    }

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

    // Only an existing session can be updated, identified by its secret session token
    const { data: row } = await supabase
      .from('scan_logs')
      .select('id')
      .eq('session_token', token)
      .maybeSingle();
    if (!row) return { statusCode: 200, headers, body: JSON.stringify({ error: 'not_found' }) };

    const { error } = await supabase.from('scan_logs').update(update).eq('id', row.id);
    if (error) {
      console.error('resolve-case update error:', error.message);
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'db_error' }) };
    }

    return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
  } catch (err) {
    console.error('resolve-case error:', err.message);
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'server_error' }) };
  }
};
