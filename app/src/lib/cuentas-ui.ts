// Lógica pura de la pantalla Cuentas (A1). Sin navegador, para poder probarla en entorno node.

/** Cuerpo de POST /api/cuentas: siempre Instagram; usuario sin @ ni espacios; el id de Zernio solo si se escribió. */
export function cuerpoCuenta(usuario: string, zernio: string): { red: "instagram"; usuario: string; zernio_cuenta_id?: string } {
  const cuerpo: { red: "instagram"; usuario: string; zernio_cuenta_id?: string } = { red: "instagram", usuario: usuario.trim().replace(/^@/, "") };
  if (zernio.trim()) cuerpo.zernio_cuenta_id = zernio.trim();
  return cuerpo;
}

// B2 · ubicación (regla 20).
export interface CamposUbicacion { ciudad: string; estado: string; pais: string; codigo: string; latitud: string; longitud: string }

const aNumero = (v: string): number | null => {
  const t = v.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
};

/**
 * Cuerpo de POST /api/ubicaciones; null si la latitud o la longitud no son números. Las dos vacías valen (diseño 2026-12-19:
 * sin coordenadas el vídeo sale sin GPS). Los límites los comprueba la API.
 */
export function cuerpoUbicacion(c: CamposUbicacion): Record<string, string | number> | null {
  const cuerpo: Record<string, string | number> = { ciudad: c.ciudad.trim(), pais: c.pais.trim() };
  if (c.latitud.trim() || c.longitud.trim()) {
    const latitud = aNumero(c.latitud);
    const longitud = aNumero(c.longitud);
    if (latitud === null || longitud === null) return null;
    Object.assign(cuerpo, { latitud, longitud });
  }
  if (c.estado.trim()) cuerpo.estado = c.estado.trim();
  if (c.codigo.trim()) cuerpo.codigo = c.codigo.trim();
  return cuerpo;
}

export function textoUbicacion(u: { ciudad: string; estado: string | null; pais: string }): string {
  return [u.ciudad, u.estado, u.pais].filter(Boolean).join(", ");
}

/** Valor del selector de ubicación de una cuenta: "" = usar la de la marca (null en la API). */
export function ubicacionElegida(valor: string): string | null {
  return valor || null;
}
