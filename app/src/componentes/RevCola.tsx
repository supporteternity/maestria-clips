"use client";
// F4a · Pantalla Revisión (V.revision de docs/maqueta-v2.html, V2-FR-030 y V2-FR-031). El director (o admin, o
// superadmin) ve lo que envían los clippers en prueba: «Ver en Drive», comentario, «Pedir cambios», «Aprobar y
// publicar» y «Dar el check». El clipper ve aquí sus envíos y lo que le han dicho. Permisos con puede() en el servidor
// (GET /api/central/revision); la barrera de verdad es el central. R2: los dos enlaces del envío (V2-FR-030) y la
// lista de encargos con su estado (V2-FR-052, GET /api/central/encargos), bajo lo demás.
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Check, FolderOpen, HardDrive, Layers, ListChecks, PartyPopper, Send } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { EnvioVisto, EstadoRevision } from "@/lib/central/revision";
import type { EncargoVisto } from "@/lib/central/encargos-lista";
import { Pantalla } from "./Pantalla";
import { EsqueletoFilas } from "./PBiblioteca";
import { AvisoFallo } from "./Estados";
import { useIdioma } from "./Idioma";

export type AccionEnvio = "cambios" | "aprobar" | "check";

const RED: Record<string, [string, string]> = { instagram: ["ig", "IG"], tiktok: ["tt", "TT"], youtube: ["yt", "YT"], facebook: ["fb", "FB"] };

