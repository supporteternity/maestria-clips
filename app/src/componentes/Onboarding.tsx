"use client";
// Onboarding mínimo (FR-002, FR-003, FR-010): cuenta local → clave de recuperación (una vez) → conectar Claude → ubicación (opcional) → listo.
import { avisarAntesDeSalir, conexionesVisibles, destinoTrasEntrar, yaConfigurada } from "@/lib/conexiones-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ConexionPublica, Servicio } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { cuerpoUbicacion, textoUbicacion, type CamposUbicacion } from "@/lib/cuentas-ui";
import { enIdioma, type ErrorApi } from "@/lib/errores-ui";
import { CampoContrasena } from "./CampoContrasena";
import { useIdioma } from "./Idioma";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { anotarEntradaSinRed, avisarSesion, LogoMaestria, LogoPropio } from "./Cabecera";
import { useCarga } from "./useCarga";
import { AvisoFallo } from "./Estados";
import { EnlacePideAcceso, guardarCodigoAcceso } from "./EqPedirAcceso";
import { FormContrasenaInvitacion, FormUnirme, invitacionEnLaUrl, type TokensInvitacion } from "./Unirme";
import type { ClaveTexto } from "@/i18n/textos";

// R3: «unirme» (pegar el enlace de invitación) y «contrasena_inv» (elegir la contraseña con el enlace del email).
type Paso = "cuenta" | "recuperar" | "unirme" | "contrasena_inv" | "clave" | "conexiones" | "ubicacion" | "listo";

/** Orden de los pasos que se enseñan arriba («recuperar» cuenta como «cuenta»). */
export const ORDEN_PASOS = ["cuenta", "clave", "conexiones", "ubicacion", "listo"] as const;
const TEXTO_PASO: Record<(typeof ORDEN_PASOS)[number], ClaveTexto> = {
  cuenta: "onb.paso_cuenta",
  clave: "onb.paso_clave",
  conexiones: "onb.paso_conexiones",
  ubicacion: "onb6.paso_ubicacion",
  listo: "onb.paso_listo",
};

export type ResultadoUbicacion = { ok: true; texto: string } | { ok: false; numeros: true } | { ok: false; error: ErrorApi };

/**
 * Paso de ubicación (FR-010, regla 20): crea la ubicación (POST /api/ubicaciones) y la pone como la de la marca
 * (PUT /api/marca { ubicacion_defecto_id }). Si la latitud o la longitud no son números, no llama a la API.
 */
export async function guardarUbicacionOnboarding(campos: CamposUbicacion): Promise<ResultadoUbicacion> {
  const cuerpo = cuerpoUbicacion(campos);
  if (!cuerpo) return { ok: false, numeros: true };
  const r = await llamar<{ ubicacion: { id: string; ciudad: string; estado: string | null; pais: string } }>("/api/ubicaciones", { metodo: "POST", cuerpo });
  if (r.error) return { ok: false, error: r.error };
  const m = await llamar("/api/marca", { metodo: "PUT", cuerpo: { ubicacion_defecto_id: r.datos.ubicacion.id } });
  if (m.error) return { ok: false, error: m.error };
  return { ok: true, texto: textoUbicacion(r.datos.ubicacion) };
}

const NOMBRES: Record<Servicio, string> = {
  claude: "Claude",
  codex: "Codex",
  zernio: "Zernio",
  scrapecreators: "ScrapeCreators",
  elevenlabs: "ElevenLabs",
  heygen: "HeyGen",
  voicestudio: "VoiceStudio",
  pexels: "Pexels",
  blender: "Blender",
  pixabay: "Pixabay",
};

function Pasos({ actual }: { actual: Paso }) {
  const { t } = useIdioma();
  const orden: [Paso, ClaveTexto][] = ORDEN_PASOS.map((p) => [p, TEXTO_PASO[p]]);
  const indice = orden.findIndex(([p]) => p === (actual === "recuperar" || actual === "unirme" || actual === "contrasena_inv" ? "cuenta" : actual));
  return (
    <ol className="flex flex-wrap justify-center gap-2" aria-label={t("a3.pasos")}>
      {orden.map(([p, clave], i) => (
        <li key={p} className={`chip ${i < indice ? "ok" : i === indice ? "" : "gris"}`} aria-current={i === indice ? "step" : undefined}>
          {i + 1}. {t(clave)}
        </li>
      ))}
    </ol>
  );
}

/**
 * Subtítulo y pasos de arriba. Los pasos (cuenta, clave, conexiones, ubicación) son los de la v1: en modo central no hay
 * cuenta local ni clave de recuperación, así que solo se dice con qué se entra. Mientras no se sabe el modo, nada.
 */
export function IntroEntrada({ paso, central }: { paso: Paso; central: boolean | null }) {
  const { t } = useIdioma();
  if (central === null) return null;
  if (central) return <p className="sub mt-1 text-center">{t("onb.sub_central")}</p>;
  return (
    <>
      <p className="sub mt-1 text-center">{t("onb.sub")}</p>
      <div className="mt-4">
        <Pasos actual={paso} />
      </div>
    </>
  );
}

