"use client";
// F2 · pantalla Clientes (V.clientes de docs/maqueta-v2.html): una tarjeta por cliente con su director, cuentas y
// clippers; «Abrir» y «Equipo» lo dejan como cliente activo. «Nuevo cliente», solo superadmin (el central también lo
// exige). Aquí vive también el selector de cliente de la barra lateral (V2-FR-013).
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Building2, Plus } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { DESTINO_TODOS, conTodosEnUrl } from "@/lib/todos-clientes";
import type { ResumenCliente } from "@/lib/central/equipo";
import type { ClienteMio } from "@/lib/central/clientes";
import type { Rol } from "@/lib/central/tipos";
import { useIdioma } from "./Idioma";
import { Cargando, AvisoFallo, type Fallo } from "./Estados";
import { VentanaF2 } from "./EqInvitar";

export function ClientesVista({ rol, clientes, alAbrir, alNuevo }: { rol: Rol; clientes: ResumenCliente[]; alAbrir: (id: string, destino: "/" | "/equipo") => void; alNuevo: () => void }) {
  const { t, idioma } = useIdioma();
  return (
    <>
      {rol === "superadmin" && (
        <div className="fila">
          <span className="sp" />
          <button type="button" className="btn btn-primario" onClick={alNuevo}>
            <Plus aria-hidden="true" />
            {t("v2.f2.nuevo_cliente")}
          </button>
        </div>
      )}
      {clientes.length === 0 ? (
        <p className="sub">{t("v2.f2.sin_clientes")}</p>
      ) : (
        <div className="rejilla g3">
          {clientes.map((c) => (
            <div key={c.id} className="tarjeta vidrio">
              <div className="fila !flex-nowrap">
                <div className="logo-maestria h-[42px] w-[42px] flex-none text-base font-bold text-white" aria-hidden="true">{c.nombre.charAt(0).toUpperCase()}</div>
                <div className="min-w-0">
                  <h3 className="text-[15.5px] font-semibold [overflow-wrap:anywhere]">{c.nombre}</h3>
                  <p className="sub">{c.directores.length ? t("v2.f2.director", { nombres: c.directores.join(", ") }) : t("v2.f2.sin_director")}</p>
                </div>
              </div>
              <div className="fila my-3.5">
                <span className="chip gris">{t("v2.f2.cuentas", { n: c.cuentas })}</span>
                <span className="chip gris">{t("v2.f2.clippers", { n: c.clippers })}</span>
                <span className="chip">{t("v2.c4.vistas_mes", { n: c.vistas_mes, v: c.vistas_mes.toLocaleString(idioma === "en" ? "en-US" : "es-ES") })}</span>
              </div>
              <div className="fila">
                <button type="button" className="btn btn-borde btn-peq" onClick={() => alAbrir(c.id, "/")}>
                  <ArrowUpRight aria-hidden="true" className="i14" />
                  {t("v2.f2.abrir")}
                </button>
                <button type="button" className="btn btn-borde btn-peq" onClick={() => alAbrir(c.id, "/equipo")}>{t("v2.f2.equipo")}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function VentanaNuevoCliente({ alHecho, alCerrar }: { alHecho: () => void; alCerrar: () => void }) {
  const { t } = useIdioma();
  const [nombre, setNombre] = useState("");
  const [usuario, setUsuario] = useState("");
  const [director, setDirector] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <VentanaF2 titulo={t("v2.f2.nuevo_cliente")} icono={Building2} alCerrar={alCerrar}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setEnviando(true);
          setError(null);
          const r = await llamar("/api/central/clientes-admin", { metodo: "POST", cuerpo: { nombre, email_usuario: usuario || undefined, email_director: director || undefined } });
          setEnviando(false);
          if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
          alHecho();
        }}
      >
        <label className="et" htmlFor="f2-cli-nombre">{t("v2.f2.nombre_marca")}</label>
        <input id="f2-cli-nombre" required placeholder={t("v2.f2.nombre_marca_ej")} value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <label className="et" htmlFor="f2-cli-usuario">{t("v2.f2.email_usuario")}</label>
        <input id="f2-cli-usuario" type="email" placeholder="cliente@…" value={usuario} onChange={(e) => setUsuario(e.target.value)} aria-describedby="f2-cli-ayuda" />
        <label className="et" htmlFor="f2-cli-director">{t("v2.f2.email_director")}</label>
        <input id="f2-cli-director" type="email" placeholder="director@…" value={director} onChange={(e) => setDirector(e.target.value)} aria-describedby="f2-cli-ayuda" />
        <p id="f2-cli-ayuda" className="sub mt-1">{t("v2.f2.opcional")}</p>
        {error && <p role="alert" className="aviso-caja mt-3">{error}</p>}
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.f2.cancelar")}</button>
          <button className="btn btn-primario" disabled={enviando}>{enviando ? t("v2.f2.enviando") : t("v2.f2.crear_invitar")}</button>
        </div>
      </form>
    </VentanaF2>
  );
}

/** Deja el cliente como activo (PUT /api/central/clientes) y recarga en `destino`: ninguna pantalla se queda con el anterior. */
export async function elegirCliente(id: string, destino: string): Promise<string | null> {
  const r = await llamar("/api/central/clientes", { metodo: "PUT", cuerpo: { cliente_id: id } });
  if (r.error) return r.error.mensaje;
  window.location.assign(destino);
  return null;
}

export function PantallaClientes() {
  const { t } = useIdioma();
  const [datos, setDatos] = useState<{ rol: Rol; clientes: ResumenCliente[] } | null>(null);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    setFallo(null);
    const r = await llamar<{ rol: Rol; clientes: ResumenCliente[] }>("/api/central/clientes-admin");
    if (r.error) {
      if (r.estado === 401 || r.estado === 0) return setFallo(r.estado === 401 ? "sin_sesion" : "red");
      return setError(r.error.mensaje);
    }
    setDatos(r.datos);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  if (fallo) return <AvisoFallo tipo={fallo} reintentar={() => void cargar()} />;
  if (error) return <p role="alert" className="aviso-caja">{error}</p>;
  if (!datos) return <Cargando />;
  return (
    <>
      {aviso && <p role="status" className="aviso-caja info">{aviso}</p>}
      <ClientesVista
        rol={datos.rol}
        clientes={datos.clientes}
        alNuevo={() => setNuevo(true)}
        alAbrir={async (id, destino) => {
          const e = await elegirCliente(id, destino);
          if (e) setError(e);
        }}
      />
      {nuevo && (
        <VentanaNuevoCliente
          alCerrar={() => setNuevo(false)}
          alHecho={() => {
            setNuevo(false);
            setAviso(t("v2.f2.cliente_creado"));
            void cargar();
          }}
        />
      )}
    </>
  );
}

export interface OpcionSelector {
  /** id del cliente, o «todos» (Todos los clientes). */
  id: string;
  /** null en «todos» (la interfaz pone el texto en su idioma). */
  nombre: string | null;
}

/**
 * Opciones del selector de cliente de la barra lateral (V2-FR-013, `pintar()` de la maqueta): lo tienen superadmin,
 * admin, director y clipper; «Todos los clientes», solo superadmin y admin. null = sin selector.
 */
export function opcionesSelectorCliente(rol: Rol | null, clientes: ClienteMio[]): OpcionSelector[] | null {
  if (!rol || !["superadmin", "admin", "director", "clipper"].includes(rol)) return null;
  const lista: OpcionSelector[] = clientes.map((x) => ({ id: x.id, nombre: x.nombre }));
  return rol === "superadmin" || rol === "admin" ? [{ id: "todos", nombre: null }, ...lista] : lista;
}

/**
 * Selector de cliente (pintar() de la maqueta). Vacío para admin de clippers y usuario. «todos» abre Inicio con la vista
 * agregada de todos los clientes (fase 9: /?cliente=todos, con la pestaña «Por cliente»).
 */
export function SelectorClienteVista({ rol, clientes, activo, alElegir }: { rol: Rol | null; clientes: ClienteMio[]; activo: string | null; alElegir: (id: string) => void }) {
  const { t } = useIdioma();
  const opciones = opcionesSelectorCliente(rol, clientes);
  if (!opciones) return null;
  return (
    <div className="px-1 pb-2">
      <label className="mx-2 mb-1.5 mt-1 block text-[10.5px] font-semibold uppercase tracking-[.12em] text-[var(--texto-3)]" htmlFor="f2-selector-cliente">{t("v2.f2.cliente")}</label>
      <select id="f2-selector-cliente" value={activo ?? ""} onChange={(e) => alElegir(e.target.value)}>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>{o.nombre ?? t("v2.f2.todos_clientes")}</option>
        ))}
      </select>
    </div>
  );
}

/**
 * Qué marca el selector (fase 9): en Inicio con ?cliente=todos, «Todos los clientes» (solo superadmin y admin, los que
 * tienen esa opción); si no, el cliente activo.
 */
export function activoDelSelector(rol: Rol | null, ruta: string | null, busqueda: string, activo: string | null): string | null {
  const puede = rol === "superadmin" || rol === "admin";
  return puede && ruta === "/" && conTodosEnUrl(busqueda) ? "todos" : activo;
}

/** El selector con sus datos (GET /api/central/clientes). Para montarlo en la barra lateral en modo central. */
export function SelectorCliente({ rol }: { rol: Rol | null }) {
  const ruta = usePathname();
  const [datos, setDatos] = useState<{ clientes: ClienteMio[]; activo: string | null } | null>(null);
  // U6-3: si la lectura falla se dice, con Reintentar (antes el selector desaparecía sin más).
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    setFallo(null);
    void llamar<{ clientes: ClienteMio[]; activo: string | null }>("/api/central/clientes").then((r) => {
      if (!vivo) return;
      if (r.error) setFallo(r.estado === 401 ? "sin_sesion" : "red");
      else setDatos(r.datos);
    });
    return () => {
      vivo = false;
    };
  }, [rol, vuelta]);
  if (fallo) return <AvisoFallo tipo={fallo} reintentar={() => setVuelta((n) => n + 1)} />;
  if (!datos) return null;
  // Fase 9: en Inicio con «Todos los clientes», el selector lo dice (solo se pinta en el navegador, tras leer los datos).
  return (
    <SelectorClienteVista
      rol={rol}
      clientes={datos.clientes}
      activo={activoDelSelector(rol, ruta, window.location.search, datos.activo)}
      alElegir={(id) => (id === "todos" ? window.location.assign(DESTINO_TODOS) : void elegirCliente(id, window.location.pathname))}
    />
  );
}
