import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { reseller_id } = await req.json();

    if (!reseller_id) {
      return new Response(JSON.stringify({ error: 'reseller_id required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Validate reseller_id exists in our system
    const { data: existing } = await supabase
      .from('tickets')
      .select('reseller_id')
      .eq('reseller_id', reseller_id)
      .limit(1)
      .maybeSingle();

    // Also accept resellers with a profile even if no tickets yet
    const { data: profile } = await supabase
      .from('reseller_profiles')
      .select('reseller_id')
      .eq('reseller_id', reseller_id)
      .maybeSingle();

    if (!existing && !profile) {
      return new Response(JSON.stringify({ error: 'Invalid reseller' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Use a stable synthetic email so the same reseller always gets the same user
    const email = `reseller_${reseller_id}@markaz-helpline.internal`;

    // Try to find existing auth user for this reseller
    const { data: users } = await supabase.auth.admin.listUsers();
    const existingUser = users?.users?.find(u => u.email === email);

    let userId: string;

    if (existingUser) {
      userId = existingUser.id;
      // Ensure app_metadata is current
      await supabase.auth.admin.updateUserById(userId, {
        app_metadata: { reseller_id },
      });
    } else {
      // Create a new user for this reseller
      const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
        email,
        email_confirm: true,
        app_metadata: { reseller_id },
      });
      if (createError) throw createError;
      userId = newUser.user!.id;
    }

    // Generate a session (access + refresh tokens)
    const { data: session, error: sessionError } = await supabase.auth.admin.createSession({
      user_id: userId,
    } as any);

    if (sessionError || !session) throw sessionError ?? new Error('No session');

    return new Response(
      JSON.stringify({
        access_token: (session as any).session?.access_token ?? (session as any).access_token,
        refresh_token: (session as any).session?.refresh_token ?? (session as any).refresh_token,
        reseller_id,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (err: any) {
    console.error('[reseller-auth]', err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
