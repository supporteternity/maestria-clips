"use client";
// «Sacar todo el jugo» (tanda 3 §16; diseño 2026-12-16 §5): el botón del clip con su confirmación (casillas y gasto), la
// lista «Jugo» y la ficha de un paquete (textos por red, 3 guiones y el carrusel), que se refresca mientras se prepara.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Citrus } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { useIdioma } from "./Idioma";
import { AvisoFallo } from "./Estados";
import { Pantalla } from "./Pantalla";

type Parte = "textos" | "guiones" | "carrusel";
const PARTES: Parte[] = ["textos", "guiones", "carrusel"];
const LIMITE: Record<string, number> = { instagram: 2200, tiktok: 2200, youtube: 5000, facebook: 63206 };

interface Jugo {
  id: string;
  clip_id: string | null;
  estado: "pendiente" | "en_curso" | "hecho" | "con_fallos";
  partes: Record<Parte, { estado: "pendiente" | "hecha" | "fallida" | "no_pedida"; motivo: string | null }>;
  carrusel_id: string | null;
  llamadas: number;
  aviso: string | null;
  creado_en: string;
  textos?: { red: string; titulo: string | null; texto: string }[];
  guiones?: { n: number; angulo: string; texto: string; guion_id: string | null }[];
}

/** Botón del clip: pide la vista previa (0 llamadas), enseña el gasto con casillas y, al confirmar, va al paquete. */
export function BotonJugo({ clipId }: { clipId: string }) {
  const { t } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  const [partes, setPartes] = useState<Parte[]>(PARTES);
  const [previa, setPrevia] = useState<{ gasto: { llamadas_claude: number }; aviso: string | null; token_confirmacion: string } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    // La vista previa de otras casillas no vale: fuera hasta que llegue la nueva (su token es de otro pedido).
    setPrevia(null);
    if (!abierto || partes.length === 0) return;
    let vivo = true;
    void llamar<NonNullable<typeof previa>>("/api/jugo", { metodo: "POST", cuerpo: { clip_id: clipId, partes } }).then((r) => {
      if (!vivo) return;
      if (r.error) return setFallo(r.error.mensaje);
      setFallo(null);
      setPrevia(r.datos);
    });
    return () => {
      vivo = false;
    };
  }, [abierto, partes, clipId]);

  async function confirmar() {
    if (!previa) return;
    setEnviando(true);
    const r = await llamar<{ jugo_id: string }>("/api/jugo", { metodo: "POST", cuerpo: { clip_id: clipId, partes, confirmar: true, token_confirmacion: previa.token_confirmacion } });
    setEnviando(false);
    if (r.error) return setFallo(r.error.mensaje);
    window.location.assign(`/jugo/${r.datos.jugo_id}`);
  }

  if (!abierto) {
    return (
      <button type="button" className="boton secundario" onClick={() => setAbierto(true)}>
        <Citrus aria-hidden="true" /> {t("jugo.boton")}
      </button>
    );
  }
  return (
    <div className="vidrio tarjeta flex flex-col gap-2" role="group" aria-label={t("jugo.boton")}>
      <p className="sub">{t("jugo.explica")}</p>
      {PARTES.map((p) => (
        <label key={p} className="flex items-center gap-2">
          <input type="checkbox" checked={partes.includes(p)} onChange={(e) => setPartes((xs) => (e.target.checked ? PARTES.filter((x) => xs.includes(x) || x === p) : xs.filter((x) => x !== p)))} />
          {t(`jugo.partes.${p}`)}
        </label>
      ))}
      {previa && <p>{t("jugo.gasto", { n: String(previa.gasto.llamadas_claude) })}</p>}
      {partes.includes("carrusel") && <p className="sub">{t("jugo.codex")}</p>}
      {previa?.aviso && <p className="aviso-caja info" role="note">{previa.aviso}</p>}
      {fallo && <p className="aviso-caja error" role="alert">{fallo}</p>}
      <div className="flex gap-2">
        <button type="button" className="boton" disabled={!previa || enviando || partes.length === 0} onClick={() => void confirmar()}>
          {t("jugo.confirmar")}
        </button>
        <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>
          {t("jugo.cancelar")}
        </button>
      </div>
    </div>
  );
}

/** Lista «Jugo»: los paquetes hechos, con su estado y sus partes. */
export function ListaJugos() {
  const { t } = useIdioma();
  const [jugos, setJugos] = useState<Jugo[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    void llamar<{ jugos: Jugo[] }>("/api/jugo").then((r) => (r.error ? setFallo(true) : setJugos(r.datos.jugos)));
  }, [vuelta]);
  return (
    <Pantalla titulo="nav.jugo">
      {fallo ? (
        <AvisoFallo tipo="red" reintentar={() => (setFallo(false), setVuelta((n) => n + 1))} />
      ) : jugos?.length === 0 ? (
        <p className="vidrio tarjeta vacio">{t("jugo.vacio")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {(jugos ?? []).map((j) => (
            <li key={j.id} className="vidrio tarjeta">
              <Link href={`/jugo/${j.id}`} className="font-bold">
                {new Date(j.creado_en).toLocaleString()} · {t(`jugo.estado.${j.estado}`)}
              </Link>
              <p className="sub">{PARTES.map((p) => `${t(`jugo.partes.${p}`)}: ${t(`jugo.parte.${j.partes[p].estado}`)}`).join(" · ")}</p>
            </li>
          ))}
        </ul>
      )}
    </Pantalla>
  );
}

