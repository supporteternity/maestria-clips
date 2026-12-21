"use client";
// F4a · «Enviar a revisión» (V2-FR-030): el clipper en prueba no publica directo; elige un clip con versiones, las
// versiones, la cuenta, el modo y el enlace de Drive (por defecto, el de su perfil) y lo manda a su director.
// El botón solo sale en modo central y si el rol edita pero no publica directo (GET /api/central/revision → puede_enviar).
import { useEffect, useState } from "react";
import { Send, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { CuentaVista, EstadoRevision } from "@/lib/central/revision";
import { tramo, type BrutoGaleria } from "@/lib/galeria-vista";
import { esArchivoDeDrive } from "@/lib/drive";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";
import { AvisoFallo, falloAvisable, type Fallo } from "./Estados";

export interface ClipEnvio {
  id: string;
  titulo: string;
}

/** Los clips de la galería que ya tienen versiones (lo único que se puede mandar a revisar). */
export function clipsConVersiones(galeria: BrutoGaleria[]): ClipEnvio[] {
  return galeria.flatMap((b) => b.clips.filter((c) => c.estado === "versiones").map((c) => ({ id: c.id, titulo: c.primera_frase ? `«${c.primera_frase}»` : tramo(c.inicio_s, c.fin_s) })));
}

/**
 * Cuerpo de POST /api/central/revision; null si falta la cuenta o alguna versión. El enlace solo si se escribió.
 * Con una cuenta compartida de otro clipper (`porVersion`), también el enlace del archivo de cada versión marcada
 * (`enlaces_version`); si falta alguno o no es de un archivo de Drive (S1-1), null.
 */
export function cuerpoEnvio(f: { cuenta: string; versiones: string[]; tipo: "trial" | "feed"; enlace: string; porVersion?: boolean; enlaces?: Record<string, string> }): Record<string, unknown> | null {
  if (!f.cuenta || !f.versiones.length) return null;
  const enlace = f.enlace.trim();
  let enlaces_version: Record<string, string> | null = null;
  if (f.porVersion) {
    enlaces_version = {};
    for (const v of f.versiones) {
      const url = (f.enlaces?.[v] ?? "").trim();
      if (!url || !esArchivoDeDrive(url)) return null;
      enlaces_version[v] = url;
    }
  }
  return { cuenta_social_id: f.cuenta, version_ids: f.versiones, tipo: f.tipo, ...(enlace ? { enlace_drive: enlace } : {}), ...(enlaces_version ? { enlaces_version } : {}) };
}

interface VersionVista {
  id: string;
  gancho: string | null;
}

export function FormEnvio({
  clips,
  cuentas,
  carpetaDrive,
  alCerrar,
  alEnviado,
}: {
  clips: ClipEnvio[];
  cuentas: CuentaVista[];
  carpetaDrive: string | null;
  alCerrar: () => void;
  alEnviado: () => void;
}) {
  const { t } = useIdioma();
  const modal = useVentanaModal<HTMLFormElement>(alCerrar);
  const [clip, setClip] = useState(clips[0]?.id ?? "");
  // U6-3: si la lectura de las versiones falla se dice, con Reintentar (antes salía como «sin versiones»).
  const [falloVersiones, setFalloVersiones] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  const [versiones, setVersiones] = useState<VersionVista[] | null>(null);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [cuenta, setCuenta] = useState(cuentas[0]?.id ?? "");
  const [tipo, setTipo] = useState<"trial" | "feed">("trial");
  const [enlace, setEnlace] = useState("");
  const [enlaces, setEnlaces] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    if (!clip) return;
    let vivo = true;
    setFalloVersiones(false);
    void llamar<{ versiones: VersionVista[] }>(`/api/clips/${encodeURIComponent(clip)}/versiones`).then((r) => {
      if (!vivo) return;
      setFalloVersiones(!!r.error);
      const lista = r.error ? [] : r.datos.versiones;
      setVersiones(lista);
      setMarcadas(lista.map((v) => v.id));
    });
    return () => {
      vivo = false;
    };
  }, [clip, vuelta]);

  // Cuenta compartida de otro clipper: su app baja cada versión de su enlace de archivo (una carpeta no le sirve).
  const porVersion = cuentas.find((c) => c.id === cuenta)?.compartida_de_otro === true;
  const cuerpo = cuerpoEnvio({ cuenta, versiones: marcadas, tipo, enlace, porVersion, enlaces });
  const malEnlace = (v: string) => !!enlaces[v]?.trim() && !esArchivoDeDrive(enlaces[v]);

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!cuerpo) return;
    setEnviando(true);
    setFallo(null);
    const r = await llamar<{ envio: { id: string } }>("/api/central/revision", { metodo: "POST", cuerpo });
    setEnviando(false);
    if (r.error) return setFallo(r.error.mensaje || t("app.error_red"));
    alEnviado();
  }

  return (
    <div className="capa" onClick={(e) => e.target === e.currentTarget && alCerrar()}>
      <form ref={modal} role="dialog" aria-modal="true" aria-labelledby="rev-envio-titulo" className="ventana" onSubmit={enviar}>
        <div className="fila">
          <h2 id="rev-envio-titulo"><Send aria-hidden="true" />{t("v2.f4a.enviar_titulo")}</h2>
          <span className="sp" />
          <button type="button" className="btn btn-borde btn-peq" aria-label={t("v2.f4a.cancelar")} onClick={alCerrar}><X className="i14" /></button>
        </div>
        <p className="sub mt-1">{t("v2.f4a.enviar_sub")}</p>
        {!clips.length ? (
          <p className="aviso-caja info mt-3">{t("v2.f4a.sin_clips")}</p>
        ) : (
          <>
            <label className="et" htmlFor="rev-clip">{t("v2.f4a.clip")}</label>
            <select id="rev-clip" value={clip} onChange={(e) => { setClip(e.target.value); setVersiones(null); }} aria-label={t("v2.f4a.elige_clip")}>
              {clips.map((c) => <option key={c.id} value={c.id}>{c.titulo}</option>)}
            </select>
            <fieldset className="mt-3">
              <legend className="et !mt-0">{t("v2.f4a.versiones")}</legend>
              {falloVersiones ? (
                <AvisoFallo tipo="red" reintentar={() => setVuelta((n) => n + 1)} />
              ) : versiones === null ? (
                <p className="sub" role="status">{t("v2.f4a.cargando_versiones")}</p>
              ) : (
                <div className="fila">
                  {versiones.map((v, i) => (
                    <label key={v.id} className="chip gris cursor-pointer" title={v.gancho ?? undefined}>
                      <input type="checkbox" className="!w-auto" checked={marcadas.includes(v.id)} onChange={(e) => setMarcadas((m) => (e.target.checked ? [...m, v.id] : m.filter((x) => x !== v.id)))} />
                      {t("v2.f4a.version", { n: i + 1 })}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          </>
        )}
        {cuentas.length ? (
          <div className="rejilla g2 mt-1">
            <div>
              <label className="et" htmlFor="rev-cuenta">{t("v2.f4a.cuenta")}</label>
              <select id="rev-cuenta" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
                {cuentas.map((c) => <option key={c.id} value={c.id}>@{c.usuario} · {c.red}</option>)}
              </select>
            </div>
            <div>
              <label className="et" htmlFor="rev-modo">{t("v2.f4a.modo")}</label>
              <select id="rev-modo" value={tipo} onChange={(e) => setTipo(e.target.value === "feed" ? "feed" : "trial")}>
                <option value="trial">{t("v2.f4a.modo_trial")}</option>
                <option value="feed">{t("v2.f4a.modo_feed")}</option>
              </select>
            </div>
          </div>
        ) : (
          <p className="aviso-caja mt-3">{t("v2.f4a.sin_cuentas")}</p>
        )}
        {porVersion && (
          <fieldset className="mt-3" aria-describedby="rev-enlaces-ayuda">
            <legend className="et !mt-0">{t("v2.f4a.enlaces_version")}</legend>
            <p id="rev-enlaces-ayuda" className="sub">{t("v2.f4a.enlaces_version_ayuda")}</p>
            {(versiones ?? []).map((v, i) =>
              marcadas.includes(v.id) ? (
                <div key={v.id}>
                  <label className="et" htmlFor={`rev-enlace-${v.id}`}>{t("v2.f4a.enlace_version", { n: i + 1 })}</label>
                  <input id={`rev-enlace-${v.id}`} type="url" required value={enlaces[v.id] ?? ""} onChange={(e) => setEnlaces((m) => ({ ...m, [v.id]: e.target.value }))} placeholder="https://drive.google.com/file/d/…" autoComplete="off" aria-invalid={malEnlace(v.id) || undefined} aria-describedby={malEnlace(v.id) ? `rev-enlace-${v.id}-mal` : undefined} />
                  {malEnlace(v.id) && <p id={`rev-enlace-${v.id}-mal`} className="sub mt-1" role="alert">{t("v2.f4a.enlace_no_archivo")}</p>}
                </div>
              ) : null,
            )}
          </fieldset>
        )}
        <label className="et" htmlFor="rev-enlace">{t("v2.f4a.enlace")}</label>
        <input id="rev-enlace" type="url" value={enlace} onChange={(e) => setEnlace(e.target.value)} placeholder={carpetaDrive ?? "https://drive.google.com/drive/folders/…"} aria-describedby="rev-enlace-ayuda" autoComplete="off" />
        <p id="rev-enlace-ayuda" className="sub mt-1">{t("v2.f4a.enlace_ayuda")}</p>
        {fallo && <p role="alert" className="aviso-caja mt-3">{fallo}</p>}
        <div className="fila mt-4">
          <span className="sp" />
          <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.f4a.cancelar")}</button>
          <button className="btn btn-primario" disabled={enviando || !cuerpo}><Send aria-hidden="true" />{enviando ? t("v2.f4a.enviando") : t("v2.f4a.enviar")}</button>
        </div>
      </form>
    </div>
  );
}

/** Botón de la galería: solo para quien edita pero no publica directo (clipper en prueba), en modo central. */
export function BotonEnviarRevision({ galeria }: { galeria: BrutoGaleria[] }) {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<EstadoRevision | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [hecho, setHecho] = useState(false);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    setFallo(null);
    // Solo en modo central (GET /api/sesion): en local la ruta da 404 y ensuciaba la consola. Sin cliente, 409: el botón no
    // existe. Otro fallo se dice.
    void (async () => {
      const s = await llamar<{ modo?: unknown }>("/api/sesion");
      if (!vivo || s.error || s.datos.modo !== "central") return;
      const r = await llamar<EstadoRevision>("/api/central/revision");
      if (!vivo) return;
      setEstado(r.error ? null : r.datos);
      setFallo(r.error ? falloAvisable(r.estado) : null);
    })();
    return () => {
      vivo = false;
    };
  }, [vuelta]);
  if (fallo) return <AvisoFallo tipo={fallo} reintentar={() => setVuelta((n) => n + 1)} />;
  if (!estado?.puede_enviar) return null;
  return (
    <>
      <button type="button" className="btn btn-primario btn-peq" onClick={() => { setHecho(false); setAbierto(true); }}><Send className="i14" aria-hidden="true" />{t("v2.f4a.enviar")}</button>
      {hecho && <span role="status" className="chip ok">{t("v2.f4a.enviado")}</span>}
      {abierto && (
        <FormEnvio
          clips={clipsConVersiones(galeria)}
          cuentas={estado.cuentas}
          carpetaDrive={estado.carpeta_drive}
          alCerrar={() => setAbierto(false)}
          alEnviado={() => { setAbierto(false); setHecho(true); }}
        />
      )}
    </>
  );
}
