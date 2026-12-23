# spec.json reference

All times are seconds on the ORIGINAL recording (as printed by `reelkit words`). The engine maps them
to the tightened footage. A full working example: `$REELKIT/examples/apinex/spec.json`.

## Top level
| Key | Meaning |
|---|---|
| `brand` | `accent` (blue boxes, frames), `good` (green), `bad` (red), `ink` (text) |
| `footage`, `segments`, `transcript` | written by `prep`; leave as is |
| `captions` | see below |
| `teaser` | `{ "html": "Comenta <b>API</b> ↓", "from": t }` — pill on the presenter box until the CTA |
| `presenter` | `face` = [x,y] of the face in the 1080×1920 footage (default [540,560]); optional `cuts` = [[t, zoom]...]; omit for automatic punch-ins |
| `scenes` | ordered list; each `{ "id", "start", "end", "layers": [...] }`, scenes must not overlap |
| `cta` | `{ t, keyword, label, box_at, type_at, punch_at, dm_at, dm_text }` |
| `audio` | `{ "sfx_gain": 0.7, "extra": [[t, "file.mp3", vol]] }` |
| `music` | `{ src, media_start, intro, bed, voice_start, fade_out, dip_before_reveal }` |
| `loop` | bool, default true: in the last 0.4 s the presenter's framing goes back to the t=0 one and the music ends at `bed` with a hard cut (no fade, no silent gap), so the platform's replay is seamless. `false` = as before (`fade_out` to silence) |

## captions
`max_words` (3) · `fix` {wrong: right} whole-word · `replace` [[a,b]] substring · `fix_after`
[[prev, word, new]] · `force_times` {word: [a,b]} (first words if whisper is early) · `highlight`
[words in blue box] · `green` [words in green box] · `join_next` [never break before] ·
`no_break_after` · `break_before`.

