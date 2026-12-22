// B1 · CLIP-15: la huella de audio de las versiones («Audio distinto» en cada versión). Claves «b1.*», en los dos idiomas.
export const es = {
  "b1.audio_distinto": "Audio distinto: {valor}",
  "b1.si": "sí ({pct} % parecido)",
  "b1.no": "no, mismo audio ({pct} % parecido)",
  "b1.titulo": "Comparado con el audio de las otras versiones de la tanda (umbral sin calibrar con voz real).",
};

export const en: Record<keyof typeof es, string> = {
  "b1.audio_distinto": "Different audio: {valor}",
  "b1.si": "yes ({pct}% similar)",
  "b1.no": "no, same audio ({pct}% similar)",
  "b1.titulo": "Compared with the audio of the other versions in the batch (threshold not calibrated with real voice).",
};
