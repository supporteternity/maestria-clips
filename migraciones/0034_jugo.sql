-- Migración 0034 · «Sacar todo el jugo» (docs/superpowers/specs/2026-12-16-sacar-todo-el-jugo-design.md §6; el diseño
-- la llamaba 0033, que ya es fijado_estados). Un paquete por contenido: textos por red, 3 guiones y un carrusel (ficha).
-- Vive en el equipo de quien lo hace, como guiones y carruseles: el central no cambia.
-- partes_json: {"textos": {"pedida", "estado", "motivo"}, "guiones": {…}, "carrusel": {…}}; estado de cada parte:
-- pendiente | hecha | fallida | no_pedida.
-- Para deshacerla (primero la columna de guion, que apunta a jugo): ALTER TABLE guion DROP COLUMN jugo_id; DROP TABLE jugo_guion;
-- DROP TABLE jugo_texto; DROP TABLE jugo.

CREATE TABLE jugo (
  id TEXT PRIMARY KEY,
  marca_id TEXT NOT NULL REFERENCES marca(id),
  persona_id TEXT NOT NULL REFERENCES persona(id),
  clip_id TEXT REFERENCES clip(id),
  bruto_id TEXT NOT NULL REFERENCES bruto(id),
  partes_json TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_curso','hecho','con_fallos')),
  trabajo_id TEXT,
  carrusel_id TEXT REFERENCES carrusel(id),
  llamadas INTEGER NOT NULL DEFAULT 0,
  aviso TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  eliminado_en TEXT
);
CREATE INDEX jugo_marca ON jugo (marca_id, creado_en);

CREATE TABLE jugo_texto (
  id TEXT PRIMARY KEY,
  marca_id TEXT NOT NULL REFERENCES marca(id),
  persona_id TEXT NOT NULL REFERENCES persona(id),
  jugo_id TEXT NOT NULL REFERENCES jugo(id),
  red TEXT NOT NULL CHECK (red IN ('instagram','tiktok','youtube','facebook')),
  titulo TEXT,
  texto TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  eliminado_en TEXT
);
CREATE UNIQUE INDEX jugo_texto_red ON jugo_texto (jugo_id, red) WHERE eliminado_en IS NULL;

CREATE TABLE jugo_guion (
  id TEXT PRIMARY KEY,
  marca_id TEXT NOT NULL REFERENCES marca(id),
  persona_id TEXT NOT NULL REFERENCES persona(id),
  jugo_id TEXT NOT NULL REFERENCES jugo(id),
  n INTEGER NOT NULL CHECK (n BETWEEN 1 AND 3),
  angulo TEXT NOT NULL,
  texto TEXT NOT NULL,
  guion_id TEXT REFERENCES guion(id),
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  eliminado_en TEXT
);
CREATE UNIQUE INDEX jugo_guion_n ON jugo_guion (jugo_id, n) WHERE eliminado_en IS NULL;

ALTER TABLE guion ADD COLUMN jugo_id TEXT REFERENCES jugo(id);