## Layers (shown one after another inside a scene)
Common: `type`, `in` (default: scene start for the first, required for the rest), `out` (default: next
layer's `in`), `id` (optional), `cursor` = [[t, x, y, click]] in canvas px, `silent` (no whoosh).

| type | fields |
|---|---|
| `invoice` | `kicker, title, title_after, rows [[label, amount]], total, prefix ("$"), count_end, reveal, new_value, total_label` — the hook: counts up, strikes, flips to the offer with confetti |
| `window` | `img` (assets/shots/<img>.jpg from `shot`), `url`, `header` (HTML; `<span class="k">` blue / `k g` green; only `<b>` and `<span class="…">` are allowed, anything else shows as text), `steps` [[t, [x1,y1,x2,y2]]] rects in the 1920-wide screenshot, `full` (full-screen cut), `instant` (start already zoomed), `header_pop` t (pops the `.k` chips), `badge {count_to, suffix, label, at, top}`, `cursor: "auto"` (clicks each step), `ladder` n (pop pitch 0–5) |
| `counter` | `kicker, to, decimals, at, dur, unit_html, select_at, note_html, note_at, size` |
| `logos` | `header, tiles [{img, bg} or {text}]` |
| `signup` | `logo, step1, step2, key_text, copy_label, copied_text, step2_at, copy_at, key3d_at` (spinning 3D key) |
| `terminal` | `kicker, lines [{text, color, type: true→typed, at}], chips [[text, ""|"g"|"dark"|"line", t]]` |
| `checklist` | `kicker, title, items [[text, t]]` (2–3 items) |
| `compare` | `header, at, left {label, big, sub}, right {label, big, sub, sub2}` — before/after slider |

## Picking rects
`shot` writes `captures/_grids/<name>.jpg`: the screenshot shrunk to half size, with red (y) and magenta
(x) ruler labels every 100 px. The labels already show full-size px (the 1920-wide image), so use them
as they are. If you measure pixels in the grid image itself, multiply by 2. Pick a rect a bit larger
than the thing (headline, price, model card). Bigger rect = less zoom.

## Replicating a copied style (Maestria Clips, all optional)
Rules, not times: they work on any clip. Anything outside these lists or ranges is ignored. Without these keys the
reel looks exactly as before. The brand (`brand.accent/good/bad/ink`, `brand.font`) always wins over the style. `brand.accent: null` (P8) = the Reel has no accent colour: keywords and boxes keep the text colour (white).

| Key | Fields |
|---|---|
| `look.progress` | bool, default false: with any `look` the top progress bar (a Maestria template thing) is hidden unless this is true |
| `look.font` | captions font (`brand.font`, if it is in this list, wins over it in captions and titles alike) — one of: Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Poppins, Roboto, Open Sans, Source Sans 3, Playfair Display, EB Garamond, Bebas Neue, Anton, Archivo, Barlow, Barlow Condensed, Kanit, Bangers, Titan One, Rubik, Space Grotesk, DM Sans, Manrope, Sora, Work Sans, Raleway, Fjalla One, Teko, Jost, Plus Jakarta Sans, Figtree, TikTok Sans, Bricolage Grotesque, Lexend, Tinos, Crimson Pro, Inter Tight |
| `look.font_titulo` | (P8) the font of the `rotulo`, the `hook` and the CTA when it is not the captions font — same list; `brand.font` still wins |
| `look.caption` | `size` 24–140 px · `weight` 400/500/600/700/800/900 (each font ships the weights it has; the nearest is used) · `weight_clave` (P8, same weights: the highlighted word only) · `mezcla` "diferencia" (P8: white text inverting what is behind it, mix-blend-mode difference from caption-blend-difference) · `fundido_s` 0.05–0.4 (P8: how long anim "fundido" takes) · `upper` bool · `color` "ink"/"white"/#RRGGBB (the exact colour of the Reel) · `hl` "box" (keyword in an accent box) / "text" (keyword in accent colour) · `stroke` 0–12 px black outline · `shadow` "none"/"soft"/"hard" · `y` 300–1650 (top of the caption; the engine raises it so the caption ends above y=1330, the safe zone, and anchors it by its bottom edge: a group that wraps grows upwards) · `lines` 1/2 (2 = first half small and white, second half big in the accent colour; groups of 1–2 words only show the small white line) · `anim` "pop"/"rise"/"type" (word by word)/"none"/"barrido" (each word revealed left to right by a wipe)/"golpe" (each word slams in from a different side, in turn)/"fundido" (P8: each word fades in, from per-word-crossfade)/"pildora" (the group in a light pill and the word being said darkens)/"resalte" (a colour box sweeps behind the word being said)/"maquina" (letter by letter with a cursor)/"crece" (the word being said grows; keywords are bigger)/"rebote" (each word bounces in from below)/"enfoque" (each word goes from blurred to sharp). `mezcla` does not go with "pildora" or "resalte" · `italic` bool (P7: italic captions) · `resaltado_color` #RRGGBB (keywords in this colour, if the Reel colours them) · `resaltado_frecuencia` 0–1 (share of words highlighted; the app measures it) · `activa` bool (default true: each word lights up in the accent while it is said; off with `lines` 2. If the accent is too light for the background (< 3:1) the word lights up in an accent box instead; set false to turn it off for this style) |
| `look.video` | `contrast` 0.6–1.6 · `saturation` 0–1.8 · `brightness` 0.5–1.3 (P8: the app measures these three on the Reel with ffmpeg signalstats) · `gradient` 0–1 (dark gradient at the bottom) · `vignette` 0–1 · `grain` 0–1 (film grain) |
| `presenter.auto` | `every` 1–6 (a jump cut every N caption groups) · `zoom` 1.0–1.35 (punch-in; the next cut goes back to 1.0) |
| `presenter.camara` | "punch_in" (each zoom change is a fast 0.35 s camera move instead of a jump) / "paneo" (a slow camera drift to the next framing, up to 2.5 s) / "inclinacion" (a 1.2 s zoom with a slight 3D tilt, 3°, that straightens back) |
| `presenter.zooms` | (P8) `[{en_frac 0–1, zoom 1–1.5}]`, 1–8: a one-off zoom at that share of the video (before the CTA), held until the next cut; not a cut, no transition |
| `transitions` | `kinds` 1–4 of "zoom_blur", "flash" (warm film light leak: white, orange and pink, covering most of the frame for ~0.6 s), "whip" (fast pan with blur), "glitch", "shake", "wipe" (a band in the brand accent wipes across the cut), "whip_pan" (stronger whip: the shot leaves sideways with heavy blur and the next enters from the other side), "zoom_through" (zooms into the shot until it passes through it; the next settles), "zoom_punch" (a punch of zoom inwards with radial blur), "flash_blanco" (rises to white and comes down on the new shot), "desenfoque_mov" (the shot leaves sideways, tilted and blurred, and the next comes in), "fundido_negro" (P2: the shot fades to black and the next rises from black), used in turn on the presenter's cuts · `intro` one of them on the first frame, or null · `every` 1–6 (only every Nth cut) |
| `hook` | `words` 2–8 (the speaker's first words, big, at the start) · `dur` 0.8–4 s · `style` "caption" (like a two-line caption: first words small and white, the rest big in the accent colour)/"box" (accent box)/"plain" (white with a hard shadow) · `y` 250–900 · `anim` "desenfoque" (optional: the hook leaves upwards while blurring) / "prisma" (it comes into focus with red and blue fringes at the sides) · (P8) `fondo_color` #RRGGBB (the box of style "box"; with the brand on, its accent) · `contorno` 0–12 px · `contorno_color` #RRGGBB (default black) · `sombra` "ninguna"/"suave"/"dura" |
| `audio` | `sfx: "propios"` turns on our own sound effects (generated, no third-party files) · `whoosh` (cuts and transitions, default true) · `pop` (keywords, default true) · `impact` (hook, default true) · `riser` (before the CTA, default false) |
| `cta.style` | "box" (default: white comment box, DM pill and arrow) / "texto" (no box: the label small and white, the keyword big in the accent colour and the DM text below, with the copied caption font and shadow). Use "texto" when the Reel has no comment box on screen / "sting" (text, the keyword drops to its size with a flash) |
| `cta.activo` | (P6) bool: false = the Reel shows no call to action, so the video has no CTA (no box, no keyword, no `teaser`) and runs to the end |
| `cta.logo` | false = the brand logo does not show in the CTA (only an edit sets it, from the chat; never a copied style) |
| `rotulo.propio` | one line of 1–80 characters the person writes in the chat; it replaces the hook in the `rotulo` (only in an edit, never a copied style) |
| `look.caption.color_propio`, `look.caption.resaltado_propio` | #RRGGBB the person asks for in the chat: captions colour and highlighted/active word colour (only in an edit, never a copied style). They win over the brand, `modo` and the style, turn `mezcla` off and change nothing else (a `look` or `look.caption` with only these counts as absent) |
| `look.font_propia`, `look.titular_propia` | same, for the font: captions / `rotulo`, `hook` and CTA (one of the `look.font` list) |
| `presenter.alejar` | 0.5–0.95 (only in an edit): the whole video at that scale, centred over itself blurred and darkened. `presenter.face` and `cta.cara` stay in original-video coordinates; the engine maps them |
| `graficos_clip[]` `objeto3d` / `imagen` | graphics of THIS clip that an edit adds from the chat (never a copied style). `objeto3d`: `objeto`, `texto` ≤ 24, `archivo` "assets/3d/obj3d_<n>.webm" (Blender). `imagen`: a photo, an official page capture or the logo in a card above the head, `texto` ≤ 40, `archivo` "assets/imagenes/imagen_<n>.png" (made by the engine from the input `imagen_<n>`); it keeps its proportions and avoids captions, `rotulo` and `teaser`. Both: `t` in clip seconds, `dur` 1.2–5 s; the app also keeps `id`, `imagen` and `origen`, which the engine ignores |
| `captions.upper_clave` | (P7) bool: only the highlighted word in CAPITALS (all of it in capitals is `look.caption.upper`) |
| `look.entrada_negro_s` | (P2) 0–1.5 s: the first frame is black and the picture fades in (texts stay above the black) |
| `look.salida_negro_s` | (P2) 0–2 s: the reel ends fading to black |
| `look.planos_bn` | (P4) 0–1: share of shots in black and white, when the Reel alternates colour and b/w shots (all b/w is `look.video.saturation` 0) |
| `look.oscurecer_antes_corte` | (P4) bool: each shot darkens just before the cut |
| `ritmo` | `plano_medio_s` 0.2–30 · `zoom_cada_s` 0.5–60 · `cortes_al_ritmo` bool · `tipos_corte` {duro, zoom, barrido, fundido: 0–1} (the app measures these) · `acelera_final` 0–1 (P7, `ritmo.acelera_final`: in the last third the shots are that much shorter; 0.5 = half) |
| `rotulo` | Fixed on-screen text apart from the voice (22-dic, P1). `texto` "gancho" (the version's hook: the first sentence of THIS clip, made up to 4+ words) / "primera_frase" (the first sentence said) — never the original Reel's text · `desde_s` 0–30 · `hasta` "final" / "cierre" (until the CTA enters) / 0.5–60 s (it never covers the CTA) · `y` 120–1650 px · `size` 24–120 · `lineas` 1–4 · `color` #RRGGBB · `fondo` "ninguno"/"caja"/"franja" · (P8) `fondo_color` #RRGGBB (the box or band; with the brand on, its accent and the text readable on it) · `contorno` 0–12 px · `contorno_color` #RRGGBB · `sombra` "ninguna"/"suave"/"dura" · `upper` · `italic` · `salida_s` 0–2 (fades out over that). While it shows, `hook` does not; captions go on |
| `marco` | `{tipo: "franjas", alto 0.4–0.9 (share of 1920 the video takes; 1:1 = 0.5625), color #RRGGBB}` (P3): the video in a centred band framed on the face, solid bars above and below. The `rotulo` goes in the top bar if it fits; captions in the bottom bar only if they fit above the safe zone (1330 px). Only without scenes |
| `formato` | "texto_musica" (P5, a Reel without voice): no captions, `rotulo` required (default: the hook until the end), music required (the brand's track, chosen with `audio.musica`); `audio.voz` "silenciar" (default) / "mantener" (voice at 30 %). Without a track the voice stays |
