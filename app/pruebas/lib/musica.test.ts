// Música de la marca (diseño 2026-12-14, parte B): formato por bytes mágicos, nombre visible, duración con ffprobe y
// lectura de las pistas por marca. Los audios de prueba se hacen con ffmpeg (`-f lavfi -i sine`), sin red.
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import {
  formatoAudio,
  nombrePista,
  medirDuracionAudio,
  listarPistas,
  obtenerPista,
  guardarPista,
  borrarPista,
  ritmoDePista,
  medirRitmo,
  listarPistasConBpm,
  MAXIMO_PISTA_BYTES,
} from "@/lib/musica";
import { ACEPTA_MUSICA, duracionPista, MAXIMO_PISTA_MB, pistaRecomendada } from "@/lib/musica-ui";
import { ErrorApiLocal } from "@/lib/api";

let dir: string;
const audio = (nombre: string, args: string[]) => {
  const ruta = path.join(dir, nombre);
  execFileSync("ffmpeg", ["-v", "error", "-y", ...args, ruta]);
  return ruta;
};
let mp3: string, m4a: string, wav: string, mp3SinId3: string, corto: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-musica-"));
  mp3 = audio("pista.mp3", ["-f", "lavfi", "-i", "sine=frequency=440:duration=6"]);
  m4a = audio("pista.m4a", ["-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:a", "aac"]);
  wav = audio("pista.wav", ["-f", "lavfi", "-i", "sine=frequency=440:duration=6"]);
  mp3SinId3 = audio("sin-id3.mp3", ["-f", "lavfi", "-i", "sine=duration=6", "-id3v2_version", "0", "-write_id3v1", "0"]);
  corto = audio("corto.mp3", ["-f", "lavfi", "-i", "sine=duration=2"]);
});

const bytes = (ruta: string) => new Uint8Array(fs.readFileSync(ruta));

