// T5 (diseño 2026-12-18 §6): la foto del gancho al final de la búsqueda. Una sola llamada al motor «descargar» en modo
// `fotogramas`; cada JPG de su salida/ pasa a datos/posteres/competencia-<id>.jpg y se anota fotograma_origen. Un fallo
// del motor no tumba la búsqueda. Motor y fetch falsos.
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import { buscarReels, crearCompetencia, leerCompetencia } from "@/lib/competencia";
import { guardarClave } from "@/lib/conexiones";
import { rutaPoster } from "@/lib/posteres";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";

const motor = vi.hoisted(() => ({
  llamadas: [] as { motor: string; opciones: Record<string, unknown> }[],
  respuesta: (_code: string): "video" | "imagen" | null => "video",
  falla: false,
}));
vi.mock("@/lib/motores", async (original) => {
  const m = await original<typeof import("@/lib/motores")>();
  return {
    ...m,
    ejecutarMotor: async (p: { motor: string; trabajo_id: string; subcarpeta?: string; opciones: Record<string, unknown> }) => {
      motor.llamadas.push({ motor: p.motor, opciones: p.opciones });
      if (motor.falla) throw new m.ErrorMotorApp("entrada_invalida", "motor roto");
      const carpeta = path.join(process.env.MCLIPS_DATOS!, "trabajos", p.trabajo_id, p.subcarpeta ?? "");
      fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
      const fotogramas: Record<string, string | null> = {};
      for (const it of p.opciones.items as { id: string; video_url: string | null }[]) {
        const code = /\/(\w+)\.mp4$/.exec(it.video_url ?? "")?.[1] ?? "";
        const o = motor.respuesta(code);
        fotogramas[it.id] = o;
        if (o) fs.writeFileSync(path.join(carpeta, "salida", `competencia-${it.id}.jpg`), `jpg ${code}`);
      }
      return { estado: "ok", archivos: [], datos: { fotogramas }, avisos: [], tiempos_s: {}, carpeta };
    },
  };
});

let db: Database.Database;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

beforeEach(() => {
  ({ db } = prepararApp());
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
  cuenta = crearCompetencia(db, ids, { red: "instagram", usuario: "rival" }).id;
  guardarClave(db, ids, "scrapecreators", "sc_clave_fotogramas_1234");
  motor.llamadas = [];
  motor.respuesta = () => "video";
  motor.falla = false;
});

const reel = (code: string, vistas: number) => ({
  media: { code, play_count: vistas, video_versions: [{ url: `https://scontent.cdninstagram.com/v/${code}.mp4` }], image_versions2: { candidates: [{ url: `https://scontent.cdninstagram.com/i/${code}.jpg` }] } },
});
const buscarCon = (codes: string[]) => {
  const f = fetchFalso(() => ({ _origen: "prueba", status: 200, cuerpo: { items: codes.map((c, i) => reel(c, (i + 1) * 100)) } }));
  return buscarReels(db, ids, leerCompetencia(db, ids.marca_id, cuenta)!, { fetch: f.fetch, simular: false });
};
const fila = (code: string) => db.prepare("SELECT id, fotograma_origen FROM video_competencia WHERE id_externo = ?").get(code) as { id: string; fotograma_origen: string | null };

describe("fotogramas de la búsqueda", () => {
  it("una sola llamada al modo fotogramas; video/imagen/null se anotan, el JPG acaba en datos/posteres/ y portadas cuenta bien", async () => {
    motor.respuesta = (c) => ({ V: "video", I: "imagen", N: null } as const)[c as "V" | "I" | "N"];
    const r = await buscarCon(["V", "I", "N"]);
    expect(motor.llamadas).toHaveLength(1);
    expect(motor.llamadas[0]).toMatchObject({ motor: "descargar", opciones: { modo: "fotogramas" } });
    expect((motor.llamadas[0].opciones.items as unknown[]).length).toBe(3);
    expect(fila("V").fotograma_origen).toBe("video");
    expect(fila("I").fotograma_origen).toBe("imagen");
    expect(fila("N").fotograma_origen).toBeNull();
    expect(fs.readFileSync(rutaPoster("competencia", fila("V").id)!, "utf8")).toBe("jpg V");
    expect(fs.existsSync(rutaPoster("competencia", fila("N").id)!)).toBe(false);
    expect(r).toMatchObject({ portadas: 1, fotogramas: 2 });
  });

  it("los que ya tienen fotograma real no se vuelven a pedir; una portada sí se reintenta", async () => {
    motor.respuesta = (c) => (c === "I" ? "imagen" : "video");
    await buscarCon(["V", "I"]);
    motor.respuesta = () => "video";
    await buscarCon(["V", "I"]);
    const segunda = motor.llamadas[1].opciones.items as { id: string }[];
    expect(segunda.map((x) => x.id)).toEqual([fila("I").id]);
    expect(fila("I").fotograma_origen).toBe("video");
  });

  it("un fallo del motor no tumba la búsqueda: los reels quedan guardados sin foto", async () => {
    motor.falla = true;
    const r = await buscarCon(["V"]);
    expect(r).toMatchObject({ nuevos: 1, fotogramas: 0, portadas: 0 });
    expect(fila("V").fotograma_origen).toBeNull();
  });

  it("nada que pedir: no se llama al motor", async () => {
    motor.respuesta = () => "video";
    await buscarCon(["V"]);
    await buscarCon(["V"]);
    expect(motor.llamadas).toHaveLength(1);
  });
});
