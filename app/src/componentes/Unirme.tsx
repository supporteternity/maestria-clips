"use client";
// R3 · «Unirme a un servidor» (V2-FR-012, V2-FR-094): quien recibe el email de invitación pega el enlace (o la URL y la
// clave pública) y la app queda con el servidor puesto, sin token ni Terminal. Si el enlace del email se abre en la app,
// llega a /bienvenida?unirme=…#access_token=…&type=invite: la entrada lo rellena sola y, tras unirse, pide la contraseña
// con esos tokens (POST /api/central/contrasena-nueva). Lo usan Onboarding.tsx (entrada) y AjServidor.tsx (Ajustes).
import { useState } from "react";
import { ArrowRight, Link2 } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { CampoContrasena } from "./CampoContrasena";
import { useIdioma } from "./Idioma";
import { guardarCodigoAcceso } from "./EqPedirAcceso";

const PRIMARIO = "btn btn-primario mt-[18px] !min-h-[46px] w-full";
const ENLACE = "rounded-md font-semibold text-[var(--primario)] underline underline-offset-2 hover:decoration-2 [.dark_&]:text-[#a9c1ff] disabled:opacity-50";
const MIN = 8;
const MAX = 72;

export interface TokensInvitacion {
  access_token: string;
  refresh_token: string;
}

/** Los tokens de la invitación del hash del enlace (#access_token=…&type=invite); null si no vienen o es otro enlace. */
export function tokensInvitacion(hash: string): TokensInvitacion | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const access_token = p.get("access_token");
  const refresh_token = p.get("refresh_token");
  if (p.get("error") || p.get("type") !== "invite" || !access_token || !refresh_token) return null;
  return { access_token, refresh_token };
}

/** Lo que trae la URL de la entrada al abrir el enlace del email: el enlace para unirse (sin el hash) y los tokens. */
export function invitacionEnLaUrl(href: string): { enlace: string | null; tokens: TokensInvitacion | null } {
  const u = new URL(href);
  const tokens = tokensInvitacion(u.hash);
  u.hash = "";
  return { enlace: u.searchParams.get("unirme") ? u.toString() : null, tokens };
}

/**
 * El enlace del email tal cual (el de Auth: …/auth/v1/verify?…&redirect_to=…?unirme=…) con la vuelta cambiada a ESTA app
 * (`origen`), para abrirlo aquí y volver con los tokens de la invitación. null si no es un enlace así.
 */
export function enlaceAuthHaciaAqui(texto: string, origen: string): string | null {
  let u: URL;
  try {
    u = new URL(texto.trim());
  } catch {
    return null;
  }
  if (!u.pathname.endsWith("/auth/v1/verify") || !u.searchParams.get("token")) return null;
  let codigo: string | null = null;
  try {
    codigo = new URL(u.searchParams.get("redirect_to") ?? "").searchParams.get("unirme");
  } catch {
    codigo = null;
  }
  if (!codigo) return null;
  const vuelta = new URL("/bienvenida", origen);
  vuelta.searchParams.set("unirme", codigo);
  u.searchParams.set("redirect_to", vuelta.toString());
  return u.toString();
}

/**
 * Pegar el enlace (o URL + anon) → POST /api/central/unirme. Con `tokens` (el enlace del email ya abierto en la app), van
 * con el enlace: así se une también una instalación nueva, sin cuenta local. Con `abrirEnlaceAuth` (la entrada), si se
 * pega el enlace del email sin abrir, se abre aquí (Auth lo comprueba y vuelve a esta app con los tokens).
 */
