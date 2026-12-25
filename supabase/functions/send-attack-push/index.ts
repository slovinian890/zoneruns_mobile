// For versions of the app from before migration 054, which call this after a
// competitive run. The database now sends "under attack" pushes itself, through
// send-push. This sends whatever is still waiting, usually nothing. Each alert
// is handed out once, so nobody gets it twice.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendAttackPushes } from "../_shared/attackPush.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    await sendAttackPushes(admin);
    return new Response(null, { status: 204, headers: corsHeaders });
  } catch (e) {
    console.error("send-attack-push exception:", e);
    return new Response(null, { status: 500, headers: corsHeaders });
  }
});
