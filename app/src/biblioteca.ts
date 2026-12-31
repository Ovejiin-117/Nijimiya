import { useCallback, useEffect, useMemo, useState } from "react";
import { api, Dato, ErrorNijimiya, intentar, usar } from "./api";
import { envio } from "./enviar";
import type { Ajustes, Catalogo, Clase, EstadoCola, Etiqueta, Resumen } from "./tipos";

/* Lo que se ve en el inicio y en la cola. Vive fuera de las pantallas: al pasar de una a otra no se vuelve a esperar. */
export const obras = new Dato<Resumen[] | null>(null);
export const cola = new Dato<EstadoCola | null>(null);
export const catalogo = new Dato<Catalogo>({ grupos: [], etiquetas: [] });

let guardando: Promise<unknown> = Promise.resolve();
/** Recuerda la página en la que vas. El inicio la muestra enseguida, sin esperar a que se guarde. */
export function guardarLectura(id: string, pagina: number) {
  obras.poner(obras.leer()?.map(o => o.id === id ? { ...o, leida: pagina, leida_en: Date.now() / 1000 } : o) ?? null);
  const envio = fetch(`/api/obras/${id}/lectura`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pagina }) });
  guardando = envio.catch(() => {});
  return envio;
}

export async function traer() {
  await guardando;      // si no, podría llegar la página anterior
  const [o, c] = await Promise.all([api<Resumen[]>("/obras"), api<EstadoCola>("/cola")]);
  if (o.some(x => x.etiquetas?.some(k => !leerClave(catalogo.leer(), k)))) await traerCatalogo();      // un ZIP trajo un autor nuevo
  obras.poner(o); cola.poner(c);
}
const traerCatalogo = () => api<Catalogo>("/etiquetas").then(catalogo.poner);
const traerTodo = async () => { await traerCatalogo(); await traer(); };
export const pedirCola = (ruta: string, method: "POST" | "DELETE" = "POST", json?: unknown) => intentar(async () => cola.poner(await api<EstadoCola>("/cola" + ruta, { method, json })));

/** Carga la biblioteca y la mantiene al día mientras haya algo traduciéndose o llegando a la cola. */
export function useBiblioteca(vuelta: number) {
  const o = usar(obras), c = usar(cola), llegando = usar(envio) !== null;
  const [fallo, setFallo] = useState(false), falta = !o || !c;
  useEffect(() => { traerTodo().then(() => setFallo(false), e => setFallo(!(e instanceof ErrorNijimiya && e.apagado))); }, [vuelta]);
  useEffect(() => {      // sin esto, un tropiezo al abrir dejaría la pantalla vacía
    if (!fallo || !falta) return;
    const r = setInterval(() => traerTodo().then(() => setFallo(false), () => {}), 3000);
    return () => clearInterval(r);
  }, [fallo, falta]);
  const trabajando = llegando || c?.trabajando || o?.some(x => x.listas + x.errores < x.paginas);
  const guardando = !!window.nijimiya && !trabajando && !!o?.some(x => x.listas && !x.zip);      // su ZIP se hace unos segundos después de la última página
  useEffect(() => {
    if (!guardando) return;
    const r = setInterval(() => traer().catch(() => {}), 4000);
    return () => clearInterval(r);
  }, [guardando]);
  useEffect(() => {
    if (!trabajando) return;
    const r = setInterval(() => traer().catch(() => {}), llegando ? 1000 : 3000);
    return () => { clearInterval(r); traer().catch(() => {}); };
  }, [trabajando, llegando]);
  return { obras: o, cola: c, fallo: fallo && falta };
}

/* Etiquetas, autores, historias y demás */
export const CLASES: Record<Clase, { una: string; varias: string; un: string; el: string; nueva: string }> = {
  etiqueta: { una: "Etiqueta", varias: "Etiquetas", un: "una etiqueta", el: "la etiqueta", nueva: "Nueva etiqueta" },
  autor: { una: "Autor", varias: "Autores", un: "un autor", el: "el autor", nueva: "Nuevo autor" },
  serie: { una: "Historia", varias: "Historias", un: "una historia", el: "la historia", nueva: "Nueva historia" },
};
export interface Puesta { clave: string; texto: string; signo: "" | "♂" | "♀"; etiqueta: Etiqueta }
export const llano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const porId = new WeakMap<Catalogo, Map<string, Etiqueta>>();
const buscarId = (c: Catalogo, id: string) => {
  if (!porId.has(c)) porId.set(c, new Map(c.etiquetas.map(e => [e.id, e])));
  return porId.get(c)!.get(id);
};
/** De «vampiro:f» a «Vampira ♀». */
export function leerClave(c: Catalogo, clave: string): Puesta | null {
  const [id, v] = clave.split(":"), etiqueta = buscarId(c, id);
  if (!etiqueta) return null;
  return { clave, etiqueta, texto: v === "f" ? etiqueta.femenino ?? etiqueta.nombre : etiqueta.nombre, signo: v === "f" ? "♀" : v === "m" ? "♂" : "" };
}
export const clavesDe = (e: Etiqueta) => e.femenino === null ? [e.id] : [`${e.id}:m`, `${e.id}:f`];
/** ¿Ya se llama así? «Toriyama Akira» y «Akira Toriyama» son la misma persona. */
export const mismo = (e: Etiqueta, nombre: string) => {
  const n = (s: string) => e.clase === "autor" ? llano(s).match(/[\p{L}\p{N}_]+/gu)?.sort().join(" ") ?? llano(s) : llano(s);
  return n(e.nombre) === n(nombre) || (e.femenino !== null && n(e.femenino) === n(nombre));
};
const ORDEN: Clase[] = ["autor", "serie", "etiqueta"];
/** Las de uno o varios mangas, sin repetir: primero el autor y al final las etiquetas. */
export const ordenar = (c: Catalogo, claves: string[]) => [...new Set(claves)].map(k => leerClave(c, k)).filter(p => p !== null)
  .sort((a, b) => ORDEN.indexOf(a.etiqueta.clase) - ORDEN.indexOf(b.etiqueta.clase));