function Aviso({ texto, tipo = "error" }: { texto: string; tipo?: "error" | "info" }) {
  return (
    <p role={tipo === "error" ? "alert" : "status"} className={`aviso-caja mt-3 ${tipo === "info" ? "info" : ""}`}>
      {texto}
    </p>
  );
}

/** Botón principal de la entrada como en la maqueta: a todo el ancho, 46 px de alto y con la flecha. */
const PRIMARIO_ANCHO = "btn btn-primario mt-[18px] !min-h-[46px] w-full";

/** Último paso: la salida natural es Inicio; Logs queda como segunda opción. */
export function PasoListo() {
  const { t } = useIdioma();
  return (
    <div>
      <h2 className="text-lg font-semibold">{t("onb.listo_titulo")}</h2>
      <p className="sub mt-1">{t("onb.listo_texto")}</p>
      <Link href="/" className={PRIMARIO_ANCHO}>
        {t("onb.ir_inicio")}
        <ArrowRight aria-hidden="true" />
      </Link>
      <Link href="/logs" className="btn btn-borde mt-2 w-full">
        {t("onb.ir_logs")}
      </Link>
    </div>
  );
}
/** Acción secundaria como el enlace «Pide acceso» de la maqueta (en oscuro, un azul más claro para el contraste AA). */
const ENLACE = "rounded-md font-semibold text-[var(--primario)] underline underline-offset-2 hover:decoration-2 [.dark_&]:text-[#a9c1ff] disabled:opacity-50";

/** Cada grupo de 4 va entero (whitespace-nowrap): a 375 px la clave salta de línea entre grupos, nunca dentro de uno. */
export function ClaveRecuperacion({ clave }: { clave: string }) {
  const { t } = useIdioma();
  // null: sin pulsar; false: el portapapeles falló (se dice, como en las claves de Sistema).
  const [copiada, setCopiada] = useState<boolean | null>(null);
  return (
    <>
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--borde-fuerte)] bg-[var(--solido)] p-4">
      <code className="clave-rec min-w-0 flex-1">
        {clave.split("-").map((g, i, todos) => (
          <span key={i} className="inline-block whitespace-nowrap">{i < todos.length - 1 ? `${g}-` : g}</span>
        ))}
      </code>
      <button
        type="button"
        className="btn btn-borde"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(clave);
            setCopiada(true);
          } catch {
            setCopiada(false);
          }
        }}
      >
        {copiada ? t("onb.clave_copiada") : t("onb.clave_copiar")}
      </button>
    </div>
    {copiada === false && <p role="alert" className="aviso-caja mt-2">{t("g.cla_copiar_fallo")}</p>}
    </>
  );
}

/**
 * `central`: lo dice GET /api/sesion (null mientras no se sabe). En modo central no hay cuenta local que crear (V2-FR-010):
 * el texto «se crea tu cuenta local» solo sale en modo local.
 */
export function FormCuenta({ alEntrar, alOlvidar, central = false }: { alEntrar: (creada: boolean, clave?: string) => void; alOlvidar: () => void; central?: boolean | null }) {
  const { t } = useIdioma();
  const [email, setEmail] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setError(null);
        const r = await llamar<{ creada: boolean; clave_recuperacion?: string; sin_red?: boolean }>("/api/sesion", { metodo: "POST", cuerpo: { email, contrasena } });
        setEnviando(false);
        if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
        // U1 (V2-FR-006): sin red, la cabecera avisa de que se trabaja en local con lo último conocido.
        anotarEntradaSinRed(window.sessionStorage, r.datos.sin_red === true);
        avisarSesion();
        alEntrar(r.datos.creada, r.datos.clave_recuperacion);
      }}
    >
      <label className="et" htmlFor="email">{t("onb.email")}</label>
      <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="et" htmlFor="contrasena">{t("onb.contrasena")}</label>
      <CampoContrasena
        id="contrasena"
        autoComplete="current-password"
        required
        minLength={8}
        value={contrasena}
        onChange={(e) => setContrasena(e.target.value)}
        aria-describedby="ayuda-contrasena"
      />
      <p id="ayuda-contrasena" className="sub mt-1">{t(central ? "onb.contrasena_ayuda_central" : "onb.contrasena_ayuda")}</p>
      {central === false && <p className="sub mt-3">{t("onb.primera_vez")}</p>}
      {error && <Aviso texto={error} />}
      <button className={PRIMARIO_ANCHO} disabled={enviando}>
        {enviando ? t("onb.entrando") : t("onb.entrar")}
        <ArrowRight aria-hidden="true" />
      </button>
      <p className="sub mt-3.5 text-center">
        <button type="button" className={ENLACE} onClick={alOlvidar}>
          {t("onb.olvide")}
        </button>
      </p>
      {/* v2 (F2): «¿Nuevo? Pide acceso», solo en modo central. */}
      <EnlacePideAcceso />
    </form>
  );
}

