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
reel looks exactly as before. The brand (`brand.accent/good/bad/ink`, `brand.font`) always wins over the style.

| Key | Fields |
|---|---|
| `look.progress` | bool, default false: with any `look` the top progress bar (a Maestria template thing) is hidden unless this is true |
| `look.font` | captions font (`brand.font`, if it is in this list, wins over it in captions and titles alike) — one of: Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Poppins, Roboto, Open Sans, Source Sans 3, Playfair Display, EB Garamond |
| `look.caption` | `size` 40–140 px · `weight` 700/900 (800 renders as 900: HyperFrames ships no 800) · `upper` bool · `color` "ink"/"white" · `hl` "box" (keyword in an accent box) / "text" (keyword in accent colour) · `stroke` 0–12 px black outline · `shadow` "none"/"soft"/"hard" · `y` 300–1650 (top of the caption; the engine raises it so the caption ends above y=1330, the safe zone, and anchors it by its bottom edge: a group that wraps grows upwards) · `lines` 1/2 (2 = first half small and white, second half big in the accent colour; groups of 1–2 words only show the small white line) · `anim` "pop"/"rise"/"type" (word by word)/"none"/"barrido" (each word revealed left to right by a wipe)/"golpe" (each word slams in from a different side, in turn) · `activa` bool (default true: each word lights up in the accent while it is said; off with `lines` 2. If the accent is too light for the background (< 3:1) the word lights up in an accent box instead; set false to turn it off for this style) |
| `look.video` | `contrast` 0.8–1.4 · `saturation` 0–1.6 · `brightness` 0.8–1.2 · `gradient` 0–1 (dark gradient at the bottom) · `vignette` 0–1 · `grain` 0–1 (film grain) |
| `presenter.auto` | `every` 1–6 (a jump cut every N caption groups) · `zoom` 1.0–1.35 (punch-in; the next cut goes back to 1.0) |
| `presenter.camara` | "punch_in" (each zoom change is a fast 0.35 s camera move instead of a jump) / "paneo" (a slow camera drift to the next framing, up to 2.5 s) |
| `transitions` | `kinds` 1–4 of "zoom_blur", "flash" (warm film light leak: white, orange and pink, covering most of the frame for ~0.6 s), "whip" (fast pan with blur), "glitch", "shake", "wipe" (a band in the brand accent wipes across the cut), "whip_pan" (stronger whip: the shot leaves sideways with heavy blur and the next enters from the other side), "zoom_through" (zooms into the shot until it passes through it; the next settles), used in turn on the presenter's cuts · `intro` one of them on the first frame, or null · `every` 1–6 (only every Nth cut) |
| `hook` | `words` 2–8 (the speaker's first words, big, at the start) · `dur` 0.8–4 s · `style` "caption" (like a two-line caption: first words small and white, the rest big in the accent colour)/"box" (accent box)/"plain" (white with a hard shadow) · `y` 250–900 · `anim` "desenfoque" (optional: the hook leaves upwards while blurring) |
| `audio` | `sfx: "propios"` turns on our own sound effects (generated, no third-party files) · `whoosh` (cuts and transitions, default true) · `pop` (keywords, default true) · `impact` (hook, default true) · `riser` (before the CTA, default false) |
| `cta.style` | "box" (default: white comment box, DM pill and arrow) / "texto" (no box: the label small and white, the keyword big in the accent colour and the DM text below, with the copied caption font and shadow). Use "texto" when the Reel has no comment box on screen |
| `rotulo` | Fixed on-screen text apart from the voice (22-dic, P1). `texto` "gancho" (the version's hook: the first sentence of THIS clip, made up to 4+ words) / "primera_frase" (the first sentence said) — never the original Reel's text · `desde_s` 0–30 · `hasta` "final" / "cierre" (until the CTA enters) / 0.5–60 s (it never covers the CTA) · `y` 120–1650 px · `size` 36–120 · `lineas` 1–4 · `color` #RRGGBB · `fondo` "ninguno"/"caja"/"franja" · `sombra` "ninguna"/"suave"/"dura" · `upper` · `italic` · `salida_s` 0–2 (fades out over that). While it shows, `hook` does not; captions go on |
| `marco` | `{tipo: "franjas", alto 0.4–0.9 (share of 1920 the video takes; 1:1 = 0.5625), color #RRGGBB}` (P3): the video in a centred band framed on the face, solid bars above and below. The `rotulo` goes in the top bar if it fits; captions in the bottom bar only if they fit above the safe zone (1330 px). Only without scenes |
| `formato` | "texto_musica" (P5, a Reel without voice): no captions, `rotulo` required (default: the hook until the end), music required (the brand's track, chosen with `audio.musica`); `audio.voz` "silenciar" (default) / "mantener" (voice at 30 %). Without a track the voice stays |
