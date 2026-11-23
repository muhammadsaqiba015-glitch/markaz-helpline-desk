import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function fillTemplate(template: string, params: Record<string, any>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) =>
    params[key] !== undefined ? String(params[key]) : ''
  );
}

async function callTrackingProtocol(protocol: any, orderId: string): Promise<any> {
  try {
    const params: Record<string, any> = {};
    for (const p of (protocol.ai_protocol_params || [])) {
      const name = p.param_name.toLowerCase();
      if (name.includes('order') || name.includes('tracking') || name.includes('id')) {
        params[p.param_name] = orderId;
      }
    }

    const url = fillTemplate(protocol.endpoint_url, params);
    const method = (protocol.method || 'GET').toUpperCase();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(protocol.headers || {}),
    };

    let body: string | undefined;
    if (method !== 'GET' && protocol.body_template) {
      body = fillTemplate(protocol.body_template, params);
    }

    const res = await fetch(url, { method, headers, body });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { raw: text };
    }
  } catch (err: any) {
    return { error: err.message };
  }
}

function buildFollowUpMessage(ticket: any, orderData: any): string {
  const orderStatus = orderData?.status || orderData?.order_data?.status || null;
  const courier = orderData?.courier || orderData?.order_data?.courier || null;
  const lastUpdate = orderData?.lastUpdateDate || orderData?.order_data?.lastUpdateDate || null;

  const dateStr = lastUpdate
    ? new Date(lastUpdate).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  if (orderData?.error || (!orderStatus && !courier)) {
    return `📦 Follow-up on your ticket ${ticket.ticket_number}:\n\nHum ne aap ke order ${ticket.order_id} ka status check kiya lekin abhi tracking available nahi hai. Agar aap ka masla hal nahi hua to neeche "Reopen Ticket" button dabayein aur agent aap ki madad karega.`;
  }

  return `📦 Follow-up on your ticket ${ticket.ticket_number}:\n\nAap ke order ${ticket.order_id} ka latest update:\n\n• Status: ${orderStatus || 'N/A'}\n• Courier: ${courier || 'N/A'}${dateStr ? `\n• Last Update: ${dateStr}` : ''}\n\nAgar aap ka masla hal ho gaya hai to koi action ki zaroorat nahi. Agar abhi bhi koi problem hai to neeche "Reopen Ticket" button dabayein — agent priority par handle karega.`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // ── 1. Find all pending follow-up tickets ────────────────────────────────
    const { data: tickets, error: ticketsError } = await supabase
      .from('tickets')
      .select('id, ticket_number, order_id, issue_type, reseller_name')
      .eq('followup_status', 'pending')
      .lte('followup_at', new Date().toISOString())
      .limit(50);

    if (ticketsError) throw ticketsError;

    if (!tickets || tickets.length === 0) {
      return new Response(JSON.stringify({ processed: 0, message: 'No tickets due for follow-up' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ── 2. Get the tracking protocol ─────────────────────────────────────────
    const { data: protocols } = await supabase
      .from('ai_protocols')
      .select('*, ai_protocol_params(*)')
      .eq('is_active', true)
      .or('name.ilike.%track%,trigger_description.ilike.%track%,name.ilike.%order%')
      .limit(1);

    const trackingProtocol = protocols?.[0] || null;

    // ── 3. Process each ticket ───────────────────────────────────────────────
    let processed = 0;
    let failed = 0;

    for (const ticket of tickets) {
      try {
        // Call tracking API
        let orderData: any = {};
        if (trackingProtocol && ticket.order_id) {
          orderData = await callTrackingProtocol(trackingProtocol, ticket.order_id);
        }

        // Build the follow-up message
        const followUpText = buildFollowUpMessage(ticket, orderData);

        // Post the message into the ticket thread
        const { error: msgError } = await supabase.from('messages').insert({
          ticket_id: ticket.id,
          sender_type: 'agent',
          sender_name: 'Markaz AI Follow-up',
          message: followUpText,
          attachment_url: null,
        });

        if (msgError) {
          console.error(`[followup] msg insert failed for ${ticket.ticket_number}:`, msgError);
          failed++;
          continue;
        }

        // Mark follow-up as sent + update latest_message fields
        const { error: updateError } = await supabase
          .from('tickets')
          .update({
            followup_status: 'sent',
            latest_message: followUpText.slice(0, 200),
            latest_message_at: new Date().toISOString(),
            latest_message_sender: 'agent',
          })
          .eq('id', ticket.id);

        if (updateError) {
          console.error(`[followup] ticket update failed for ${ticket.ticket_number}:`, updateError);
          failed++;
          continue;
        }

        processed++;
      } catch (err: any) {
        console.error(`[followup] error processing ${ticket.ticket_number}:`, err.message);
        failed++;
      }
    }

    return new Response(
      JSON.stringify({ processed, failed, total: tickets.length }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('[followup] fatal error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
