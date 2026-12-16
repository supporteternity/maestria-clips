// Edge Function `invitar` (/functions/v1/invitar): email de invitación con el enlace para unirse (V2-FR-012, 094).
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y SUPABASE_ANON_KEY los pone la plataforma. Toda la lógica, en manejador.ts.
import { crearManejador } from './manejador.ts';

const manejar = crearManejador({ env: Deno.env.toObject() });

Deno.serve(async (req) => {
  try {
    return await manejar(req);
  } catch (e) {
    console.error('[invitar]', (e as Error)?.message ?? String(e));
    return Response.json({ error: 'error_interno', mensaje: 'Algo salió mal en el servidor.' }, { status: 500 });
  }
});