/* Las carpetas: autor › historia. Las mismas que en el disco */
export const SIN_AUTOR = "sin";
const deClase = (c: Catalogo, o: Resumen, clase: Clase) => (o.etiquetas ?? []).filter(k => leerClave(c, k)?.etiqueta.clase === clase);
/** Un manga con dos autores se ve en el estante de los dos; en el disco está en la del primero. */
export const autoresDe = (c: Catalogo, o: Resumen) => { const a = deClase(c, o, "autor"); return a.length ? a : [SIN_AUTOR]; };
export const historiaDe = (c: Catalogo, o: Resumen) => deClase(c, o, "serie")[0] ?? "";
export const rutaDe = (c: Catalogo, o: Resumen) => { const h = historiaDe(c, o); return `autor/${autoresDe(c, o)[0]}${h && `/${h}`}`; };
export const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, "es", { numeric: true, sensitivity: "base" });

/** «Órbita 9, Vol. 3» es el 3 de «Órbita 9». numero: null si el nombre no lo dice. Las carpetas se hacen con la misma regla: motor/ficha.py (NUMERO). */
export function partesDe(nombre: string): { titulo: string; numero: number | null } {
  const m = nombre.match(/(?:(?<![\p{L}\p{N}])(?:(?:vol(?:umen|ume)?|tomo|cap(?:[ií]tulo)?|chap(?:ter)?|ch|parte)[\s._]*|[vc])|#)(\d+(?:\.\d+)?)/iu) ?? nombre.match(/第?(\d+)[巻話]/) ?? nombre.match(/\s(\d{1,3})\s*$/);
  return { titulo: (m && nombre.slice(0, m.index).replace(/[\s_,\-–:·([]+$/, "")) || nombre, numero: m && Number(m[1]) };
}
export const numeroDe = (nombre: string) => partesDe(nombre).numero;

/** Los mangas de una misma historia, en su orden. suelta: nadie les ha puesto historia; van juntos porque se llaman igual. */
export interface Serie { id: string; nombre: string; mangas: Resumen[]; suelta: boolean }
export function seriesDe(c: Catalogo, mangas: Resumen[]): Serie[] {
  const m = new Map<string, Serie>();
  for (const o of mangas) {
    const h = historiaDe(c, o), titulo = h ? leerClave(c, h)!.texto : partesDe(o.nombre).titulo, id = h || `~${llano(titulo)}`;
    if (!m.has(id)) m.set(id, { id, nombre: titulo, mangas: [], suelta: !h });
    m.get(id)!.mangas.push(o);
  }
  for (const s of m.values()) s.mangas.sort((a, b) => (numeroDe(a.nombre) ?? 1e9) - (numeroDe(b.nombre) ?? 1e9) || porNombre(a, b));
  return [...m.values()];
}
/** Dónde está un manga: su historia completa y el que sigue, si ya se puede leer. */
export function lugarEn(id: string) {
  const c = catalogo.leer(), l = obras.leer() ?? [], o = l.find(x => x.id === id);
  if (!o) return null;
  const autor = autoresDe(c, o)[0], serie = seriesDe(c, l.filter(x => autoresDe(c, x)[0] === autor)).find(s => s.mangas.includes(o))!, i = serie.mangas.indexOf(o);
  return { o, serie, antes: serie.mangas.slice(Math.max(0, i - 2), i), sigue: serie.mangas.slice(i + 1).find(x => x.listas > 0) };
}
/** Al abrir un manga sin haber pasado por el inicio, lo demás también hace falta: para saber cuál sigue. */
export const traerSiFalta = () => { if (!obras.leer()) traerTodo().catch(() => {}); };

/** Todo lo que tiene lugar en el librero: los mangas, y los que esperan en la cola y todavía no se abren. */
export function useLibros(): Resumen[] {
  const o = usar(obras), c = usar(cola);
  return useMemo(() => [...(o ?? []), ...(c?.mangas ?? []).filter(m => !m.abierta && m.estado !== "mal").map((m): Resumen => ({
    id: m.id, nombre: m.nombre, paginas: m.paginas, listas: 0, errores: 0, activa: false, en_cola: true, detenida: c!.pausada, creada: 0, ajustes: {} as Ajustes, etiquetas: m.etiquetas ?? [], espera: true }))], [o, c]);
}

/** Las que se usan, y cuántos mangas tiene cada una. */
export interface Contada { p: Puesta; cuantos: number }
export function useConteo() {
  const libros = useLibros(), c = usar(catalogo);
  return useMemo(() => {
    const n = new Map<string, Contada>();
    for (const x of libros) for (const k of x.etiquetas ?? []) {
      const ya = n.get(k), p = ya ? null : leerClave(c, k);
      if (ya) ya.cuantos++; else if (p) n.set(k, { p, cuantos: 1 });
    }
    return [...n.values()];
  }, [libros, c]);
}

/** Pone o quita etiquetas en uno o en muchos mangas. Se ve enseguida; si no se pudo guardar, vuelve a como estaba. */
export function useEtiquetar() {
  return useCallback((ids: string[], cambio: { poner?: string[]; quitar?: string[] }) => intentar(async () => {
    const { poner = [], quitar = [] } = cambio, van = new Set(ids), claseDe = (k: string) => leerClave(catalogo.leer(), k)?.etiqueta.clase;
    const otra = poner.some(k => claseDe(k) === "serie");      // un manga está en una sola historia: la nueva reemplaza
    const seVa = (k: string) => quitar.includes(k) || (otra && claseDe(k) === "serie");
    obras.poner(obras.leer()?.map(o => van.has(o.id) ? { ...o, etiquetas: [...new Set([...(o.etiquetas ?? []).filter(k => !seVa(k)), ...poner])] } : o) ?? null);
    try { await api<Catalogo>("/etiquetas/asignar", { method: "POST", json: { obras: ids, poner, quitar } }); } catch (e) { await traer().catch(() => {}); throw e; }
  }), []);
}

/* Cómo va cada manga, en palabras */
export type Lectura = "nuevo" | "leyendo" | "leido";
export const lectura = (o: Resumen): Lectura => o.leida === o.paginas ? "leido" : (o.leida ?? 0) < 2 ? "nuevo" : "leyendo";
export const paginas = (n: number) => n === 1 ? "1 página" : `${n.toLocaleString("es")} páginas`;
export const faltanDe = (o: Resumen) => o.paginas - o.listas - o.errores;

/** Cómo va un manga: lo que se dice debajo de su portada. avance: lo leído, de 0 a 1. hecho: lo traducido; con menos de 1, la portada todavía no tiene todo su color. */
export interface Situacion { clase: "espera" | "traduciendo" | "mal" | Lectura; texto: string; avance?: number; hecho: number }
export function situacion(o: Resumen): Situacion {
  if (faltanDe(o)) {
    const hecho = (o.listas + o.errores) / o.paginas, van = `${o.listas} de ${o.paginas}`;
    if (o.detenida) return { clase: "espera", texto: o.listas ? `En pausa · ${van}` : "En pausa", hecho };
    if (o.activa || o.listas) return { clase: "traduciendo", texto: `Traduciendo · ${van}`, hecho };
    return { clase: "espera", texto: "En espera", hecho: 0 };
  }
  if (!o.listas) return { clase: "mal", texto: "No se pudo traducir", hecho: 0 };
  const l = lectura(o);
  if (l === "leyendo") return { clase: l, texto: `Vas en la ${o.leida} de ${o.paginas}`, avance: o.leida! / o.paginas, hecho: 1 };
  if (l === "nuevo" && o.errores) return { clase: "mal", texto: o.errores === 1 ? "1 página falló" : `${o.errores} páginas fallaron`, hecho: 1 };
  return { clase: l, texto: `${l === "leido" ? "Leído" : "Sin leer"} · ${paginas(o.paginas)}`, hecho: 1 };
}

/** La faja de papel que lleva el libro: lo que conviene saber de él sin abrirlo. corta: la que cabe en un lomo. */
export interface Faja { clase: "nuevo" | "leyendo" | "cola" | "mal"; corta: string; larga: string }
export function fajaDe(o: Resumen): Faja | null {
  const s = situacion(o);
  if (s.clase === "espera") return { clase: "cola", corta: o.detenida ? "Pausa" : "Cola", larga: o.detenida ? "En pausa" : "En la cola" };
  if (s.clase === "traduciendo") return { clase: "cola", corta: `${Math.floor(s.hecho * 100)}%`, larga: `${o.listas} de ${o.paginas}` };
  if (s.clase === "mal") return { clase: "mal", corta: "Falló", larga: s.texto };
  if (s.clase === "leyendo") return { clase: "leyendo", corta: `p. ${o.leida}`, larga: `Vas en la página ${o.leida}` };
  return s.clase === "nuevo" ? { clase: "nuevo", corta: "Nuevo", larga: "Nuevo" } : null;
}
/** La portada de un manga, chica. */
export const mini = (o: Resumen) => o.espera ? `/api/cola/${o.id}/mini.jpg` : `/api/obras/${o.id}/paginas/1/mini.jpg?l=${Math.min(o.listas, 1)}`;
