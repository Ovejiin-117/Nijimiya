import type { Estado, Hoja, Obra } from "./tipos";

/** Estados en los que una página todavía está en proceso, y cómo se dicen. */
export const ESTADOS: Partial<Record<Estado, string>> = {
  espera: "En espera de turno",
  analizando: "Buscando y borrando el texto original…",
  por_traducir: "En espera del traductor…",
  cargando: "Preparando el traductor (solo la primera vez)…",
  traduciendo: "Traduciendo los diálogos…",
};
export const enProceso = (h: Hoja) => h.estado in ESTADOS;

export function tiempo(o: Obra, paginas: number, antes = "") {
  return o.ritmo ? antes + duracion(paginas * o.ritmo) : "";
}
export function duracion(segundos: number) {
  const m = segundos / 60, h = m / 60;
  return m < 1.5 ? "cerca de 1 min" : m < 90 ? `unos ${Math.round(m)} min` : `unas ${h.toLocaleString("es", { maximumFractionDigits: h < 10 ? 1 : 0 })} h`;
}

/** Qué está pasando con esta página, en palabras. */
export function mensajeEstado(o: Obra, h: Hoja) {
  if (h.estado !== "espera" && h.estado !== "por_traducir") return ESTADOS[h.estado];
  const antes = o.hojas.filter(x => x.n < h.n && enProceso(x)).length;
  if (antes) return `${antes === 1 ? "Falta 1 página" : `Faltan ${antes} páginas`} antes que esta${tiempo(o, antes + 1, " · ")}`;
  return o.ocupado_en_otra ? "Terminando una página de otro manga. Este sigue enseguida." : ESTADOS[h.estado];
}

/** Si al volver a traducir estas páginas se pierde algo hecho a mano. todo: también se vuelve a leer la imagen. */
export const sePierde = (hojas: Hoja[], todo = false) => hojas.some(h => h.bloques.some(b =>
  b.a_mano === undefined || (todo && (b.a_mano || b.oculto || b.escala !== 1 || b.dx || b.dy || b.fuente))));

/** Junta lo que llega del servidor con lo que hay en pantalla, sin perder lo que se está corrigiendo. */
export function fundir(ahora: Obra | null, nueva: Obra): Obra {
  if (!ahora) return nueva;
  return { ...nueva, hojas: nueva.hojas.map((h, i) => {
    const a = ahora.hojas[i];
    return a && (a.version > h.version || (a.version === h.version && a.estado === h.estado && a.error === h.error)) ? a : h;
  }) };
}
