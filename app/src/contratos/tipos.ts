// Contrato de la API local (specs/001-maestria-clips-v1/contracts/api-local.md).
// Cambiar este archivo exige aprobación del orquestador.

export type Ulid = string;
export type FechaIso = string;

export type Quien = 'persona' | 'claude_mcp' | 'claude_cli' | 'sistema';
export type Servicio = 'claude' | 'codex' | 'zernio' | 'scrapecreators' | 'elevenlabs' | 'heygen' | 'voicestudio' | 'pexels' | 'blender' | 'pixabay';
export type Red = 'instagram' | 'tiktok' | 'youtube' | 'facebook';
export type IdiomaTextos = 'neutro' | 'latino' | 'es-ES' | 'en';
export type FormatoVersion = 'base' | 'vertical_completo' | 'franjas_titulo' | 'titulo_subrayado' | 'titulo_desaparece';
export type EstadoTrabajo = 'en_cola' | 'en_curso' | 'hecho' | 'fallido';
export type EstadoPublicacion = 'pendiente' | 'publicada' | 'fallida';

export interface ErrorApi {
  /** Regla 41: `mensaje_en`, el mismo mensaje en inglés (si lo hay); `campo`, el campo que falla en `datos_invalidos` (si se sabe). */
  error: { codigo: string; mensaje: string; mensaje_en?: string; campo?: string };
}

export interface Fila {
  id: Ulid;
  creado_en: FechaIso;
  actualizado_en: FechaIso;
  eliminado_en: FechaIso | null;
}

export interface Marca extends Fila {
  nombre: string;
  logo_ruta: string | null;
  tono: string | null;
  cliente_ideal: string | null;
  oferta: string | null;
  competencia: string | null;
  idioma_textos: IdiomaTextos;
  ubicacion_defecto_id: Ulid | null;
  tope_creditos_mes: number | null;
  /** Regla 31 (FR-030): vistas en las primeras 24 h para «pegando» (100 a 10.000.000; 10.000 por defecto). */
  umbral_pegando: number;
  /** Decisión 3.6: «Ganchos que aprenden» (Claude escribe los 5 ganchos de las versiones), apagado por defecto. */
  ganchos_ia: boolean;
  /** Tope diario de llamadas a Claude de la marca (0 a 200; 20 por defecto). */
  claude_tope_dia: number;
  /** Aspecto del gancho quemado: el de siempre o «Classic» de Instagram. */
  gancho_aspecto: 'maestria' | 'classic';
}

/** Nunca incluye el secreto: solo si está configurada y sus últimos 4 caracteres. */
export interface ConexionPublica {
  servicio: Servicio;
  estado: 'sin_configurar' | 'configurada' | 'probada' | 'error';
  configurada: boolean;
  ultimos4: string | null;
  comprobada_en: FechaIso | null;
}

export interface Trabajo extends Fila {
  marca_id: Ulid;
  tipo: string;
  pesado: boolean;
  estado: EstadoTrabajo;
  progreso: number;
}

/** Respuesta de toda ruta larga: la interfaz sigue el progreso por /api/trabajos/:id/eventos (SSE). */
export interface RespuestaTrabajo {
  trabajo_id: Ulid;
}

export interface EventoProgreso {
  progreso: number;
  paso: string;
}

/** Vista previa obligatoria antes de publicar, gastar créditos o borrar. */
export interface VistaPrevia {
  que_pasara: string;
  /** Regla 32: lo mismo que `que_pasara`, en inglés (publicar y buscar en la competencia). */
  que_pasara_en: string;
  coste_creditos: number | null;
  avisos: string[];
  token_confirmacion: string;
  caduca_en: FechaIso;
}

export interface PeticionConfirmada {
  confirmar: true;
  token_confirmacion: string;
}

export interface Publicacion extends Fila {
  marca_id: Ulid;
  version_id: Ulid | null;
  carrusel_id: Ulid | null;
  cuenta_social_id: Ulid;
  tipo: 'trial' | 'normal';
  zernio_post_id: string | null;
  estado: EstadoPublicacion;
  publicada_en: FechaIso | null;
}

/** Los campos que Zernio no entregue llegan como null; la interfaz muestra «no disponible». */
export interface Metrica extends Fila {
  publicacion_id: Ulid;
  leida_en: FechaIso;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  compartidos: number | null;
  guardados: number | null;
  retencion: number | null;
}

export interface Actividad extends Fila {
  marca_id: Ulid;
  quien: Quien;
  tipo: string;
  donde: string | null;
  resultado: string | null;
  nota: string | null;
}

export interface ErrorRegistrado extends Fila {
  marca_id: Ulid;
  sitio: string;
  texto: string;
  /** Código del error (migración 0009), o null: con él, Errores lo enseña en el idioma de la interfaz. */
  codigo: string | null;
  veces: number;
  primero_en: FechaIso;
  ultimo_en: FechaIso;
  arreglado_en: FechaIso | null;
  arreglado_por: Quien | null;
}

export interface EstadoSistema {
  version: string;
  disco_libre_bytes: number;
  aviso_disco: boolean;
  conexion_internet: boolean;
}

// --- Carruseles (api-local.md regla 56, 2026-12-14) ---
export type FaseCarrusel = 'ficha' | 'generando' | 'revision' | 'elegir' | 'cerrado' | 'fallido';

export interface FichaCarrusel {
  cabecera: Record<string, string>;
  slides: Record<string, string>[];
}

export interface CarruselPublico {
  id: Ulid;
  titulo: string;
  origen: 'instagram' | 'guion';
  enlace_origen: string | null;
  slides: number;
  cta: string;
  fondo: 'oscuro' | 'claro';
  fase: FaseCarrusel;
  ficha: FichaCarrusel;
  avisos_ficha: string[];
  imagenes: { n: number; url: string; version: number }[];
  para_elegir: { k: number; url: string }[];
  originales: { n: number; url: string }[];
  descripcion: string | null;
  variaciones: string[];
  trabajo: { id: Ulid; estado: EstadoTrabajo; paso: string | null; error: { codigo: string; mensaje: string } | null } | null;
  creado_en: FechaIso;
  actualizado_en: FechaIso;
}

export interface MarcaCarrusel {
  handle: string;
  azul: string;
  angulo: string;
  ropa: string;
  tope_imagenes_dia: number;
  fotos: { nombre: string; url: string }[];
  estilos: { nombre: string; url: string }[];
}

export interface GastoCarrusel {
  creditos_scrapecreators: number;
  imagenes_codex: number;
  llamadas_claude: number;
  cupo?: { gastadas_24h: number; tope: number };
}
