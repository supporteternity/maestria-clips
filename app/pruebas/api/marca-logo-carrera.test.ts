// Carrera en la limpieza perezosa del logo (logo-subida-1): si la ruta cambia mientras se limpia (DELETE, POST u otro proceso
// con la misma base), la limpieza no la pisa y borra el PNG que acababa de guardar.
import { it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as logo from "@/app/api/marca/logo/route";
import { fijarLogo, leerMarca } from "@/lib/marca";
import { marcaActual } from "@/lib/api";
import type Database from "better-sqlite3";

const gancho = vi.hoisted(() => ({ durante: null as null | (() => void) }));
vi.mock("@/lib/logo-limpio", async (original) => {
  const real = await original<typeof import("@/lib/logo-limpio")>();
  return { limpiarLogo: (b: Uint8Array) => (gancho.durante?.(), real.limpiarLogo(b)) };
});

let datos: string;
let db: Database.Database;
let id: string;
beforeEach(() => {
  ({ db, datos } = prepararApp());
  gancho.durante = null;
});

async function conLogoViejo() {
  const cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  const viejo = path.join(datos, "marca", "logo-viejo.jpg");
  fs.mkdirSync(path.dirname(viejo), { recursive: true });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=0x1A3C8F:t=fill", "-frames:v", "1", viejo]);
  id = marcaActual(db)!;
  fijarLogo(db, id, "marca/logo-viejo.jpg");
  return cookie;
}

it("GET que limpia un logo viejo y DELETE a la vez: el logo quitado no vuelve", async () => {
  const cookie = await conLogoViejo();
  const get = logo.GET(peticion("GET", "/api/marca/logo"));
  const del = await logo.DELETE(new Request("http://127.0.0.1:3000/api/marca/logo", { method: "DELETE", headers: { cookie } }));
  expect(del.status).toBe(200);
  await get;
  expect(leerMarca(db, id).logo_ruta).toBeNull();
});

it("si la ruta cambia mientras se limpia (otro proceso), no se pisa y no queda un PNG huérfano", async () => {
  await conLogoViejo();
  gancho.durante = () => fijarLogo(db, id, null);
  await logo.GET(peticion("GET", "/api/marca/logo"));
  expect(leerMarca(db, id).logo_ruta).toBeNull();
  expect(fs.readdirSync(path.join(datos, "marca"))).toEqual(["logo-viejo.jpg"]);
});
