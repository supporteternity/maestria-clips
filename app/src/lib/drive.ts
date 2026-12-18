// S1-1: qué es un enlace de ARCHIVO de Google Drive, como `id_de_drive` del motor `descargar` (motores/descargar/ejecutar.py).
// Sin dependencias de servidor: lo usan la pantalla de envío a revisión y la app al traer una versión de otro equipo.
const ID_DRIVE = /^[A-Za-z0-9_-]{2,200}$/;

/** El id del archivo si `url` es un enlace de archivo de Drive (/file/d/<id> o /open|/uc?id=<id>); si no, null. */
export function idDeArchivoDrive(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || (u.hostname !== "drive.google.com" && u.hostname !== "docs.google.com") || u.username || u.password || u.port) return null;
  const m = /^\/file\/d\/([^/]+)/.exec(u.pathname);
  const id = m ? m[1] : u.pathname === "/open" || u.pathname === "/uc" ? u.searchParams.get("id") : null;
  return id && ID_DRIVE.test(id) ? id : null;
}

export const esArchivoDeDrive = (url: string): boolean => idDeArchivoDrive(url) !== null;
