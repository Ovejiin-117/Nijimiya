import { Dato } from "./api";
import { irA } from "./App";
import { autoresDe, catalogo, leerClave, obras, type Lectura } from "./biblioteca";
import type { Resumen } from "./tipos";

/* Qué mangas se ven en el inicio. Se conserva al entrar a leer y volver. */
export type Orden = "ultimo" | "nombre" | "nuevos";
export type Vista = "portadas" | "fichas";
export interface Filtro {
  texto: string; lectura: Lectura | "todos"; orden: Orden; vista: Vista;
  /** Los mangas se ven de lomo, en el estante de su autor. Si no, con su portada o con todos sus datos. */
  lomos: boolean;
  /** Claves que deben tener todas, y claves que no debe tener ninguna. */
  con: string[]; sin: string[];
}
export const ORDENES: [Orden, string][] = [["ultimo", "Lo último que leí"], ["nuevos", "Recién agregados"], ["nombre", "Nombre"]];
const recordado = <T extends string>(nombre: string, valen: T[]) => valen.find(v => v === localStorage.getItem(`nijimiya.${nombre}`)) ?? valen[0];
const LIMPIO = { texto: "", lectura: "todos", con: [], sin: [] } satisfies Partial<Filtro>;

export const filtro = new Dato<Filtro>({ ...LIMPIO, orden: recordado("orden", ORDENES.map(([k]) => k)), vista: recordado("vista", ["portadas", "fichas"]), lomos: recordado("lomos-vista", ["si", "no"]) === "si" });
export function filtrar(c: Partial<Filtro>) {
  if (c.orden) localStorage.setItem("nijimiya.orden", c.orden);
  if (c.vista) localStorage.setItem("nijimiya.vista", c.vista);
  if (c.lomos !== undefined) localStorage.setItem("nijimiya.lomos-vista", c.lomos ? "si" : "no");
  filtro.poner({ ...filtro.leer(), ...c });
}
export const quitarFiltros = () => filtrar(LIMPIO);

const arriba = () => requestAnimationFrame(() => scrollTo(0, 0));
/** Agrega una etiqueta, autor o historia a lo que se busca. */
export function buscarCon(clave: string, sin = false) {
  const f = filtro.leer(), otras = (l: string[]) => l.filter(k => k !== clave);
  filtrar({ con: sin ? otras(f.con) : [...otras(f.con), clave], sin: sin ? [...otras(f.sin), clave] : otras(f.sin) });
  arriba();
}
export const dejarDeBuscar = (clave: string) => { const f = filtro.leer(); filtrar({ con: f.con.filter(k => k !== clave), sin: f.sin.filter(k => k !== clave) }); };
/** Todo lo de una etiqueta y nada más. Un autor y una historia abren su estante. de: el manga donde se pulsó. */
export function verTodo(clave: string, de?: Resumen) {
  const c = catalogo.leer(), clase = leerClave(c, clave)?.etiqueta.clase;
  if (clase === "autor") irA(`autor/${clave}`);
  else {
    const suyos = de ? [de] : (obras.leer() ?? []).filter(o => o.etiquetas?.includes(clave)), autores = new Set(suyos.map(o => autoresDe(c, o)[0]));
    if (clase === "serie") irA(autores.size === 1 ? `autor/${[...autores][0]}/${clave}` : `historia/${clave}`);      // con mangas de varios autores: todos juntos
    else { filtrar({ ...LIMPIO, con: [clave] }); irA(""); }
  }
  arriba();
}

/** Lo que se escribe en el buscador: «-gore» excluye y «autor: ana» busca solo entre los autores. */
export interface Pedido { sin: boolean; antes: string; busca: string }
export function leerPedido(texto: string): Pedido {
  const m = texto.trim().match(/^(-?)\s*(?:(\p{L}+)\s*:)?\s*(.*)$/u)!;
  return { sin: !!m[1], antes: m[2] ?? "", busca: m[3] };
}
