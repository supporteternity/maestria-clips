// H38: para nombrar el trabajo y saber si un fallido se repitió y salió bien, la lista de trabajos da `dominio`:
// solo los ids del objeto (nunca rutas ni opciones de la entrada).
import { describe, expect, it } from "vitest";
import { prepararApp, peticion } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import { listarTrabajos, leerTrabajo } from "@/lib/trabajos";

describe("lista de trabajos · dominio (H38)", () => {
  it("da los ids del dominio y, en páginas, el clip; nunca las rutas de la entrada", async () => {
    const { db } = prepararApp();
    await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
    const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
    const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    const insertar = (id: string, tipo: string, entrada: unknown) =>
      db
        .prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 'fallido', ?, '2026-12-10T12:00:00Z', '2026-12-10T12:00:00Z')")
        .run(id, marca, persona, tipo, JSON.stringify(entrada));
    insertar("T1", "reelkit", { entradas: { video: "/secreto/muestra.mp4" }, opciones: {}, dominio: { validar_estilo_id: "S1" } });
    insertar("T2", "paginas", { clip_id: "C9" });
    insertar("T3", "huella", { entradas: { video: "/x.mp4" } });

    const l = listarTrabajos(db, marca);
    const por = Object.fromEntries(l.map((t) => [t.id, t]));
    expect(por.T1.dominio).toEqual({ validar_estilo_id: "S1" });
    expect(por.T2.dominio).toEqual({ clip_id: "C9" });
    expect(por.T3.dominio).toBeNull();
    expect(JSON.stringify(l)).not.toContain("/secreto/");
    expect(leerTrabajo(db, marca, "T1")?.dominio).toEqual({ validar_estilo_id: "S1" });
  });

  it("M12 del 13-dic: el resultado no lleva rutas absolutas del disco (solo la ruta dentro del trabajo)", async () => {
    const { db } = prepararApp();
    await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
    const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
    const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    const resultado = { datos: { clip_id: "C1" }, archivos: [{ ruta: "salida.mp4", ruta_absoluta: "/Users/x/datos/trabajos/T1/salida.mp4", tipo: "video", bytes: 9 }] };
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES ('T1', ?, ?, 'reelkit', 1, 'hecho', '{}', ?, '2026-12-10T12:00:00Z', '2026-12-10T12:00:00Z')")
      .run(marca, persona, JSON.stringify(resultado));
    const t = leerTrabajo(db, marca, "T1");
    expect(t?.resultado).toEqual({ datos: { clip_id: "C1" }, archivos: [{ ruta: "salida.mp4", tipo: "video", bytes: 9 }] });
    expect(JSON.stringify(listarTrabajos(db, marca))).not.toContain("/Users/x/");
  });
});