/** V2-FR-010: pide a la app el email de cambio de contraseña (Supabase Auth). La respuesta es la misma tenga o no cuenta. */
export async function pedirEmailContrasena(email: string): Promise<{ ok: true } | { ok: false; error: ErrorApi }> {
  const r = await llamar<{ enviado: boolean }>("/api/sesion/recuperar", { metodo: "POST", cuerpo: { email } });
  return r.error ? { ok: false, error: r.error } : { ok: true };
}

/** «¿Olvidaste tu contraseña?» en modo central: solo el email; el enlace del email lleva a /contrasena-nueva. */
export function FormOlvideCentral({ alVolver }: { alVolver: () => void }) {
  const { t } = useIdioma();
  const [email, setEmail] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setError(null);
        const r = await pedirEmailContrasena(email);
        setEnviando(false);
        if (!r.ok) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
        setEnviado(true);
      }}
    >
      <h2 className="text-lg font-semibold">{t("v2.f1b.olvide_titulo")}</h2>
      <p className="sub mt-1">{t("v2.f1b.olvide_texto")}</p>
      <label className="et" htmlFor="olv-email">{t("onb.email")}</label>
      <input id="olv-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      {error && <Aviso texto={error} />}
      {enviado && <Aviso tipo="info" texto={t("v2.f1b.olvide_enviado")} />}
      <button className={PRIMARIO_ANCHO} disabled={enviando}>
        {enviando ? t("v2.f1b.olvide_enviando") : t("v2.f1b.olvide_enviar")}
        <ArrowRight aria-hidden="true" />
      </button>
      <p className="sub mt-3.5 text-center">
        <button type="button" className={ENLACE} onClick={alVolver}>{t("onb.rec_volver")}</button>
      </p>
    </form>
  );
}

function FormRecuperar({ alVolver, alRecuperar }: { alVolver: () => void; alRecuperar: (clave: string) => void }) {
  const { t } = useIdioma();
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const [nueva, setNueva] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setError(null);
        const r = await llamar<{ clave_recuperacion: string }>("/api/sesion/recuperar", {
          metodo: "POST",
          cuerpo: { email, clave_recuperacion: clave, contrasena_nueva: nueva },
        });
        setEnviando(false);
        if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
        avisarSesion();
        alRecuperar(r.datos.clave_recuperacion);
      }}
    >
      <h2 className="text-lg font-semibold">{t("onb.rec_titulo")}</h2>
      <label className="et" htmlFor="rec-email">{t("onb.email")}</label>
      <input id="rec-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="et" htmlFor="rec-clave">{t("onb.rec_clave")}</label>
      <input id="rec-clave" required autoComplete="off" spellCheck={false} value={clave} onChange={(e) => setClave(e.target.value)} />
      <label className="et" htmlFor="rec-nueva">{t("onb.rec_nueva")}</label>
      <CampoContrasena id="rec-nueva" autoComplete="new-password" required minLength={8} value={nueva} onChange={(e) => setNueva(e.target.value)} />
      {error && <Aviso texto={error} />}
      <button className={PRIMARIO_ANCHO} disabled={enviando}>
        {t("onb.rec_boton")}
        <ArrowRight aria-hidden="true" />
      </button>
      <p className="sub mt-3.5 text-center">
        <button type="button" className={ENLACE} onClick={alVolver}>{t("onb.rec_volver")}</button>
      </p>
    </form>
  );
}

/** Orden de Terminal para entrar con la cuenta propia (la misma que da `comprobarClaude`/`comprobarCodex`, regla 34). */
const COMO_CONECTAR: Partial<Record<Servicio, string>> = { claude: "claude auth login --claudeai", codex: "codex login" };

/** Cuando la prueba de Claude o Codex falla: la orden que hay que escribir en Terminal (también con la interfaz en inglés). */
export function AyudaConectar({ servicio }: { servicio: Servicio }) {
  const { t } = useIdioma();
  const orden = COMO_CONECTAR[servicio];
  if (!orden) return null;
  return (
    <div className="aviso-caja info mt-2 flex flex-col gap-2">
      <span>{t("n1.con_terminal")}</span>
      <code className="w-fit max-w-full rounded-lg bg-[var(--solido)] px-2 py-1 text-[13px] text-[var(--texto)] [overflow-wrap:anywhere]">{orden}</code>
      <span>{t("n1.con_luego")}</span>
    </div>
  );
}

