// Servidor MCP (stdio) de Maestria Clips v1. Mismas herramientas que mclips, desde herramientas.ts.
// Se usa la API de bajo nivel del SDK con JSON Schema para no añadir dependencias (sin zod propio).
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { ErrorMclips, lineasMotivos, type Api } from './api.ts';
import { HERRAMIENTAS, ejecutarHerramienta, type Herramienta } from './herramientas.ts';

export const VERSION_MCP = '0.1.0';

/** Tipos que se comprueban. Números y booleanos aceptan también texto: numero(), maxClips() y siNo() de herramientas.ts
 *  ya convertían «3» o «si» y dan su propio error si no valen; aquí no se rechaza nada que la herramienta sabía tratar. */
const TIPOS: Record<string, (v: unknown) => boolean> = {
  string: (v) => typeof v === 'string',
  number: (v) => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string',
  integer: (v) => Number.isInteger(v) || typeof v === 'string',
  boolean: (v) => typeof v === 'boolean' || typeof v === 'string',
  object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
};

/** Comprueba los argumentos contra el inputSchema que anuncia tools/list (additionalProperties: false, tipos y enum).
 *  Un argumento mal escrito no se ignora en silencio: se dice cuál y no se llama a la app. Lo que falta lo dice cada
 *  herramienta con su propio mensaje; publicar y limpiar_publicado (confirmación siempre) solo leen el token y
 *  explican la vista previa si falta, así que no pasan por aquí. */
export function erroresDeEsquema(h: Herramienta, args: Record<string, unknown>): string | null {
  if (h.confirmacion === 'siempre') return null;
  const { properties } = h.esquema;
  for (const [k, v] of Object.entries(args)) {
    const p = properties[k];
    if (!p) return `«${k}» no es un argumento de ${h.nombre}. Admite: ${Object.keys(properties).join(', ') || 'ninguno'}.`;
    // undefined y null: la herramienta los trata como «no dado» (opcional()) o da su propio error, como antes.
    if (v === undefined || v === null) continue;
    // Sin type o con uno que no está en TIPOS (p. ej. array): se acepta sin comprobar el tipo.
    const comprobar = p.type ? TIPOS[p.type] : undefined;
    if (comprobar && !comprobar(v)) return `«${k}» debe ser de tipo ${p.type}.`;
    if (p.enum && !p.enum.includes(v as string)) return `«${k}» debe ser uno de: ${p.enum.join(', ')}.`;
  }
  return null;
}

export function crearServidorMcp(api: Api): Server {
  const servidor = new Server(
    { name: 'maestria-clips', version: VERSION_MCP },
    {
      capabilities: { tools: {} },
      instructions:
        'Herramientas de Maestria Clips en este equipo. Publicar siempre va en dos pasos: vista_previa_publicacion, ' +
        'enseñar la vista previa a la persona y, solo si dice que sí, publicar con su token_confirmacion. ' +
        'Lo que gasta créditos (buscar_competencia) también devuelve primero una vista previa. Limpiar lo publicado borra archivos: ' +
        'vista_previa_limpieza, enseñarla y, solo si dice que sí, limpiar_publicado con su token_confirmacion. ' +
        'Los restos (ediciones huérfanas, trabajos fallidos) igual: vista_previa_restos y, con su sí, limpiar_restos con el token. ' +
        'editar_con_chat gasta una llamada a Claude y tiene un tope diario: si sabes qué cambiar, usa cambiar_edicion. ' +
        'Carruseles: crear_carrusel desde Instagram, generar_carrusel, corregir_slide, describir_carrusel y rehacer_ficha_carrusel gastan (ScrapeCreators, Codex o Claude): ' +
        'sin token devuelven la vista previa con el gasto; enséñasela a la persona y, solo si dice que sí, repite con su token_confirmacion. ' +
        'sacar_jugo gasta llamadas a Claude (hasta el doble si hay que reintentar): igual, vista previa y, con su sí, el token.',
    },
  );

  servidor.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: HERRAMIENTAS.map((h) => ({ name: h.nombre, description: h.descripcion, inputSchema: h.esquema })),
  }));

  servidor.setRequestHandler(CallToolRequestSchema, async (peticion) => {
    const { name, arguments: args } = peticion.params;
    try {
      const h = HERRAMIENTAS.find((x) => x.nombre === name);
      const malos = h ? erroresDeEsquema(h, (args ?? {}) as Record<string, unknown>) : null;
      if (malos) throw new ErrorMclips('dato_malo', malos);
      const r = await ejecutarHerramienta(name, (args ?? {}) as Record<string, unknown>, api);
      return { content: [{ type: 'text' as const, text: JSON.stringify(r ?? null, null, 2) }] };
    } catch (e) {
      // El código y el campo (regla 41) dicen a Claude qué argumento corregir; el trabajo (H45), qué edición seguir.
      // Regla 54: el tope del chat (cuándo se reinicia) y los motivos de un cambio que no vale.
      const mensaje =
        e instanceof ErrorMclips
          ? `${e.message} (código: ${e.codigo}${e.campo ? `; campo: ${e.campo}` : ''}${e.trabajo_id ? `; trabajo: ${e.trabajo_id}` : ''}` +
            `${e.tope !== undefined ? `; tope: ${e.tope}` : ''}${e.reinicia_en ? `; reinicia_en: ${e.reinicia_en}` : ''}` +
            `${e.falta?.length ? `; falta: ${e.falta.join(', ')}` : ''})${lineasMotivos(e)}${(e.avisos_ficha ?? []).map((a) => `\n  - ${a}`).join('')}`
          : 'Error inesperado en la herramienta.';
      return { isError: true, content: [{ type: 'text' as const, text: mensaje }] };
    }
  });

  return servidor;
}
