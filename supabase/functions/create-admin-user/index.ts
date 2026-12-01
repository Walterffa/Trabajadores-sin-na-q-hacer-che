import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return respond(405, { error: "Método no permitido." });
  }

  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return respond(401, { error: "Iniciá sesión para continuar." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Falta configuración secreta requerida en la Edge Function.");
    return respond(500, { error: "La función no está configurada en Supabase." });
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(token);
  if (userError || !userData.user) {
    return respond(401, { error: "La sesión no es válida o ya expiró." });
  }

  const { data: callerProfile, error: profileError } = await callerClient
    .from("profiles")
    .select("role")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("No se pudo verificar el rol del solicitante.", profileError);
    return respond(500, { error: "No se pudo verificar el rol de la cuenta." });
  }
  if (callerProfile?.role !== "admin") {
    return respond(403, { error: "Solo un administrador puede crear otra cuenta de administrador." });
  }

  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return respond(400, { error: "El cuerpo de la solicitud no es JSON válido." });
  }

  const fullName = typeof input.full_name === "string" ? input.full_name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!fullName || fullName.length > 120) {
    return respond(400, { error: "Ingresá un nombre de hasta 120 caracteres." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return respond(400, { error: "Ingresá un correo electrónico válido." });
  }
  if (password.length < 8 || password.length > 128) {
    return respond(400, { error: "La contraseña debe tener entre 8 y 128 caracteres." });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: createdUser, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName }
  });
  if (createError) {
    return respond(400, { error: createError.message });
  }
  if (!createdUser.user) {
    return respond(500, { error: "Supabase no devolvió la cuenta creada." });
  }

  const { error: upsertError } = await adminClient.from("profiles").upsert({
    id: createdUser.user.id,
    full_name: fullName,
    role: "admin",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }, { onConflict: "id" });
  if (upsertError) {
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(createdUser.user.id);
    if (deleteError) {
      console.error("No se pudo limpiar la cuenta tras fallar su perfil.", deleteError);
    }
    console.error("No se pudo crear el perfil de administrador.", upsertError);
    return respond(500, {
      error: deleteError
        ? "Se creó la cuenta de acceso, pero no se pudo asignar el perfil administrador ni limpiar la cuenta. Contactá al administrador del proyecto."
        : "No se pudo guardar el perfil administrador; se canceló la creación de la cuenta."
    });
  }

  return respond(201, {
    id: createdUser.user.id,
    email: createdUser.user.email,
    full_name: fullName,
    role: "admin"
  });
});
