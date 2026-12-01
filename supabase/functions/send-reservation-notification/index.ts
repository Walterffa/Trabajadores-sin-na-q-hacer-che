import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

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
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond(405, { error: "Método no permitido." });

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return respond(401, { error: "Iniciá sesión para continuar." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    console.error("Falta configuración de Supabase en la Edge Function.");
    return respond(500, { error: "La función no está configurada en Supabase." });
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(token);
  if (userError || !userData.user) return respond(401, { error: "La sesión no es válida o expiró." });

  let input: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return respond(400, { error: "El cuerpo de la solicitud debe ser un objeto JSON." });
    }
    input = body as Record<string, unknown>;
  } catch {
    return respond(400, { error: "El cuerpo de la solicitud no es JSON válido." });
  }

  const action = input.action;
  const { data: profile, error: profileError } = await callerClient
    .from("profiles")
    .select("role")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("No se pudo verificar el rol del solicitante.", profileError);
    return respond(500, { error: "No se pudo verificar el rol de la cuenta." });
  }

  if (action === "get-vapid-key") {
    if (!["worker", "admin"].includes(profile?.role)) {
      return respond(403, { error: "Solo el personal puede activar las notificaciones." });
    }
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    if (!publicKey) return respond(500, { error: "No se configuró la clave pública VAPID." });
    return respond(200, { publicKey });
  }

  const reservationCode = typeof input.reservation_code === "string" ? input.reservation_code : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reservationCode)) {
    return respond(400, { error: "El código de reserva no es válido." });
  }

  const { data: reservation, error: reservationError } = await callerClient
    .from("reservations")
    .select("id,status,expires_at")
    .eq("reservation_code", reservationCode)
    .eq("customer_id", userData.user.id)
    .maybeSingle();
  if (reservationError) {
    console.error("No se pudo verificar la reserva para enviar notificaciones.", reservationError);
    return respond(500, { error: "No se pudo verificar la reserva." });
  }
  if (!reservation || reservation.status !== "pending" || new Date(reservation.expires_at) <= new Date()) {
    return respond(404, { error: "No se encontró una reserva vigente de esta cuenta." });
  }

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  if (!serviceRoleKey || !publicKey || !privateKey || !subject) {
    console.error("Falta configuración de claves de Web Push en la Edge Function.");
    return respond(500, { error: "Las notificaciones de fondo no están configuradas." });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: subscriptions, error: subscriptionsError } = await adminClient
    .from("staff_push_subscriptions")
    .select("endpoint,subscription");
  if (subscriptionsError) {
    console.error("No se pudieron leer las suscripciones push del personal.", subscriptionsError);
    return respond(500, { error: "No se pudieron consultar las notificaciones del personal." });
  }
  if (!subscriptions?.length) return respond(200, { sent: false, delivered: 0 });

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const payload = JSON.stringify({
    title: "TechNova · nueva reserva",
    body: "Hay una nueva reserva para recoger en tienda. Abrí el panel para revisarla.",
    url: "/trabajador.html#reservationCenter",
    tag: `reservation-${reservation.id}`
  });
  const deliveries = await Promise.all(subscriptions.map(async subscription => {
    try {
      await webpush.sendNotification(subscription.subscription, payload);
      return true;
    } catch (error) {
      console.error("Falló la entrega de una notificación push.", error);
      return false;
    }
  }));
  const delivered = deliveries.filter(Boolean).length;
  if (!delivered) return respond(502, { error: "No se pudo entregar la notificación a los dispositivos suscritos." });
  return respond(200, { sent: true, delivered });
});
