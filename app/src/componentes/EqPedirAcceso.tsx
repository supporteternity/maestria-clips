"use client";
// F2 · «Pide acceso» (pantalla de entrar de docs/maqueta-v2.html): solo en modo central. Crea la cuenta en el central
// (pendiente) y la solicitud; la persona no entra hasta que un administrador la aprueba con un rol.
// DECISIONES 3.8: la solicitud va al cliente del enlace que comparte su equipo (?acceso=<código>); sin él, la pantalla lo
// explica y no enseña el formulario. DECISIONES 2.3 (b): con la invitación por email sin abrir, «abre el enlace del email»
// y la opción de reenviarlo (el email de elegir contraseña de «¿Olvidaste tu contraseña?», que ya pone su límite).
import { useEffect, useState } from "react";
import { Mail, Send, UserPlus } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { useIdioma } from "./Idioma";
import { VentanaF2 } from "./EqInvitar";

/** Donde la entrada guarda el código del enlace mientras la app se une al servidor (la URL se limpia al leerla). */
export const CLAVE_CODIGO_ACCESO = "mclips.acceso";

/** El código de ?acceso= de una URL, o null. */
export function codigoAccesoDe(href: string): string | null {
  try {
    return new URL(href).searchParams.get("acceso")?.trim() || null;
  } catch {
    return null;
  }
}

/** Guarda el código de ?acceso= de `href` (si lo trae) para «Pide acceso»: la entrada limpia la URL al leerla. */
export function guardarCodigoAcceso(href: string): void {
  const c = codigoAccesoDe(href);
  if (!c) return;
  try {
    sessionStorage.setItem(CLAVE_CODIGO_ACCESO, c);
  } catch {
    // Sin sessionStorage: «Pide acceso» lo explicará y pedirá abrir el enlace otra vez.
  }
}

/** El código del enlace: el de la URL o el que guardó la entrada al unirse. */
function codigoGuardado(): string | null {
  if (typeof window === "undefined") return null;
  const deUrl = codigoAccesoDe(window.location.href);
  if (deUrl) return deUrl;
  try {
    return sessionStorage.getItem(CLAVE_CODIGO_ACCESO);
  } catch {
    return null;
  }
}

/** «Ya tienes una invitación: abre el enlace del email» y «Reenviar el email» (POST /api/sesion/recuperar). */
export function AvisoInvitacionPendiente({ email }: { email: string }) {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<"nada" | "enviando" | "enviado">("nada");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-3" data-invitacion-pendiente>
      <p role="alert" className="aviso-caja info">{t("v2.f2.pide_inv_pendiente")}</p>
      {estado === "enviado" ? (
        <p role="status" className="sub mt-2">{t("v2.f2.pide_reenviado")}</p>
      ) : (
        <button
          type="button"
          className="btn btn-borde mt-2"
          disabled={estado === "enviando"}
          onClick={async () => {
            setEstado("enviando");
            setError(null);
            const r = await llamar<{ enviado: boolean }>("/api/sesion/recuperar", { metodo: "POST", cuerpo: { email } });
            if (r.error) {
              setEstado("nada");
              return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
            }
            setEstado("enviado");
          }}
        >
          <Mail aria-hidden="true" />
          {t("v2.f2.pide_reenviar")}
        </button>
      )}
      {error && <p role="alert" className="aviso-caja mt-2">{error}</p>}
    </div>
  );
}

export function FormPedirAcceso({ alCancelar, codigo = null }: { alCancelar: () => void; codigo?: string | null }) {
  const { t } = useIdioma();
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<"pendiente" | "activa" | null>(null);
  const [invPendiente, setInvPendiente] = useState(false);
  if (!codigo && !hecho) {
    return (
      <>
        <p role="status" className="aviso-caja info mt-3" data-pide-sin-enlace>{t("v2.f2.pide_sin_enlace")}</p>
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-primario" onClick={alCancelar}>{t("v2.f2.cerrar")}</button>
        </div>
      </>
    );
  }
  if (hecho) {
    return (
      <>
        <p role="status" className="aviso-caja info mt-3">{hecho === "activa" ? t("v2.f2.pide_activa") : t("v2.f2.pide_enviada")}</p>
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-primario" onClick={alCancelar}>{t("v2.f2.cerrar")}</button>
        </div>
      </>
    );
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setError(null);
        setInvPendiente(false);
        const r = await llamar<{ estado: "pendiente" | "activa" }>("/api/central/solicitudes", { metodo: "POST", cuerpo: { nombre, email, contrasena, codigo } });
        setEnviando(false);
        if (r.error?.codigo === "invitacion_pendiente") return setInvPendiente(true);
        if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
        setHecho(r.datos.estado);
      }}
    >
      <p className="sub mt-1">{t("v2.f2.pide_texto")}</p>
      <label className="et" htmlFor="f2-pide-nombre">{t("v2.f2.tu_nombre")}</label>
      <input id="f2-pide-nombre" required autoComplete="name" value={nombre} onChange={(e) => setNombre(e.target.value)} />
      <label className="et" htmlFor="f2-pide-email">{t("v2.f2.email")}</label>
      <input id="f2-pide-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="et" htmlFor="f2-pide-contrasena">{t("v2.f2.contrasena")}</label>
      <input id="f2-pide-contrasena" type="password" required minLength={8} autoComplete="new-password" value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
      {invPendiente && <AvisoInvitacionPendiente email={email} />}
      {error && <p role="alert" className="aviso-caja mt-3">{error}</p>}
      <div className="fila mt-[18px]">
        <span className="sp" />
        <button type="button" className="btn btn-borde" onClick={alCancelar}>{t("v2.f2.cancelar")}</button>
        <button className="btn btn-primario" disabled={enviando}>
          <Send aria-hidden="true" />
          {enviando ? t("v2.f2.enviando") : t("v2.f2.enviar_solicitud")}
        </button>
      </div>
    </form>
  );
}

/** «¿Nuevo? Pide acceso» debajo de Entrar. Solo en modo central (GET /api/sesion dice modo: "central"); en local, nada. */
export function EnlacePideAcceso() {
  const { t } = useIdioma();
  const [central, setCentral] = useState(false);
  const [abierta, setAbierta] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void llamar<{ modo?: string }>("/api/sesion").then((r) => {
      if (!vivo || r.error) return;
      setCentral(r.datos.modo === "central");
      // Con el enlace de su equipo (?acceso=…), la ventana se abre sola.
      const c = r.datos.modo === "central" ? codigoGuardado() : null;
      setCodigo(c);
      if (c) setAbierta(true);
    });
    return () => {
      vivo = false;
    };
  }, []);
  if (!central) return null;
  return (
    <>
      <p className="sub mt-3.5 text-center">
        {t("v2.f2.nuevo_pregunta")}{" "}
        <button type="button" className="font-semibold text-[var(--primario)] underline-offset-2 hover:underline" onClick={() => setAbierta(true)}>
          {t("v2.f2.pide_acceso")}
        </button>
      </p>
      {abierta && (
        <VentanaF2 titulo={t("v2.f2.pide_titulo")} icono={UserPlus} alCerrar={() => setAbierta(false)}>
          <FormPedirAcceso codigo={codigo} alCancelar={() => setAbierta(false)} />
        </VentanaF2>
      )}
    </>
  );
}