/** Ficha de un paquete: se vuelve a leer cada 2 s mientras se prepara. */
export function FichaJugo({ id }: { id: string }) {
  const { t } = useIdioma();
  const [jugo, setJugo] = useState<Jugo | null>(null);
  const [fallo, setFallo] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  const [copiado, setCopiado] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void llamar<{ jugo: Jugo }>(`/api/jugo/${encodeURIComponent(id)}`).then((r) => {
      if (!vivo) return;
      if (r.error) return setFallo(true);
      setJugo(r.datos.jugo);
      if (r.datos.jugo.estado === "pendiente" || r.datos.jugo.estado === "en_curso") setTimeout(() => vivo && setVuelta((n) => n + 1), 2000);
    });
    return () => {
      vivo = false;
    };
  }, [id, vuelta]);

  async function reintentar(parte: Parte) {
    const r = await llamar(`/api/jugo/${encodeURIComponent(id)}/reintentar`, { metodo: "POST", cuerpo: { parte } });
    if (!r.error) setVuelta((n) => n + 1);
  }
  async function guardar(n: number) {
    const r = await llamar(`/api/jugo/${encodeURIComponent(id)}/guiones/${n}/guardar`, { metodo: "POST" });
    if (!r.error) setVuelta((x) => x + 1);
  }
  async function copiar(clave: string, texto: string) {
    await navigator.clipboard?.writeText(texto);
    setCopiado(clave);
  }

  if (fallo) return <AvisoFallo tipo="red" reintentar={() => (setFallo(false), setVuelta((n) => n + 1))} />;
  if (!jugo) return null;
  return (
    <Pantalla titulo="nav.jugo">
      <p className="sub" aria-live="polite">
        {t(`jugo.estado.${jugo.estado}`)} · {t("jugo.llamadas", { n: String(jugo.llamadas) })}
      </p>
      {jugo.aviso && <p className="aviso-caja info" role="note">{jugo.aviso}</p>}
      {PARTES.filter((p) => jugo.partes[p].estado === "fallida" && jugo.estado !== "pendiente" && jugo.estado !== "en_curso").map((p) => (
        <p key={p} className="aviso-caja error" role="alert">
          {t(`jugo.partes.${p}`)}: {jugo.partes[p].motivo}{" "}
          <button type="button" className="boton secundario" onClick={() => void reintentar(p)}>{t("jugo.reintentar")}</button>
        </p>
      ))}
      {(jugo.textos ?? []).length > 0 && (
        <section className="vidrio tarjeta flex flex-col gap-3" aria-label={t("jugo.partes.textos")}>
          <h2 className="font-bold">{t("jugo.partes.textos")}</h2>
          {jugo.textos!.map((x) => (
            <article key={x.red} className="flex flex-col gap-1">
              <h3 className="font-bold capitalize">{x.red}</h3>
              {x.titulo && <p className="font-bold">{x.titulo}</p>}
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{x.texto}</p>
              <p className="sub">{t("jugo.caracteres", { n: String(x.texto.length), max: String(LIMITE[x.red]) })}</p>
              <button type="button" className="boton secundario self-start" onClick={() => void copiar(x.red, x.titulo ? `${x.titulo}\n\n${x.texto}` : x.texto)}>
                {copiado === x.red ? t("jugo.copiado") : t("jugo.copiar")}
              </button>
            </article>
          ))}
        </section>
      )}
      {(jugo.guiones ?? []).length > 0 && (
        <section className="rejilla g3" aria-label={t("jugo.partes.guiones")}>
          {jugo.guiones!.map((g) => (
            <article key={g.n} className="vidrio tarjeta flex flex-col gap-2">
              <h3 className="font-bold">{g.angulo}</h3>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{g.texto}</p>
              {g.guion_id ? (
                <span className="chip ok self-start">{t("jugo.guion_guardado")}</span>
              ) : (
                <button type="button" className="boton secundario self-start" onClick={() => void guardar(g.n)}>{t("jugo.guardar_guion")}</button>
              )}
            </article>
          ))}
        </section>
      )}
      {jugo.carrusel_id && (
        <Link href={`/carruseles/${jugo.carrusel_id}`} className="boton self-start">
          {t("jugo.abrir_carrusel")}
        </Link>
      )}
    </Pantalla>
  );
}