describe("formatoAudio (bytes mágicos)", () => {
  it("reconoce MP3 con ID3, MP3 sin ID3 (sincronía de trama), M4A y WAV", () => {
    expect(formatoAudio(bytes(mp3))).toEqual({ ext: "mp3", tipo: "audio/mpeg" });
    expect(formatoAudio(bytes(mp3SinId3))).toEqual({ ext: "mp3", tipo: "audio/mpeg" });
    expect(formatoAudio(bytes(m4a))).toEqual({ ext: "m4a", tipo: "audio/mp4" });
    expect(formatoAudio(bytes(wav))).toEqual({ ext: "wav", tipo: "audio/wav" });
  });
  it("rechaza lo demás: texto, PNG, WebP (RIFF sin WAVE), AAC suelto (ADTS) y vacío", () => {
    expect(formatoAudio(new TextEncoder().encode("hola, esto no es audio"))).toBeNull();
    expect(formatoAudio(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBeNull();
    expect(formatoAudio(new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 ")]))).toBeNull();
    expect(formatoAudio(new Uint8Array([0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0]))).toBeNull();
    expect(formatoAudio(new Uint8Array([]))).toBeNull();
  });
});

describe("nombrePista", () => {
  it("es el nombre del archivo sin extensión ni carpetas, recortado y de 80 como mucho", () => {
    expect(nombrePista("Lo-fi tranquilo.mp3")).toBe("Lo-fi tranquilo");
    expect(nombrePista("C:\\música\\Base.final.wav")).toBe("Base.final");
    expect(nombrePista("  espacios  .m4a")).toBe("espacios");
    expect(nombrePista(`${"a".repeat(120)}.mp3`)).toBe("a".repeat(80));
    expect(nombrePista(".mp3")).toBe("Pista");
    expect(nombrePista("")).toBe("Pista");
  });
});

describe("medirDuracionAudio (ffprobe)", () => {
  it("da la duración de un audio y null si no hay pista de audio o no se lee", async () => {
    expect(await medirDuracionAudio(mp3)).toBeCloseTo(6, 0);
    expect(await medirDuracionAudio(wav)).toBeCloseTo(6, 1);
    const falso = path.join(dir, "falso.mp3");
    fs.writeFileSync(falso, "ID3 pero nada más");
    expect(await medirDuracionAudio(falso)).toBeNull();
  });
});

describe("pistas de la marca", () => {
  it("revisión: si la base no puede guardar la fila, el archivo no se queda en el disco", async () => {
    const { db, datos } = prepararApp();
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    await expect(guardarPista(db, { marca_id: "NO-EXISTE", persona_id: c.persona.id }, { nombre: "Lo-fi.mp3", bytes: bytes(mp3) })).rejects.toThrow();
    const carpeta = path.join(datos, "marca", "musica");
    expect(fs.existsSync(carpeta) ? fs.readdirSync(carpeta) : []).toEqual([]);
  });
  it("guarda, lista (sin ruta), obtiene y borra; otra marca o borrada → null", async () => {
    const { db, datos } = prepararApp();
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const ctx = { marca_id: c.marca.id, persona_id: c.persona.id };
    const p = await guardarPista(db, ctx, { nombre: "Lo-fi.mp3", bytes: bytes(mp3) });
    expect(p).toEqual({ id: expect.stringMatching(/^[0-9A-Z]{26}$/), nombre: "Lo-fi", duracion_s: expect.closeTo(6, 0), creado_en: expect.any(String) });
    const fila = obtenerPista(db, c.marca.id, p.id)!;
    expect(fila.ruta).toBe(`marca/musica/${p.id}.mp3`);
    expect(fs.existsSync(path.join(datos, fila.ruta))).toBe(true);
    expect(listarPistas(db, c.marca.id)).toEqual([p]);
    expect(obtenerPista(db, "OTRA", p.id)).toBeNull();
    expect(borrarPista(db, "OTRA", p.id)).toBe(false);
    expect(borrarPista(db, c.marca.id, p.id)).toBe(true);
    expect(borrarPista(db, c.marca.id, p.id)).toBe(false);
    expect(obtenerPista(db, c.marca.id, p.id)).toBeNull();
    expect(listarPistas(db, c.marca.id)).toEqual([]);
  });

  it("rechaza sin guardar nada: formato, más de 30 MB, menos de 5 s y audio ilegible", async () => {
    const { db, datos } = prepararApp();
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const ctx = { marca_id: c.marca.id, persona_id: c.persona.id };
    const falla = async (nombre: string, b: Uint8Array) => {
      try {
        await guardarPista(db, ctx, { nombre, bytes: b });
      } catch (e) {
        return e as ErrorApiLocal;
      }
      throw new Error("no falló");
    };
    const e1 = await falla("x.mp3", new TextEncoder().encode("no es audio"));
    expect([e1.codigo, e1.estado, e1.campo]).toEqual(["datos_invalidos", 400, "archivo"]);
    expect(e1.mensaje_en).toMatch(/MP3/);
    const grande = new Uint8Array(MAXIMO_PISTA_BYTES + 1);
    grande.set(Buffer.from("ID3"));
    const e2 = await falla("x.mp3", grande);
    expect([e2.codigo, e2.estado]).toEqual(["archivo_demasiado_grande", 413]);
    const e3 = await falla("corto.mp3", bytes(corto));
    expect([e3.codigo, e3.estado]).toEqual(["duracion_invalida", 400]);
    expect(e3.mensaje_en).toBeTruthy();
    const e4 = await falla("roto.mp3", new TextEncoder().encode("ID3 y basura"));
    expect([e4.codigo, e4.estado]).toEqual(["audio_ilegible", 400]);
    expect(db.prepare("SELECT count(*) AS n FROM pista_musica").get()).toEqual({ n: 0 });
    const carpeta = path.join(datos, "marca", "musica");
    expect(fs.existsSync(carpeta) ? fs.readdirSync(carpeta) : []).toEqual([]);
  });
});

describe("musica-ui", () => {
  it("acepta .mp3, .m4a y .wav, 30 MB y duración en m:ss", () => {
    expect(ACEPTA_MUSICA).toBe(".mp3,.m4a,.wav");
    expect(MAXIMO_PISTA_MB).toBe(30);
    expect(duracionPista(6.4)).toBe("0:06");
    expect(duracionPista(125)).toBe("2:05");
    expect(duracionPista(900)).toBe("15:00");
  });
});

describe("bpm de las pistas (Fase 7 · R3)", () => {
  it("se mide una sola vez y se guarda junto a la pista (bpm y energía); si no se pudo medir, se reintenta", async () => {
    const pista = audio("bpm.mp3", ["-f", "lavfi", "-i", "sine=duration=6"]);
    let veces = 0;
    const medir = async () => (veces++, { bpm: 123.5, energia: "alta" as const });
    expect(await ritmoDePista(pista, medir)).toEqual({ bpm: 123.5, energia: "alta" as const });
    expect(await ritmoDePista(pista, medir)).toEqual({ bpm: 123.5, energia: "alta" as const });
    expect(veces).toBe(1);
    expect(JSON.parse(fs.readFileSync(`${pista}.bpm.json`, "utf8"))).toEqual({ bpm: 123.5, energia: "alta" as const });
    const otra = audio("bpm2.mp3", ["-f", "lavfi", "-i", "sine=duration=6"]);
    expect(await ritmoDePista(otra, async () => undefined)).toEqual({ bpm: null, energia: null });
    expect(fs.existsSync(`${otra}.bpm.json`)).toBe(false);
    expect(await ritmoDePista(otra, async () => ({ bpm: null, energia: null }))).toEqual({ bpm: null, energia: null }); // medida sin pulso: se guarda
    expect(JSON.parse(fs.readFileSync(`${otra}.bpm.json`, "utf8"))).toEqual({ bpm: null, energia: null });
  });
  it("una caché vieja (solo bpm) vale tal cual, con energía null; no se vuelve a medir", async () => {
    const vieja = audio("vieja.mp3", ["-f", "lavfi", "-i", "sine=duration=6"]);
    fs.writeFileSync(`${vieja}.bpm.json`, JSON.stringify({ bpm: 98 }));
    expect(await ritmoDePista(vieja, async () => { throw new Error("no debe medir"); })).toEqual({ bpm: 98, energia: null });
  });
  it("ritmo.py de verdad: clics a 120 bpm → 120; un tono sin golpes → null; energía baja/media/alta o null", async () => {
    const clics = audio("clics.wav", ["-f", "lavfi", "-i", "aevalsrc='(random(0)*2-1)*exp(-mod(t-0.25+5\\,0.5)/0.01)*gte(t\\,0.25)':s=44100:d=12"]);
    const r = await medirRitmo(clics);
    expect(r?.bpm).toBeCloseTo(120, 0);
    expect([null, "baja", "media", "alta"]).toContain(r?.energia);
    expect((await medirRitmo(wav))?.bpm).toBeNull();
  }, 60_000);
  it("listarPistasConBpm añade el bpm y la energía a cada pista", async () => {
    const { db } = prepararApp();
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const p = await guardarPista(db, { marca_id: c.marca.id, persona_id: c.persona.id }, { nombre: "Lo-fi.mp3", bytes: bytes(mp3) });
    expect(await listarPistasConBpm(db, c.marca.id, async () => ({ bpm: 98, energia: "baja" as const }))).toEqual([{ ...p, bpm: 98, energia: "baja" }]);
  });
  it("pistaRecomendada: la de ritmo más parecido (doble o mitad cuentan) y null sin datos", () => {
    const pistas = [{ id: "a", bpm: 90 }, { id: "b", bpm: 64 }, { id: "c", bpm: null }, { id: "d" }];
    expect(pistaRecomendada(128, pistas)?.id).toBe("b"); // 64 × 2 = 128
    expect(pistaRecomendada(95, pistas)?.id).toBe("a");
    expect(pistaRecomendada(null, pistas)).toBeNull();
    expect(pistaRecomendada(120, [{ id: "c", bpm: null }])).toBeNull();
  });
  it("pistaRecomendada: entre tempos parecidos, la de la misma energía (o la más cercana: baja < media < alta); sin energía, como antes", () => {
    const pistas = [{ id: "a", bpm: 120, energia: "alta" as const }, { id: "b", bpm: 122, energia: "baja" as const }, { id: "c", bpm: 60, energia: "media" as const }, { id: "d", bpm: 90, energia: "baja" as const }];
    expect(pistaRecomendada(120, pistas)?.id).toBe("a");
    expect(pistaRecomendada(120, pistas, null)?.id).toBe("a");
    expect(pistaRecomendada(120, pistas, "baja")?.id).toBe("b"); // 122 está cerca de 120; 90 no lo está aunque sea baja
    expect(pistaRecomendada(120, pistas, "media")?.id).toBe("c"); // 60 × 2 = 120
    expect(pistaRecomendada(120, [{ id: "a", bpm: 120, energia: "alta" as const }, { id: "b", bpm: 121, energia: "baja" as const }], "media")?.id).toBe("a"); // empate: la de mejor tempo
    expect(pistaRecomendada(120, [{ id: "a", bpm: 120 }, { id: "b", bpm: 121, energia: "baja" as const }], "alta")?.id).toBe("b"); // sin energía, detrás
    expect(pistaRecomendada(120, [{ id: "a", bpm: 120 }, { id: "b", bpm: 121 }], "baja")?.id).toBe("a");
  });
});
