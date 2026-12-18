// U6-6 (auditoría 17-dic): el idioma guardado, antes de pintar (como SCRIPT_TEMA). Va en un módulo sin "use client"
// para que layout.tsx (componente de servidor) reciba el texto del script y no una referencia de cliente.
// Con inglés guardado pone lang="en" y tapa el <body> (globals.css) hasta que ProveedorIdioma ya pinta en inglés; si el
// JavaScript no llegara a arrancar, se destapa solo a los 3 s. En español no hace nada: lo servido ya está en español.
export const ATRIBUTO_IDIOMA_PENDIENTE = "data-idioma-pendiente";

export const SCRIPT_IDIOMA = `(function(){try{if(localStorage.getItem("mclips_idioma")!=="en")return;var r=document.documentElement;r.lang="en";r.setAttribute(${JSON.stringify(ATRIBUTO_IDIOMA_PENDIENTE)},"");setTimeout(function(){r.removeAttribute(${JSON.stringify(ATRIBUTO_IDIOMA_PENDIENTE)})},3000)}catch(e){}})()`;
