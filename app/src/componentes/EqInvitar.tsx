"use client";
// F2 · «Invitar a alguien» (invitar() de docs/maqueta-v2.html): email, rol y clientes. Los roles del desplegable son
// quienPuedeInvitar(rol); el servidor lo vuelve a comprobar (403 sin_permiso). También la ventana común de F2.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link2, Send, UserPlus, X, type LucideIcon } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import { llamar } from "@/lib/llamar";
import { quienPuedeInvitar } from "@/lib/permisos";
import type { Rol } from "@/lib/central/tipos";
import type { ClienteMio } from "@/lib/central/clientes";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";

/** Nombre del rol en el idioma de la interfaz. */
export function claveRol(rol: Rol): ClaveTexto {
  return `v2.f2.rol.${rol}` as ClaveTexto;
}

/** Ventana de F2 (clases .capa y .ventana de la app): se cierra con Escape, ✕ o el fondo; el foco va a ✕ al abrir. */
export function VentanaF2({ titulo, icono: Icono, alCerrar, children }: { titulo: string; icono: LucideIcon; alCerrar: () => void; children: React.ReactNode }) {
  const { t } = useIdioma();
  const modal = useVentanaModal<HTMLDivElement>(alCerrar);
  const cerrar = useRef<HTMLButtonElement>(null);
  useEffect(() => cerrar.current?.focus(), []);
  // En un portal: el vidrio (backdrop-filter) de una tarjeta encerraría la capa «fixed» dentro de ella.
  return createPortal(
    <div className="capa" onClick={(e) => e.target === e.currentTarget && alCerrar()}>
      <div ref={modal} className="ventana" role="dialog" aria-modal="true" aria-labelledby="f2-ventana-titulo">
        <h2 id="f2-ventana-titulo">
          <Icono aria-hidden="true" />
          {titulo}
          <button ref={cerrar} type="button" className="ml-auto grid h-[34px] w-[34px] place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("v2.f2.cerrar")} onClick={alCerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** El formulario (sin ventana, para poder pintarlo en pruebas). `clientes`: donde quien invita tiene rol. */
export function FormInvitar({ rol, clientes, activo, alHecho, alCancelar }: { rol: Rol; clientes: ClienteMio[]; activo: string | null; alHecho: () => void; alCancelar: () => void }) {
  const { t } = useIdioma();
  const roles = quienPuedeInvitar(rol);
  const [email, setEmail] = useState("");
  const [rolNuevo, setRolNuevo] = useState<Rol>(roles.includes("clipper") ? "clipper" : (roles[0] ?? "clipper"));
  const [elegidos, setElegidos] = useState<string[]>(activo ? [activo] : []);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);
  // A1: enlace de invitación (central sin SMTP). undefined: no pedido; null: ya tiene cuenta.
  const [enlace, setEnlace] = useState<string | null | undefined>(undefined);
  // Safari rechaza writeText tras esperar a la red: si no se copió, se dice y el foco va al campo con el enlace.
  const [copiado, setCopiado] = useState(false);
  // Solo los clientes donde quien invita puede dar ese rol.
  const posibles = clientes.filter((c) => quienPuedeInvitar(c.rol).includes(rolNuevo));

  const invitar = async (modo?: "enlace") => {
    const destino = elegidos.filter((id) => posibles.some((c) => c.id === id));
    if (!destino.length) return setError(t("v2.f2.elige_cliente"));
    // Opción a del dueño (21-dic): el enlace solo para quien no tiene otros clientes; con varios, por email.
    if (modo && destino.length > 1) return setError(t("v2.f2.enlace_un_cliente"));
    setEnviando(true);
    setError(null);
    setEnlace(undefined);
    let ultimo: string | null = null;
    // Con varios clientes, cada enlace anula el anterior: vale el último, que es el que se copia.
    for (const cliente_id of destino) {
      const r = await llamar<{ enlace?: string | null }>("/api/central/equipo/invitar", { metodo: "POST", cuerpo: { email, rol: rolNuevo, cliente_id, ...(modo && { modo }) } });
      if (r.error) {
        setEnviando(false);
        return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
      }
      ultimo = r.datos.enlace ?? null;
    }
    setEnviando(false);
    if (modo) {
      setCopiado(ultimo ? ((await navigator.clipboard?.writeText(ultimo).then(() => true, () => false)) ?? false) : false);
      setEnlace(ultimo);
    } else setHecho(true);
    alHecho();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void invitar();
      }}
    >
      <label className="et" htmlFor="f2-inv-email">{t("v2.f2.email")}</label>
      <input id="f2-inv-email" type="email" required autoComplete="off" placeholder="email@…" value={email} onChange={(e) => setEmail(e.target.value)} />
      <label className="et" htmlFor="f2-inv-rol">{t("v2.f2.rol")}</label>
      <select id="f2-inv-rol" value={rolNuevo} onChange={(e) => setRolNuevo(e.target.value as Rol)}>
        {roles.map((r) => (
          <option key={r} value={r}>{t(claveRol(r))}</option>
        ))}
      </select>
      <fieldset className="mt-1">
        <legend className="mb-1.5 mt-3 text-xs font-semibold text-[var(--texto-2)]">{t("v2.f2.clientes_varios")}</legend>
        <div className="fila">
          {posibles.map((c) => (
            <label key={c.id} className="chip gris cursor-pointer">
              <input
                type="checkbox"
                className="!w-auto"
                checked={elegidos.includes(c.id)}
                onChange={(e) => setElegidos((xs) => (e.target.checked ? [...xs, c.id] : xs.filter((x) => x !== c.id)))}
              />
              {c.nombre}
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="aviso-caja mt-3">{error}</p>}
      {hecho && <p role="status" className="aviso-caja info mt-3">{t("v2.f2.invitacion_hecha")}</p>}
      {enlace !== undefined && (
        <div role="status" className="aviso-caja info mt-3">
          {enlace ? t(copiado ? "v2.f2.enlace_copiado" : "v2.f2.enlace_no_copiado") : t("v2.f2.enlace_ya_tiene_cuenta")}
          {enlace && <input readOnly autoFocus={!copiado} aria-label={t("v2.f2.enlace_invitacion")} className="mt-2" value={enlace} onFocus={(e) => e.currentTarget.select()} />}
        </div>
      )}
      <div className="fila mt-[18px]">
        <span className="sp" />
        <button type="button" className="btn btn-borde" onClick={alCancelar}>{hecho || enlace !== undefined ? t("v2.f2.cerrar") : t("v2.f2.cancelar")}</button>
        <button type="button" className="btn btn-borde" disabled={enviando} onClick={(e) => e.currentTarget.form?.reportValidity() && void invitar("enlace")}>
          <Link2 aria-hidden="true" />
          {t("v2.f2.copiar_enlace_invitacion")}
        </button>
        <button className="btn btn-primario" disabled={enviando}>
          <Send aria-hidden="true" />
          {enviando ? t("v2.f2.enviando") : t("v2.f2.enviar_invitacion")}
        </button>
      </div>
    </form>
  );
}

export function VentanaInvitar(props: { rol: Rol; clientes: ClienteMio[]; activo: string | null; alHecho: () => void; alCerrar: () => void }) {
  const { t } = useIdioma();
  return (
    <VentanaF2 titulo={t("v2.f2.invitar_titulo")} icono={UserPlus} alCerrar={props.alCerrar}>
      <FormInvitar rol={props.rol} clientes={props.clientes} activo={props.activo} alHecho={props.alHecho} alCancelar={props.alCerrar} />
    </VentanaF2>
  );
}