// Exportada para Ajustes (A4): la misma fila de conexión fuera del onboarding.
export function FilaConexion({ c, alCambiar }: { c: ConexionPublica; alCambiar: (c: ConexionPublica) => void }) {
  const { t } = useIdioma();
  const [clave, setClave] = useState("");
  const [ocupado, setOcupado] = useState<"guardar" | "probar" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sinSesion, setSinSesion] = useState(false);
  const falloRed = useFalloRed();
  const [reintentarPrueba, setReintentarPrueba] = useState(false);
  const sinClave = c.servicio === "claude" || c.servicio === "codex" || c.servicio === "blender";
  const chip: Record<ConexionPublica["estado"], [string, ClaveTexto]> = {
    sin_configurar: ["gris", "onb.con_pendiente"],
    configurada: ["", "onb.con_configurada"],
    probada: ["ok", "onb.con_probada"],
    error: ["mal", "onb.con_error"],
  };
  const [clase, texto] = chip[c.estado];

  async function probar() {
    setOcupado("probar");
    setError(null);
    setReintentarPrueba(false);
    setSinSesion(false);
    const r = await llamar<ConexionPublica>(`/api/conexiones/${c.servicio}/probar`, { metodo: "POST" });
    setOcupado(null);
    if (r.error) {
      const f = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
      setReintentarPrueba(f.sinRed);
      const noConectado = r.error.codigo === `${c.servicio}_no_conectado` && !!COMO_CONECTAR[c.servicio];
      setSinSesion(noConectado);
      // La orden va aparte (AyudaConectar): se quita del mensaje para no repetirla.
      setError(noConectado ? f.texto.replace(/ (Después, a|A)bre Terminal y escribe: .*$/, "") : f.texto);
      if (r.estado === 409 || r.estado === 502) alCambiar({ ...c, estado: "error" });
      return;
    }
    alCambiar(r.datos);
  }

  async function guardar() {
    setOcupado("guardar");
    setError(null);
    const r = await llamar<ConexionPublica>(`/api/conexiones/${c.servicio}`, { metodo: "PUT", cuerpo: { secreto: clave } });
    setOcupado(null);
    setClave("");
    if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    alCambiar(r.datos);
  }

  return (
    <li className="border-b border-[var(--borde)] py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <b className="min-w-[110px]">{NOMBRES[c.servicio]}</b>
        {c.servicio === "claude" && <span className="chip aviso">{t("onb.con_obligatorio")}</span>}
        <span className={`chip ${clase}`}>{t(texto)}</span>
        {c.ultimos4 && <span className="sub">{t("onb.con_ultimos", { ultimos4: c.ultimos4 })}</span>}
      </div>
      {sinClave ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="sub flex-1">{c.servicio === "blender" ? t("onb.con_blender_ayuda") : t("onb.con_claude_ayuda", { servicio: NOMBRES[c.servicio] })}</p>
          <button type="button" className="btn btn-borde" onClick={probar} disabled={ocupado !== null}>
            {ocupado === "probar" ? t("onb.con_probando") : t("onb.con_probar")}
          </button>
        </div>
      ) : (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          <CampoContrasena
            autoComplete="off"
            spellCheck={false}
            placeholder={t("onb.con_clave")}
            aria-label={`${t("onb.con_clave")} · ${NOMBRES[c.servicio]}`}
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            className="min-w-0 flex-1 basis-[200px]"
          />
          <button className="btn btn-borde" disabled={!clave.trim() || ocupado !== null}>{t("onb.con_guardar")}</button>
          <button type="button" className="btn btn-borde" disabled={!c.ultimos4 || ocupado !== null} onClick={probar}>
            {ocupado === "probar" ? t("onb.con_probando") : t("onb.con_probar")}
          </button>
        </form>
      )}
      {error && <Aviso texto={error} />}
      {error && sinSesion && <AyudaConectar servicio={c.servicio} />}
      {error && reintentarPrueba && <div><BotonReintentar alPulsar={() => void probar()} desactivado={ocupado !== null} /></div>}
    </li>
  );
}

type RequisitoVista = { id: string; ok: boolean; detalle: string; detalle_en?: string; como_arreglar: string | null };
const NOMBRE_REQUISITO: Record<string, string> = { ffmpeg: "ffmpeg", ffprobe: "ffprobe", python: "Python", whisper: "Whisper", yt_dlp: "yt-dlp", claude: "Claude Code", hyperframes: "HyperFrames" };
/** La API responde en español (regla 32): con la interfaz en inglés, «cómo arreglarlo» sale de los textos. */
const ARREGLO_EN: Record<string, ClaveTexto> = {
  ffmpeg: "n1.req_arreglo_ffmpeg",
  ffprobe: "n1.req_arreglo_ffprobe",
  python: "n1.req_arreglo_python",
  whisper: "n1.req_arreglo_whisper",
  yt_dlp: "n1.req_arreglo_yt_dlp",
  claude: "n1.req_arreglo_claude",
  navegador: "n1.req_arreglo_navegador",
  hyperframes: "n1.req_arreglo_hyperframes",
};
/** FR-043: los nombres que no son de un programa se traducen. */
const NOMBRE_TRADUCIDO: Record<string, ClaveTexto> = { navegador: "n1.req_nombre_navegador" };

