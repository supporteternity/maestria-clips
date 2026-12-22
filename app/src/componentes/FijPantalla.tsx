"use client";
// F8 · Pantalla «Fijados YouTube» (maqueta v2, V.fijados): a la izquierda el frame (foto subida o fotograma de un vídeo
// ya subido), el bloc de hasta 100 frases y el canal; a la derecha las versiones de la última tanda y «Publicar».
// La API es /api/fijados (motor fijado_youtube). Publicar pide confirmación y, al acabar, explica cómo fijarlo a mano.
import { useCallback, useEffect, useRef, useState } from "react";
import { Film, ImageIcon, Sparkles } from "lucide-react";
import { Pantalla } from "./Pantalla";
import { useIdioma } from "./Idioma";
import { FijBloc, lineasDelBloc, problemaDelBloc } from "./FijBloc";
import { FijVersiones, porEnviar } from "./FijVersiones";
import { llamar, type Resultado } from "@/lib/llamar";
import { idiomaGuardado, traducirError } from "@/lib/errores-ui";
import type { FijadoPublico } from "@/app/api/fijados/fijados";

interface CuentaLista {
  id: string;
  usuario: string;
  estado: string;
}
interface BrutoLista {
  id: string;
  nombre: string | null;
  ruta: string | null;
  duracion_s: number | null;
  creado_en?: string;
}

/** La última tanda (las de un mismo trabajo), en orden de frase. */
function ultimaTanda(lista: FijadoPublico[]): FijadoPublico[] {
  if (!lista.length) return [];
  const t = lista[0].trabajo_id;
  return lista.filter((f) => f.trabajo_id === t).sort((a, b) => a.n - b.n);
}

type Llamar = <T>(ruta: string, opciones?: { metodo?: string; cuerpo?: unknown }) => Promise<Resultado<T>>;

/** M4: el sí ya lo dio la persona en el diálogo; el servidor pide además la vista previa y su token de un solo uso. */
export async function publicarConVistaPrevia(llamar: Llamar, ids: string[], cuenta: string): Promise<Resultado<{ fijados: FijadoPublico[] }>> {
  const vista = await llamar<{ token_confirmacion: string }>("/api/fijados/publicar/vista-previa", { metodo: "POST", cuerpo: { ids, cuenta_social_id: cuenta } });
  if (vista.error) return vista;
  return llamar<{ fijados: FijadoPublico[] }>("/api/fijados/publicar", { metodo: "POST", cuerpo: { confirmar: true, token_confirmacion: vista.datos.token_confirmacion } });
}