export function FormUnirme({
  inicial = "",
  tokens = null,
  abrirEnlaceAuth = false,
  alUnir,
  alVolver,
}: {
  inicial?: string;
  tokens?: TokensInvitacion | null;
  abrirEnlaceAuth?: boolean;
  alUnir: (url: string) => void;
  alVolver?: () => void;
}) {
  const { t } = useIdioma();
  const [aMano, setAMano] = useState(false);
  const [enlace, setEnlace] = useState(inicial);
  const [url, setUrl] = useState("");
  const [anon, setAnon] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      data-unirme
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const abrir = abrirEnlaceAuth && !aMano && !tokens ? enlaceAuthHaciaAqui(enlace, window.location.origin) : null;
        if (abrir) return window.location.assign(abrir);
        setEnviando(true);
        // DECISIONES 3.8: si es el enlace para pedir acceso (?acceso=…), su código queda para «Pide acceso».
        if (!aMano) guardarCodigoAcceso(enlace.trim());
        const cuerpo = aMano ? { url, anon } : tokens ? { enlace, access_token: tokens.access_token } : { enlace };
        const r = await llamar<{ activo: boolean; url: string }>("/api/central/unirme", { metodo: "POST", cuerpo });
        setEnviando(false);
        if (r.error) return setError(r.error.codigo === "error_red" && !r.error.mensaje ? t("app.error_red") : r.error.mensaje);
        alUnir(r.datos.url);
      }}
    >
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Link2 aria-hidden="true" />{t("v2.f2.unirme_titulo")}</h2>
      <p className="sub mt-1">{t("v2.f2.unirme_texto")}</p>
      {aMano ? (
        <>
          <label className="et" htmlFor="unirme-url">{t("v2.f2.unirme_url")}</label>
          <input id="unirme-url" name="url" type="url" required autoComplete="off" spellCheck={false} placeholder="https://….supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} />
          <label className="et" htmlFor="unirme-anon">{t("v2.f2.unirme_anon")}</label>
          <input id="unirme-anon" name="anon" required autoComplete="off" spellCheck={false} value={anon} onChange={(e) => setAnon(e.target.value)} aria-describedby="unirme-anon-ayuda" />
          <p id="unirme-anon-ayuda" className="sub mt-1">{t("v2.f2.unirme_anon_ayuda")}</p>
        </>
      ) : (
        <>
          <label className="et" htmlFor="unirme-enlace">{t("v2.f2.unirme_enlace")}</label>
          <input id="unirme-enlace" name="enlace" required autoComplete="off" spellCheck={false} placeholder="https://…" value={enlace} onChange={(e) => setEnlace(e.target.value)} />
        </>
      )}
      {error && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{error}</p>}
      <button type="submit" className={PRIMARIO} disabled={enviando}>
        {enviando ? t("v2.f2.unirme_uniendo") : t("v2.f2.unirme_boton")}
        <ArrowRight aria-hidden="true" />
      </button>
      <p className="sub mt-3.5 flex flex-wrap justify-center gap-4 text-center">
        <button type="button" className={ENLACE} onClick={() => setAMano((x) => !x)}>
          {aMano ? t("v2.f2.unirme_con_enlace") : t("v2.f2.unirme_a_mano")}
        </button>
        {alVolver && (
          <button type="button" className={ENLACE} onClick={alVolver}>{t("v2.f2.unirme_volver")}</button>
        )}
      </p>
    </form>
  );
}

/** Tras unirse con el enlace del email: elegir la contraseña con los tokens de la invitación. */
export function FormContrasenaInvitacion({ tokens, alHecho }: { tokens: TokensInvitacion; alHecho: () => void }) {
  const { t } = useIdioma();
  const [contrasena, setContrasena] = useState("");
  const [repetir, setRepetir] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      data-contrasena-invitacion
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (contrasena.length < MIN || contrasena.length > MAX) return setError(t("v2.f2.unirme_cn_corta"));
        if (contrasena !== repetir) return setError(t("v2.f2.unirme_cn_distintas"));
        setEnviando(true);
        const r = await llamar<{ cambiada: boolean }>("/api/central/contrasena-nueva", { metodo: "POST", cuerpo: { ...tokens, contrasena } });
        setEnviando(false);
        if (r.error) {
          if (r.error.codigo === "enlace_caducado") return setError(t("v2.f2.unirme_cn_caducado"));
          return setError(r.error.codigo === "error_red" && !r.error.mensaje ? t("app.error_red") : r.error.mensaje);
        }
        alHecho();
      }}
    >
      <h2 className="text-lg font-semibold">{t("v2.f2.unirme_cn_titulo")}</h2>
      <p className="sub mt-1">{t("v2.f2.unirme_cn_texto")}</p>
      <label className="et" htmlFor="inv-contrasena">{t("v2.f2.unirme_cn_contrasena")}</label>
      <CampoContrasena id="inv-contrasena" name="contrasena" required autoComplete="new-password" minLength={MIN} maxLength={MAX} value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
      <label className="et" htmlFor="inv-repetir">{t("v2.f2.unirme_cn_repetir")}</label>
      <CampoContrasena id="inv-repetir" name="repetir" required autoComplete="new-password" minLength={MIN} maxLength={MAX} value={repetir} onChange={(e) => setRepetir(e.target.value)} />
      {error && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{error}</p>}
      <button type="submit" className={PRIMARIO} disabled={enviando}>
        {enviando ? t("v2.f2.enviando") : t("v2.f2.unirme_cn_guardar")}
        <ArrowRight aria-hidden="true" />
      </button>
    </form>
  );
}

/** Ajustes → Servidor central, en modo local sin servidor: el mismo «Unirme a un servidor». Al unirse, a entrar de nuevo. */
export function BloqueUnirmeAjustes() {
  const { t } = useIdioma();
  const [unida, setUnida] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3 border-t border-[var(--borde)] pt-3" data-unirme-ajustes>
      {unida ? (
        <>
          <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{t("v2.f2.unirme_hecho_ajustes", { url: unida })}</p>
          <a className="btn btn-primario self-start" href="/bienvenida">{t("v2.f2.unirme_ir_entrar")}</a>
        </>
      ) : (
        <>
          <span className="sub">{t("v2.f2.unirme_pregunta")}</span>
          <FormUnirme alUnir={setUnida} />
        </>
      )}
    </div>
  );
}
