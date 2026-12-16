"use client";
// E4 · «Mi perfil» de Ajustes (V.ajustes de la maqueta-v2): nombre, email (solo lectura), «Mi carpeta de Drive (revisiones)» y
// «Cambiar contraseña». Solo en modo central y a los roles SIN Ajustes globales (a esos les sale «Ajustes globales» en su
// lugar). Al guardar, avisa a la cabecera (EVENTO_SESION) para que el saludo coja el nombre nuevo.
import { useEffect, useState } from "react";
import { KeyRound, Save, UserRound } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { puede } from "@/lib/permisos";
import { ROLES, type Rol } from "@/lib/central/tipos";
import { avisarSesion } from "./Cabecera";
import { useIdioma } from "./Idioma";

/** Etiqueta de campo como `label.et` de la maqueta. */
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

interface Perfil {
  nombre: string;
  email: string;
  carpeta_drive: string | null;
}

type Campo = "nombre" | "carpeta_drive";

export function AjPerfilVista({ perfil }: { perfil: Perfil }) {
  const { t } = useIdioma();
  const [nombre, setNombre] = useState(perfil.nombre);
  const [carpeta, setCarpeta] = useState(perfil.carpeta_drive ?? "");
  const [guardando, setGuardando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string; campo?: Campo } | null>(null);

  const textoError = (e: { codigo: string; mensaje: string }) => (e.codigo === "error_red" ? t("app.error_red") : e.mensaje);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    const limpio = nombre.trim();
    if (!limpio || limpio.length > 80) return setAviso({ ok: false, texto: t("v2.e4.nombre_mal"), campo: "nombre" });
    setGuardando(true);
    const r = await llamar<Perfil>("/api/central/perfil", { metodo: "PATCH", cuerpo: { nombre: limpio, carpeta_drive: carpeta.trim() } });
    setGuardando(false);
    if (r.error) {
      const campo = r.error.campo === "nombre" || r.error.campo === "carpeta_drive" ? r.error.campo : undefined;
      return setAviso({ ok: false, texto: textoError(r.error), campo });
    }
    setNombre(r.datos.nombre);
    setCarpeta(r.datos.carpeta_drive ?? "");
    setAviso({ ok: true, texto: t("v2.e4.guardado") });
    avisarSesion();
  }

  async function cambiarContrasena() {
    setAviso(null);
    setEnviando(true);
    const r = await llamar<{ enviado: boolean }>("/api/central/perfil/contrasena", { metodo: "POST" });
    setEnviando(false);
    setAviso(r.error ? { ok: false, texto: textoError(r.error) } : { ok: true, texto: t("v2.e4.contrasena_enviada") });
  }

  const mal = (c: Campo) => (aviso && !aviso.ok && aviso.campo === c ? true : undefined);

  return (
    <div id="mi-perfil" className="vidrio tarjeta" data-mi-perfil>
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold"><UserRound />{t("v2.e4.titulo")}</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => void guardar(e)} noValidate>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.e4.nombre")}</span>
          <input name="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} autoComplete="name" aria-invalid={mal("nombre")} aria-describedby={mal("nombre") ? "perfil-aviso" : undefined} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.e4.email")}</span>
          <input name="email" type="email" value={perfil.email} readOnly aria-describedby="perfil-email-ayuda" className="opacity-80" />
          <span id="perfil-email-ayuda" className="sub">{t("v2.e4.email_ayuda")}</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.e4.carpeta")}</span>
          <input
            name="carpeta_drive"
            type="url"
            inputMode="url"
            value={carpeta}
            onChange={(e) => setCarpeta(e.target.value)}
            maxLength={500}
            autoComplete="off"
            placeholder="https://drive.google.com/drive/folders/…"
            aria-invalid={mal("carpeta_drive")}
            aria-describedby={mal("carpeta_drive") ? "perfil-aviso perfil-carpeta-ayuda" : "perfil-carpeta-ayuda"}
          />
          <span id="perfil-carpeta-ayuda" className="sub [overflow-wrap:anywhere]">{t("v2.e4.carpeta_ayuda")}</span>
        </label>
        <div className="fila mt-1 flex-wrap gap-2">
          <button type="button" className="btn btn-borde" onClick={() => void cambiarContrasena()} disabled={enviando}>
            <KeyRound />{enviando ? t("v2.e4.contrasena_enviando") : t("v2.e4.contrasena")}
          </button>
          <span className="sp" />
          <button type="submit" className="btn btn-primario" disabled={guardando}><Save />{guardando ? t("v2.e4.guardando") : t("v2.e4.guardar")}</button>
        </div>
        {aviso && (
          <p id="perfil-aviso" role={aviso.ok ? "status" : "alert"} className={`aviso-caja ${aviso.ok ? "info" : ""} [overflow-wrap:anywhere]`}>
            {aviso.texto}
          </p>
        )}
      </form>
    </div>
  );
}

/** Sección de GAjustes: en modo central y sin Ajustes globales, lee el perfil; si no (modo local, superadmin, sin red), nada. */
export function AjPerfil() {
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const s = await llamar<{ modo?: string; rol?: string | null }>("/api/sesion");
      if (!vivo || s.error || s.datos.modo !== "central") return;
      const rol = ROLES.includes(s.datos.rol as Rol) ? (s.datos.rol as Rol) : null;
      if (puede(rol, "ajustes_globales")) return;
      const r = await llamar<Perfil>("/api/central/perfil");
      if (vivo && !r.error) setPerfil(r.datos);
    })();
    return () => {
      vivo = false;
    };
  }, []);
  return perfil ? <AjPerfilVista perfil={perfil} /> : null;
}
