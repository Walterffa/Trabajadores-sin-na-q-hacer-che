// Configuración pública del proyecto Supabase.
// La clave publishable puede estar en el frontend; nunca pongás service_role aquí.
const SUPABASE_URL = "https://vzdquuzmjaahurkswiig.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_wnw4otQJ5yt2aOrNZYZMLg_IyQGlKtA";

if (!window.supabase) {
  console.error("No se cargó Supabase JS. Revisá tu conexión a internet.");
}
const db = window.supabase?.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);