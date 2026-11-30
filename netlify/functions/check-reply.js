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
    const { token } = JSON.parse(event.body || '{}');
    if (!token) return { statusCode: 400, headers, body: JSON.stringify({ error: 'missing token' }) };

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

    const { data } = await supabase
      .from('scan_logs')
      .select('visitor_message, owner_response, status, show_phone_to_visitor, sticker_id')
      .eq('session_token', token)
      .maybeSingle();

    if (!data) return { statusCode: 200, headers, body: JSON.stringify({ found: false }) };

    // Resolution fields are read separately so this keeps working before the new columns exist
    let resolution = { visitor_resolved: null, visitor_rating: null };
    try {
      const { data: r, error: rErr } = await supabase
        .from('scan_logs')
        .select('visitor_resolved, visitor_rating')
        .eq('session_token', token)
        .maybeSingle();
      if (!rErr && r) resolution = r;
    } catch (e) {}

    // Reply time (for the visitor's countdown); read separately for the same reason
    let ownerRepliedAt = null;
    try {
      const { data: t, error: tErr } = await supabase
        .from('scan_logs')
        .select('owner_replied_at')
        .eq('session_token', token)
        .maybeSingle();
      if (!tErr && t) ownerRepliedAt = t.owner_replied_at;
    } catch (e) {}

    return { statusCode: 200, headers, body: JSON.stringify({
      visitor_resolved: resolution.visitor_resolved,
      visitor_rating: resolution.visitor_rating,
      owner_replied_at: ownerRepliedAt,
      found: true,
      visitor_message: data.visitor_message,
      owner_response: data.owner_response || null,
      status: data.status,
      show_phone_to_visitor: data.show_phone_to_visitor || false,
      sticker_id: data.sticker_id,
    }) };

  } catch (err) {
    console.error('check-reply error:', err.message);
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