export function FijPantalla() {
  const { t } = useIdioma();
  const [modo, setModo] = useState<"foto" | "video">("foto");
  const [foto, setFoto] = useState<File | null>(null);
  const [brutos, setBrutos] = useState<BrutoLista[]>([]);
  const [bruto, setBruto] = useState("");
  const [segundo, setSegundo] = useState("0");
  const [texto, setTexto] = useState("");
  const [canal, setCanal] = useState("");
  const [vistas, setVistas] = useState("");
  const [dias, setDias] = useState("");
  const [tanda, setTanda] = useState<FijadoPublico[]>([]);
  const [cuentas, setCuentas] = useState<CuentaLista[]>([]);
  const [cuenta, setCuenta] = useState("");
  const [ocupado, setOcupado] = useState<"generar" | "publicar" | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [aviso, setAviso] = useState<"fijar_a_mano" | null>(null);
  const entradaFoto = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    const [f, c, b] = await Promise.all([
      llamar<{ fijados: FijadoPublico[] }>("/api/fijados"),
      llamar<{ cuentas: CuentaLista[] }>("/api/cuentas"),
      llamar<{ brutos: BrutoLista[] }>("/api/brutos"),
    ]);
    if (f.datos) setTanda(ultimaTanda(f.datos.fijados));
    if (c.datos) {
      const activas = c.datos.cuentas.filter((x) => x.estado === "activa");
      setCuentas(activas);
      setCuenta((actual) => actual || activas[0]?.id || "");
    }
    if (b.datos) setBrutos(b.datos.brutos.filter((x) => x.ruta));
    const primero = f.error ?? c.error ?? b.error;
    if (primero) setFallo(primero.mensaje);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const frases = lineasDelBloc(texto);
  const problema = problemaDelBloc(frases);
  const hayFrame = modo === "foto" ? !!foto : !!bruto;

  async function generar() {
    setFallo(null);
    setHecho(null);
    setAviso(null);
    if (problema) return setFallo(t(problema.clave, problema.valores));
    if (!hayFrame) return setFallo(t("v2.f8.error.sin_frame"));
    const form = new FormData();
    form.append("frases", frases.join("\n"));
    if (canal.trim()) form.append("canal", canal.trim());
    if (vistas.trim()) form.append("visualizaciones", vistas.trim());
    if (dias.trim()) form.append("dias", dias.trim());
    if (modo === "foto" && foto) form.append("archivo", foto);
    else {
      form.append("bruto_id", bruto);
      form.append("segundo", segundo || "0");
    }
    setOcupado("generar");
    try {
      const r = await fetch("/api/fijados", { method: "POST", body: form, credentials: "same-origin", cache: "no-store" });
      const json = await r.json().catch(() => null);
      if (!r.ok) {
        setFallo(traducirError(json?.error ?? { codigo: "error_red", mensaje: `HTTP ${r.status}` }, idiomaGuardado(), "/api/fijados").mensaje);
        return;
      }
      const nuevos = (json as { tanda: { fijados: FijadoPublico[] } }).tanda.fijados;
      setTanda(nuevos);
      setHecho(t("v2.f8.generados", { n: nuevos.length }));
    } catch {
      setFallo(traducirError({ codigo: "error_red", mensaje: "" }, idiomaGuardado()).mensaje);
    } finally {
      setOcupado(null);
    }
  }

  async function publicar() {
    setConfirmando(false);
    setFallo(null);
    setHecho(null);
    const ids = tanda.filter(porEnviar).map((f) => f.id);
    if (!ids.length) return;
    setOcupado("publicar");
    const r = await publicarConVistaPrevia(llamar, ids, cuenta);
    setOcupado(null);
    if (r.error) return setFallo(r.error.mensaje);
    const porId = new Map(r.datos.fijados.map((f) => [f.id, f]));
    setTanda((actual) => actual.map((f) => porId.get(f.id) ?? f));
    if (r.datos.fijados.some((f) => f.estado === "publicada")) setAviso("fijar_a_mano");
    const malos = r.datos.fijados.filter((f) => f.estado === "fallida" || f.estado === "dudoso");
    if (malos.length) setFallo(malos.map((f) => `${f.n}. ${f.error ?? ""}`).join(" · "));
  }

  const usuario = cuentas.find((c) => c.id === cuenta)?.usuario ?? "";
  const porPublicar = tanda.filter(porEnviar).length;

  return (
    <Pantalla titulo="v2.nav.fijados">
      <div className="rejilla lg:[grid-template-columns:minmax(300px,380px)_minmax(0,1fr)]">
        <div className="tarjeta vidrio">
          <h2 className="titulo-seccion">{t("v2.f8.titulo")}</h2>
          <p className="sub" style={{ marginTop: 6 }}>
            {t("v2.f8.sub")}
          </p>
          <span className="et" style={{ display: "block", fontSize: 12, fontWeight: 600, margin: "12px 0 6px" }}>
            {t("v2.f8.frame")}
          </span>
          <div className="fila" role="group" aria-label={t("v2.f8.frame")}>
            <button
              type="button"
              className={`btn btn-peq ${modo === "foto" ? "btn-primario" : "btn-borde"}`}
              aria-pressed={modo === "foto"}
              onClick={() => {
                setModo("foto");
                entradaFoto.current?.click();
              }}
            >
              <ImageIcon size={14} aria-hidden="true" />
              {t("v2.f8.subir_foto")}
            </button>
            <button type="button" className={`btn btn-peq ${modo === "video" ? "btn-primario" : "btn-borde"}`} aria-pressed={modo === "video"} onClick={() => setModo("video")}>
              <Film size={14} aria-hidden="true" />
              {t("v2.f8.elegir_video")}
            </button>
          </div>
          <input
            ref={entradaFoto}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label={t("v2.f8.subir_foto")}
            onChange={(e) => {
              setFoto(e.target.files?.[0] ?? null);
              setModo("foto");
            }}
          />
          {modo === "foto" && foto && (
            <p className="sub" style={{ marginTop: 6 }}>
              {t("v2.f8.foto_elegida", { nombre: foto.name })}
            </p>
          )}
          {modo === "video" &&
            (brutos.length ? (
              <div className="flex flex-col gap-2" style={{ marginTop: 8 }}>
                <label className="et" htmlFor="fij-bruto">
                  {t("v2.f8.video")}
                </label>
                <select id="fij-bruto" value={bruto} onChange={(e) => setBruto(e.target.value)}>
                  <option value="">{t("v2.f8.video_ninguno")}</option>
                  {brutos.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nombre ?? b.id}
                      {b.duracion_s ? ` · ${Math.round(b.duracion_s)} s` : ""}
                    </option>
                  ))}
                </select>
                <label className="et" htmlFor="fij-segundo">
                  {t("v2.f8.segundo")}
                </label>
                <input id="fij-segundo" type="number" min={0} step={0.1} inputMode="decimal" value={segundo} onChange={(e) => setSegundo(e.target.value)} />
              </div>
            ) : (
              <p className="sub" style={{ marginTop: 6 }}>
                {t("v2.f8.sin_videos")}
              </p>
            ))}
          <FijBloc texto={texto} cambiar={setTexto} t={t} />
          <label className="et" htmlFor="fij-canal">
            {t("v2.f8.canal")}
          </label>
          <input id="fij-canal" value={canal} maxLength={60} onChange={(e) => setCanal(e.target.value)} aria-describedby="fij-canal-ayuda" />
          <p id="fij-canal-ayuda" className="sub" style={{ marginTop: 4 }}>
            {t("v2.f8.canal_ayuda")}
          </p>
          <label className="et" htmlFor="fij-visualizaciones">
            {t("v2.f8.visualizaciones")}
          </label>
          <input id="fij-visualizaciones" value={vistas} maxLength={20} onChange={(e) => setVistas(e.target.value)} aria-describedby="fij-cifra-ayuda" />
          <label className="et" htmlFor="fij-dias">
            {t("v2.f8.dias")}
          </label>
          <input id="fij-dias" type="number" min={1} max={365} step={1} inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value)} aria-describedby="fij-cifra-ayuda" />
          <p id="fij-cifra-ayuda" className="sub" style={{ marginTop: 4 }}>
            {t("v2.f8.cifra_ayuda")}
          </p>
          <button
            type="button"
            className="btn btn-primario"
            style={{ width: "100%", marginTop: 14, minHeight: 46 }}
            disabled={ocupado !== null || !!problema || !hayFrame}
            onClick={() => void generar()}
          >
            <Sparkles size={16} aria-hidden="true" />
            {ocupado === "generar" ? t("v2.f8.generando") : t("v2.f8.generar")}
          </button>
        </div>
        <div className="flex flex-col gap-3">
          <FijVersiones
            fijados={tanda}
            cuentas={cuentas}
            cuenta={cuenta}
            elegirCuenta={setCuenta}
            alPublicar={() => setConfirmando(true)}
            ocupado={ocupado === "publicar"}
            aviso={aviso}
            t={t}
          />
          {confirmando && (
            <div role="alertdialog" aria-labelledby="fij-confirmar" className="tarjeta vidrio">
              <p id="fij-confirmar">{t("v2.f8.confirmar", { n: porPublicar, usuario })}</p>
              <div className="fila" style={{ marginTop: 12 }}>
                <span className="flex-1" />
                <button type="button" className="btn btn-borde" onClick={() => setConfirmando(false)}>
                  {t("v2.f8.cancelar")}
                </button>
                <button type="button" className="btn btn-primario" onClick={() => void publicar()}>
                  {t("v2.f8.publicar")}
                </button>
              </div>
            </div>
          )}
          {fallo && (
            <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">
              {fallo}
            </p>
          )}
          {hecho && (
            <p role="status" className="aviso-caja info">
              {hecho}
            </p>
          )}
        </div>
      </div>
    </Pantalla>
  );
}