/** Cuánto hace de una fecha ISO, corto: «8 min», «3 h», «2 d». */
export function haceCuanto(iso: string, ahora: number): string {
  const min = Math.max(0, Math.floor((ahora - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(min)) return "—";
  if (min < 60) return `${min} min`;
  if (min < 60 * 24) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / (60 * 24))} d`;
}

/** Solo se pinta como enlace lo que es http(s): nada de javascript: ni rutas raras. */
const enlaceSeguro = (url: string): string | null => (/^https?:\/\//i.test(url) ? url : null);

function Red({ red }: { red: string }) {
  const [clase, corto] = RED[red] ?? ["ig", red.slice(0, 2).toUpperCase()];
  return <span className={`red ${clase} flex-none`} role="img" aria-label={red} title={red}>{corto}</span>;
}

function Cuenta({ envio }: { envio: EnvioVisto }) {
  if (!envio.cuenta) return null;
  return <span className="inline-flex items-center gap-1.5"><Red red={envio.cuenta.red} />@{envio.cuenta.usuario}</span>;
}

export function TarjetaEnvio({ envio, ahora, ocupado, alHacer }: { envio: EnvioVisto; ahora: number; ocupado: boolean; alHacer: (a: AccionEnvio, comentario: string) => void }) {
  const { t } = useIdioma();
  const [comentario, setComentario] = useState("");
  const drive = enlaceSeguro(envio.enlace_drive);
  const perfil = envio.carpeta_perfil ? enlaceSeguro(envio.carpeta_perfil) : null;
  const n = envio.version_ids.length;
  const idComentario = `rev-com-${envio.id}`;
  return (
    <article className="tarjeta vidrio" aria-label={envio.clipper.nombre}>
      <div className="fila">
        <div className="ava !h-8 !w-8 text-[13px]" aria-hidden="true">{envio.clipper.nombre.slice(0, 1).toUpperCase()}</div>
        <b className="[overflow-wrap:anywhere]">{envio.clipper.nombre}</b>
        {envio.clipper.en_prueba === false ? <span className="chip ok">{t("v2.f4a.con_check")}</span> : <span className="chip aviso">{t("v2.f4a.en_prueba")}</span>}
        <Cuenta envio={envio} />
        <span className="chip gris"><Layers className="i14" aria-hidden="true" />{n === 1 ? t("v2.f4a.una_version") : t("v2.f4a.n_versiones", { n })} · {t(envio.tipo === "feed" ? "v2.f4a.modo_feed" : "v2.f4a.modo_trial")}</span>
        <span className="sp" />
        {drive && (
          <a className="btn btn-borde btn-peq" href={drive} target="_blank" rel="noopener noreferrer"><HardDrive className="i14" aria-hidden="true" />{t("v2.f4a.ver_drive")}</a>
        )}
        {perfil && perfil !== drive && (
          <a className="btn btn-borde btn-peq" href={perfil} target="_blank" rel="noopener noreferrer"><FolderOpen className="i14" aria-hidden="true" />{t("v2.f4a.ver_perfil")}</a>
        )}
        <span className="sub">{t("v2.f4a.hace", { t: haceCuanto(envio.creado_en, ahora) })}</span>
      </div>
      <div className="fila mt-3.5">
        <label htmlFor={idComentario} className="sr-only">{t("v2.f4a.comentario")}</label>
        <input id={idComentario} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder={t("v2.f4a.comentario")} className="!w-auto min-w-[200px] flex-1" maxLength={2000} />
        <button type="button" className="btn btn-peligro" disabled={ocupado} onClick={() => alHacer("cambios", comentario)}>{t("v2.f4a.pedir_cambios")}</button>
        <button type="button" className="btn btn-primario" disabled={ocupado} onClick={() => alHacer("aprobar", comentario)}><Check aria-hidden="true" />{t("v2.f4a.aprobar")}</button>
        {envio.clipper.en_prueba !== false && (
          <button type="button" className="btn btn-ok" disabled={ocupado} onClick={() => alHacer("check", comentario)}><BadgeCheck aria-hidden="true" />{t("v2.f4a.check")}</button>
        )}
      </div>
    </article>
  );
}

const CHIP_ESTADO = { pendiente: "aviso", cambios: "mal", aprobado: "ok" } as const;

export function ListaMisEnvios({ envios, ahora }: { envios: EnvioVisto[]; ahora: number }) {
  const { t } = useIdioma();
  if (!envios.length) return <p className="sub">{t("v2.f4a.sin_envios")}</p>;
  return (
    <ul className="flex flex-col">
      {envios.map((e) => (
        <li key={e.id} className="border-t border-[var(--borde)] py-3 first:border-t-0 first:pt-0 last:pb-0">
          <div className="fila">
            <span className={`chip ${CHIP_ESTADO[e.estado]}`}>{t(`v2.f4a.estado_${e.estado}`)}</span>
            <Cuenta envio={e} />
            <span className="chip gris">{e.version_ids.length === 1 ? t("v2.f4a.una_version") : t("v2.f4a.n_versiones", { n: e.version_ids.length })}</span>
            <span className="sp" />
            <span className="sub">{t("v2.f4a.hace", { t: haceCuanto(e.creado_en, ahora) })}</span>
          </div>
          {e.comentario && <p className="mt-1.5 [overflow-wrap:anywhere]">{t("v2.f4a.comentario_director", { texto: e.comentario })}</p>}
        </li>
      ))}
    </ul>
  );
}

const CHIP_ENCARGO = { pendiente: "aviso", en_curso: "morado", hecho: "ok", fallido: "mal" } as const;

export function ListaEncargos({ encargos, ahora }: { encargos: EncargoVisto[]; ahora: number }) {
  const { t } = useIdioma();
  if (!encargos.length) return <p className="sub">{t("v2.f4a.encargos_vacio")}</p>;
  return (
    <ul className="flex flex-col">
      {encargos.map((e) => {
        const esperando = e.estado === "pendiente" || e.estado === "en_curso";
        const para = e.para.soy_yo ? t("v2.f4a.encargo_para_ti") : t("v2.f4a.encargo_para", { quien: e.para.nombre ?? t("v2.f4a.encargo_alguien") });
        return (
          <li key={e.id} className="border-t border-[var(--borde)] py-3 first:border-t-0 first:pt-0 last:pb-0">
            <div className="fila">
              <span className={`chip ${CHIP_ENCARGO[e.estado]}`}>{t(`v2.f4a.encargo_estado_${e.estado}`)}</span>
              <b>{t(e.tipo === "crear_versiones" ? "v2.f4a.encargo_crear_versiones" : "v2.f4a.encargo_publicar")}</b>
              <span className="[overflow-wrap:anywhere]">{para}</span>
              <span className="sp" />
              <span className="sub">{esperando ? t("v2.f4a.encargo_esperando", { t: haceCuanto(e.creado_en, ahora) }) : t("v2.f4a.hace", { t: haceCuanto(e.actualizado_en, ahora) })}</span>
            </div>
            {e.estado === "fallido" && e.motivo && <p className="mt-1.5 [overflow-wrap:anywhere]">{t("v2.f4a.encargo_motivo", { texto: e.motivo })}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function RevCola() {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<{ cargando: true } | { cargando: false; fallo: true } | { cargando: false; datos: EstadoRevision }>({ cargando: true });
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  const [encargos, setEncargos] = useState<EncargoVisto[] | "fallo" | null>(null);

  const cargar = useCallback(async () => {
    const [r, e] = await Promise.all([llamar<EstadoRevision>("/api/central/revision"), llamar<{ encargos: EncargoVisto[] }>("/api/central/encargos")]);
    setAhora(Date.now());
    setEstado(r.error ? { cargando: false, fallo: true } : { cargando: false, datos: r.datos });
    setEncargos(e.error ? "fallo" : e.datos.encargos);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function hacer(envio: EnvioVisto, accion: AccionEnvio, comentario: string) {
    setOcupado(envio.id);
    setAviso(null);
    const r = await llamar<{ encargos?: number }>(`/api/central/revision/${encodeURIComponent(envio.id)}`, { metodo: "POST", cuerpo: accion === "cambios" ? { accion, comentario } : { accion } });
    setOcupado(null);
    if (r.error) return setAviso({ ok: false, texto: r.error.mensaje || t("app.error_red") });
    const quien = envio.clipper.nombre;
    setAviso({
      ok: true,
      texto: accion === "cambios" ? t("v2.f4a.hecho_cambios", { quien }) : accion === "aprobar" ? t("v2.f4a.hecho_aprobar", { quien, n: r.datos.encargos ?? 0 }) : t("v2.f4a.hecho_check", { quien }),
    });
    await cargar();
  }

  if (estado.cargando) return <Pantalla titulo="v2.nav.revision"><EsqueletoFilas filas={3} /></Pantalla>;
  if ("fallo" in estado) return <Pantalla titulo="v2.nav.revision"><AvisoFallo tipo="red" reintentar={() => void cargar()} /></Pantalla>;
  const d = estado.datos;
  return (
    <Pantalla titulo="v2.nav.revision">
      <p className="sub">{t(d.puede_revisar ? "v2.f4a.sub" : "v2.f4a.sub_clipper")}</p>
      {aviso && <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja ${aviso.ok ? "info" : ""}`}>{aviso.texto}</p>}
      {d.puede_revisar && (
        <section aria-label={t("v2.f4a.cola")} className="flex flex-col gap-4">
          {d.cola.length ? (
            d.cola.map((e) => <TarjetaEnvio key={e.id} envio={e} ahora={ahora} ocupado={ocupado === e.id} alHacer={(a, c) => void hacer(e, a, c)} />)
          ) : (
            <div className="tarjeta vidrio vacio"><PartyPopper className="mx-auto" aria-hidden="true" /><p className="mt-1.5">{t("v2.f4a.vacio")}</p></div>
          )}
        </section>
      )}
      {(!d.puede_revisar || d.mios.length > 0) && (
        <section className="tarjeta vidrio" aria-labelledby="rev-mios">
          <div className="fila mb-3">
            <h2 id="rev-mios" className="titulo-seccion"><Send className="i14 mr-1.5 inline" aria-hidden="true" />{t("v2.f4a.mis_envios")}</h2>
            <span className="sp" />
            {d.en_prueba === false && <span className="chip ok"><BadgeCheck className="i14" aria-hidden="true" />{t("v2.f4a.ya_check")}</span>}
          </div>
          <ListaMisEnvios envios={d.mios} ahora={ahora} />
        </section>
      )}
      <section className="tarjeta vidrio" aria-labelledby="rev-encargos">
        <h2 id="rev-encargos" className="titulo-seccion"><ListChecks className="i14 mr-1.5 inline" aria-hidden="true" />{t("v2.f4a.encargos")}</h2>
        <p className="sub mb-3">{t("v2.f4a.encargos_sub")}</p>
        {encargos === "fallo" ? <p role="alert" className="aviso-caja">{t("v2.f4a.encargos_fallo")}</p> : encargos ? <ListaEncargos encargos={encargos} ahora={ahora} /> : <EsqueletoFilas filas={2} />}
      </section>
    </Pantalla>
  );
}