/** Requisitos del equipo (regla 35): lo que falta, en aviso y con cómo arreglarlo; lo que está, con su versión. No bloquea. */
export function VistaRequisitos({ requisitos, alRecargar }: { requisitos: RequisitoVista[]; alRecargar: () => void }) {
  const { t, idioma } = useIdioma();
  const faltan = requisitos.filter((r) => !r.ok).length;
  return (
    <div>
      {faltan ? (
        <p role="status" className="mt-2 rounded-[14px] bg-[var(--aviso-suave)] px-[14px] py-3 font-medium text-[var(--aviso)]">
          {faltan === 1 ? t("n1.req_falta_uno") : t("n1.req_faltan", { n: faltan })}
        </p>
      ) : (
        <p role="status" className="aviso-caja info mt-2">{t("n1.req_todo")}</p>
      )}
      <ul className="mt-2">
        {requisitos.map((r) => (
          <li key={r.id} className="border-b border-[var(--borde)] py-2 last:border-b-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b className="min-w-[110px]">{NOMBRE_TRADUCIDO[r.id] ? t(NOMBRE_TRADUCIDO[r.id]) : (NOMBRE_REQUISITO[r.id] ?? r.id)}</b>
              <span className={`chip ${r.ok ? "ok" : "aviso"}`}>{t(r.ok ? "n1.req_bien" : "n1.req_falta")}</span>
              <span className="sub min-w-0 flex-1 basis-[180px] [overflow-wrap:anywhere]">{enIdioma(r.detalle, r.detalle_en, idioma)}</span>
            </div>
            {!r.ok && r.como_arreglar && (
              <p className="mt-1 text-[13.5px] [overflow-wrap:anywhere]">{idioma === "en" && ARREGLO_EN[r.id] ? t(ARREGLO_EN[r.id]) : r.como_arreglar}</p>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-borde mt-2" onClick={alRecargar}>{t("n1.req_otra_vez")}</button>
    </div>
  );
}

/** GET /api/sistema/requisitos con su carga; la usan el paso de conexiones y Sistema. */
export function ListaRequisitos({ nivel = "h3" }: { nivel?: "h2" | "h3" }) {
  const { t } = useIdioma();
  const r = useCarga<{ requisitos: RequisitoVista[] }>("/api/sistema/requisitos");
  const Titulo = nivel;
  return (
    <section aria-labelledby="titulo-requisitos">
      <Titulo id="titulo-requisitos" className={nivel === "h2" ? "text-lg font-semibold" : "font-semibold"}>{t("n1.req_titulo")}</Titulo>
      <p className="sub">{t("n1.req_sub")}</p>
      {r.carga.cargando ? (
        <p className="sub mt-2" role="status">{t("n1.req_comprobando")}</p>
      ) : r.carga.fallo ? (
        <div className="mt-2"><AvisoFallo tipo={r.carga.fallo} reintentar={r.recargar} /></div>
      ) : (
        <VistaRequisitos requisitos={r.carga.datos.requisitos} alRecargar={r.recargar} />
      )}
    </section>
  );
}

function PasoConexiones({ alTerminar }: { alTerminar: () => void }) {
  const { t } = useIdioma();
  const [lista, setLista] = useState<ConexionPublica[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setError(null);
    const r = await llamar<{ conexiones: ConexionPublica[] }>("/api/conexiones");
    if (r.error) return setError(r.estado === 401 ? t("app.sin_sesion") : t("app.error_red"));
    setLista(r.datos.conexiones);
  }, [t]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (error)
    return (
      <div>
        <Aviso texto={error} />
        <button className="btn btn-borde mt-3" onClick={() => void cargar()}>{t("app.reintentar")}</button>
      </div>
    );
  if (!lista) return <p className="sub" role="status">{t("app.cargando")}</p>;

  const claude = lista.find((c) => c.servicio === "claude");
  const listoClaude = claude?.estado === "probada";
  return (
    <div>
      <h2 className="text-lg font-semibold">{t("onb.con_titulo")}</h2>
      <p className="sub">{t("onb.con_sub")}</p>
      <ul className="mt-2">
        {conexionesVisibles(lista).map((c) => (
          <FilaConexion key={c.servicio} c={c} alCambiar={(nueva) => setLista((l) => l!.map((x) => (x.servicio === nueva.servicio ? nueva : x)))} />
        ))}
      </ul>
      <div className="mt-4 border-t border-[var(--borde)] pt-4">
        <ListaRequisitos />
      </div>
      {!listoClaude && <Aviso tipo="info" texto={t("onb.con_falta_claude")} />}
      <button className={PRIMARIO_ANCHO} disabled={!listoClaude} onClick={alTerminar}>
        {t("onb.continuar")}
        <ArrowRight aria-hidden="true" />
      </button>
    </div>
  );
}

const SIN_CAMPOS: CamposUbicacion = { ciudad: "", estado: "", pais: "", codigo: "", latitud: "", longitud: "" };

function PasoUbicacion({ alTerminar }: { alTerminar: () => void }) {
  const { t } = useIdioma();
  const [campos, setCampos] = useState<CamposUbicacion>(SIN_CAMPOS);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);
  const campo = (k: keyof CamposUbicacion, etiqueta: ClaveTexto, opciones: { requerido?: boolean; modo?: "decimal" } = {}) => (
    <div className="min-w-0">
      <label className="et" htmlFor={`onb-ubi-${k}`}>{t(etiqueta)}</label>
      <input
        id={`onb-ubi-${k}`}
        required={opciones.requerido}
        inputMode={opciones.modo}
        autoComplete="off"
        value={campos[k]}
        onChange={(e) => setCampos((c) => ({ ...c, [k]: e.target.value }))}
        aria-describedby={opciones.modo ? "onb-ubi-ayuda" : undefined}
      />
    </div>
  );

  if (hecha)
    return (
      <div>
        <h2 className="text-lg font-semibold">{t("onb6.ubi_titulo")}</h2>
        <Aviso tipo="info" texto={t("onb6.ubi_hecha", { ubicacion: hecha })} />
        <button className={PRIMARIO_ANCHO} onClick={alTerminar}>
          {t("onb.continuar")}
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
    );

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setError(null);
        const r = await guardarUbicacionOnboarding(campos);
        setEnviando(false);
        if (r.ok) return setHecha(r.texto);
        if ("numeros" in r) return setError(t("a.cue_ubi_numeros"));
        setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
      }}
    >
      <h2 className="text-lg font-semibold">{t("onb6.ubi_titulo")}</h2>
      <p className="sub mt-1">{t("onb6.ubi_sub")}</p>
      <div className="mt-2 grid gap-x-3 sm:grid-cols-2">
        {campo("ciudad", "a.cue_ubi_ciudad", { requerido: true })}
        {campo("estado", "a.cue_ubi_estado")}
        {campo("pais", "a.cue_ubi_pais", { requerido: true })}
        {campo("codigo", "a.cue_ubi_codigo")}
        {campo("latitud", "a.cue_ubi_latitud", { requerido: true, modo: "decimal" })}
        {campo("longitud", "a.cue_ubi_longitud", { requerido: true, modo: "decimal" })}
      </div>
      <p id="onb-ubi-ayuda" className="sub mt-2">{t("a.cue_ubi_ayuda")}</p>
      {error && <Aviso texto={error} />}
      <button className={PRIMARIO_ANCHO} disabled={enviando}>
        {enviando ? t("onb6.ubi_guardando") : t("onb6.ubi_guardar")}
        <ArrowRight aria-hidden="true" />
      </button>
      <p className="sub mt-3.5 text-center">
        <button type="button" className={ENLACE} onClick={alTerminar} disabled={enviando}>{t("onb6.ubi_saltar")}</button>
      </p>
    </form>
  );
}

// ── N7 · Nombre y logo de la marca en la entrada y la bienvenida (FR-006, regla 39) ──
export type MarcaPublica = { nombre: string | null; tiene_logo: boolean };

/** GET /api/marca/publica (sin sesión). Si falla o el nombre viene vacío, cae a Maestria: { nombre: null, tiene_logo: false }. */
export async function cargarMarcaPublica(): Promise<MarcaPublica> {
  const r = await llamar<{ nombre?: unknown; tiene_logo?: unknown }>("/api/marca/publica");
  if (r.error) return { nombre: null, tiene_logo: false };
  const nombre = typeof r.datos.nombre === "string" && r.datos.nombre.trim() ? r.datos.nombre.trim() : null;
  return { nombre, tiene_logo: r.datos.tiene_logo === true };
}

/** Título de la bienvenida con el logo y el nombre de la marca; sin marca (o mientras carga), el logo de Maestria y «Maestria Clips». */
export function EncabezadoBienvenida({ marca }: { marca: MarcaPublica | null }) {
  const { t } = useIdioma();
  const [logoRoto, setLogoRoto] = useState(false);
  const nombre = marca?.nombre ?? null;
  return (
    <div className="flex flex-col items-center text-center">
      {marca?.tiene_logo && !logoRoto ? (
        <LogoPropio src="/api/marca/logo" className="h-16 w-16 !rounded-[18px]" onError={() => setLogoRoto(true)} />
      ) : (
        <LogoMaestria className="h-16 w-16 !rounded-[18px]" />
      )}
      <h1 className="mt-4 min-w-0 break-words text-[23px] font-bold leading-tight tracking-tight">{nombre ? t("n7.bienvenida_marca", { nombre }) : t("onb.titulo")}</h1>
    </div>
  );
}

/** Tiempos de la capa «Bienvenida» de la maqueta: se ve 1,7 s y se desvanece en 0,32 s. */
const CAPA_VISIBLE_MS = 1700;
const CAPA_SALIDA_MS = 320;

/** Capa «Bienvenida» de la maqueta al entrar: logo, nombre de la marca en negrita y la pista que se llena. Solo visual. */
export function CapaBienvenida({ marca, saliendo }: { marca: MarcaPublica | null; saliendo: boolean }) {
  const { t } = useIdioma();
  const [logoRoto, setLogoRoto] = useState(false);
  const nombre = marca?.nombre ?? t("app.nombre");
  return (
    <div className={saliendo ? "capa-bienvenida saliendo" : "capa-bienvenida"} role="status" aria-live="polite">
      {marca?.tiene_logo && !logoRoto ? (
        <LogoPropio src="/api/marca/logo" onError={() => setLogoRoto(true)} />
      ) : (
        <LogoMaestria />
      )}
      <h1>{t("f2.capa_antes")} <b>{nombre}</b></h1>
      <div className="capa-pista" aria-hidden="true"><i /></div>
      <p className="sub">{t("f2.capa_pista")}</p>
    </div>
  );
}

export function Onboarding() {
  const { t } = useIdioma();
  const [marca, setMarca] = useState<MarcaPublica | null>(null);
  useEffect(() => {
    let vivo = true;
    void cargarMarcaPublica().then((m) => vivo && setMarca(m));
    return () => {
      vivo = false;
    };
  }, []);
  const [paso, setPaso] = useState<Paso>("cuenta");
  // Modo central (V2-FR-010): sin cuenta local ni clave de recuperación; null hasta que responde GET /api/sesion.
  const [central, setCentral] = useState<boolean | null>(null);
  const [clave, setClave] = useState<string | null>(null);
  const [guardada, setGuardada] = useState(false);
  const [claveRenovada, setClaveRenovada] = useState(false);
  // Capa «Bienvenida» tras entrar con la contraseña: solo visual; el paso siguiente ya va debajo, como antes.
  const [capa, setCapa] = useState<"no" | "visible" | "saliendo">("no");
  const relojes = useRef<number[]>([]);
  useEffect(() => () => relojes.current.forEach((r) => window.clearTimeout(r)), []);
  // Al irse la capa, el foco (que se perdió al volverse inerte la caja) pasa al primer control del paso nuevo.
  const caja = useRef<HTMLElement>(null);
  const habiaCapa = useRef(false);
  useEffect(() => {
    if (capa !== "no") habiaCapa.current = true;
    else if (habiaCapa.current) {
      habiaCapa.current = false;
      caja.current?.querySelector<HTMLElement>("input, select, textarea, button, a[href]")?.focus();
    }
  }, [capa]);
  function mostrarCapa() {
    relojes.current.forEach((r) => window.clearTimeout(r));
    setCapa("visible");
    relojes.current = [
      window.setTimeout(() => setCapa("saliendo"), CAPA_VISIBLE_MS),
      window.setTimeout(() => setCapa("no"), CAPA_VISIBLE_MS + CAPA_SALIDA_MS),
    ];
  }

  // Si ya hay sesión abierta, no se vuelve a pedir la contraseña: se va directo a las conexiones. Se mira con GET /api/sesion,
  // que nunca da 401 (antes era /api/conexiones: un 401 en la consola en cada visita sin sesión).
  // En modo central (v2), con la sesión abierta se va a Inicio: el onboarding allí es OnboardingV2, no estos pasos.
  const modo = useRef<string | undefined>(undefined);
  // R3: el enlace del email de invitación abierto en la app (/bienvenida?unirme=…#access_token=…&type=invite). Se lee UNA
  // vez (StrictMode corre el efecto dos veces) y se quita de la barra de direcciones: los tokens no se quedan en el historial.
  const invitacion = useRef<{ enlace: string | null; tokens: TokensInvitacion | null } | null>(null);
  const [enlaceInicial, setEnlaceInicial] = useState("");
  const [tokensInv, setTokensInv] = useState<TokensInvitacion | null>(null);
  const [avisoEntrada, setAvisoEntrada] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    if (!invitacion.current) {
      guardarCodigoAcceso(window.location.href);
      invitacion.current = invitacionEnLaUrl(window.location.href);
      if (invitacion.current.enlace || invitacion.current.tokens) history.replaceState(null, "", window.location.pathname);
    }
    const inv = invitacion.current;
    /** true si la URL traía una invitación: en local, a unirse; ya conectada, a elegir la contraseña con sus tokens. */
    const seguirInvitacion = (m: string | undefined): boolean => {
      if (inv.enlace) setEnlaceInicial(inv.enlace);
      if (inv.tokens) setTokensInv(inv.tokens);
      const paso: Paso | null = m === "central" ? (inv.tokens ? "contrasena_inv" : null) : inv.enlace ? "unirme" : null;
      if (paso) setPaso(paso);
      return !!paso;
    };
    void llamar<{ sesion_abierta?: boolean; modo?: string }>("/api/sesion").then((r) => {
      if (!vivo || r.error) return;
      modo.current = r.datos.modo;
      setCentral(r.datos.modo === "central");
      if (seguirInvitacion(r.datos.modo)) return;
      if (!r.datos.sesion_abierta) return;
      if (destinoTrasEntrar(r.datos.modo, false) === "inicio") window.location.assign("/");
      else setPaso((p) => (p === "cuenta" ? "conexiones" : p));
    });
    return () => {
      vivo = false;
    };
  }, []);

  // La clave de recuperación solo se enseña una vez: sin marcar «la he guardado», avisar antes de recargar o cerrar.
  const avisar = avisarAntesDeSalir(paso, !!clave, guardada);
  useEffect(() => {
    if (!avisar) return;
    const alSalir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [avisar]);

  // Las conexiones (lista de servicios y requisitos) no caben en 460 px: misma caja, más ancha.
  const ancha = paso === "conexiones";
  return (
    <>
    <section ref={caja} className="entrar" inert={capa !== "no" || undefined}>
      <div className={`caja vidrio${ancha ? " !w-[min(760px,100%)]" : ""}`}>
      <EncabezadoBienvenida marca={marca} />
      <IntroEntrada paso={paso} central={central} />
      <div className="mt-4 border-t border-[var(--borde)] pt-2 text-left">
        {paso === "cuenta" && avisoEntrada && <Aviso tipo="info" texto={avisoEntrada} />}
        {paso === "cuenta" && (
          <FormCuenta
            central={central}
            alOlvidar={() => setPaso("recuperar")}
            alEntrar={(creada, c) => {
              mostrarCapa();
              if (creada && c) {
                setClave(c);
                setClaveRenovada(false);
                setPaso("clave");
              } else {
                // Cuenta ya configurada (Claude probado) o modo central: directo a Inicio, sin repetir el onboarding de la v1.
                void llamar<{ conexiones: ConexionPublica[] }>("/api/conexiones").then((r) => {
                  const configurada = !r.error && yaConfigurada(r.datos.conexiones);
                  if (destinoTrasEntrar(modo.current, configurada) === "inicio") window.location.assign("/");
                  else setPaso("conexiones");
                });
              }
            }}
          />
        )}
        {paso === "cuenta" && central === false && (
          <p className="sub mt-2 text-center" data-ir-unirme>
            {t("v2.f2.unirme_pregunta")}{" "}
            <button type="button" className={ENLACE} onClick={() => setPaso("unirme")}>{t("v2.f2.unirme_ir")}</button>
          </p>
        )}
        {paso === "unirme" && (
          <FormUnirme
            inicial={enlaceInicial}
            tokens={tokensInv}
            abrirEnlaceAuth
            alVolver={() => setPaso("cuenta")}
            alUnir={() => {
              modo.current = "central";
              setCentral(true);
              if (tokensInv) return setPaso("contrasena_inv");
              setAvisoEntrada(t("v2.f2.unirme_hecho"));
              setPaso("cuenta");
            }}
          />
        )}
        {paso === "contrasena_inv" && tokensInv && (
          <FormContrasenaInvitacion
            tokens={tokensInv}
            alHecho={() => {
              setTokensInv(null);
              setAvisoEntrada(t("v2.f2.unirme_cn_hecha"));
              setPaso("cuenta");
            }}
          />
        )}
        {paso === "recuperar" && central && <FormOlvideCentral alVolver={() => setPaso("cuenta")} />}
        {paso === "recuperar" && !central && (
          <FormRecuperar
            alVolver={() => setPaso("cuenta")}
            alRecuperar={(c) => {
              setClave(c);
              setClaveRenovada(true);
              setPaso("clave");
            }}
          />
        )}
        {paso === "clave" && clave && (
          <div>
            <h2 className="text-lg font-semibold">{t("onb.clave_titulo")}</h2>
            <p className="sub mt-1">{claveRenovada ? t("onb.rec_nueva_clave") : t("onb.clave_texto")}</p>
            <ClaveRecuperacion clave={clave} />
            <label className="mt-4 flex items-center gap-2">
              <input type="checkbox" checked={guardada} onChange={(e) => setGuardada(e.target.checked)} />
              <span>{t("onb.clave_guardada")}</span>
            </label>
            <button
              className={PRIMARIO_ANCHO}
              disabled={!guardada}
              onClick={() => {
                setClave(null); // la clave no se queda en pantalla
                setPaso("conexiones");
              }}
            >
              {t("onb.continuar")}
              <ArrowRight aria-hidden="true" />
            </button>
          </div>
        )}
        {paso === "conexiones" && <PasoConexiones alTerminar={() => setPaso("ubicacion")} />}
        {paso === "ubicacion" && <PasoUbicacion alTerminar={() => setPaso("listo")} />}
        {paso === "listo" && <PasoListo />}
      </div>
      </div>
    </section>
    {capa !== "no" && <CapaBienvenida marca={marca} saliendo={capa === "saliendo"} />}
    </>
  );
}
