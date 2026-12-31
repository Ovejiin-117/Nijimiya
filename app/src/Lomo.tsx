import { memo } from "react";
import { fajaDe, numeroDe, situacion } from "./biblioteca";
import type { Resumen } from "./tipos";
import { useTono } from "./tono";

/** Parte un título en renglones parejos, para que quepa de lado en un lomo. */
export function renglones(titulo: string, cuantos: number): string[] {
  const p = titulo.split(" ");
  if (cuantos < 2 || p.length < 2) return [titulo];
  let mejor = [titulo];
  for (let i = 1; i < p.length; i++) {
    const x = [p.slice(0, i).join(" "), ...renglones(p.slice(i).join(" "), cuantos - 1)];
    if (Math.max(...x.map(s => s.length)) < Math.max(...mejor.map(s => s.length))) mejor = x;
  }
  return mejor;
}
/** El tamaño más grande con el que cabe en ese espacio, y en cuántos renglones. */
export function letraDe(titulo: string, ancho: number, largo: number, maxima: number) {
  return [1, 2, 3].map(n => { const r = renglones(titulo, n); return { r, t: Math.min(maxima, largo / (Math.max(...r.map(s => s.length)) * .76), ancho / r.length / 1.1) }; })
    .reduce((a, b) => b.t > a.t + .4 ? b : a);
}

/** Cada historia tiene sus libros de un alto, como en un librero de verdad. */
export const altoDe = (nombre: string, base = 200) => base - [...nombre].reduce((s, l) => s + l.codePointAt(0)!, 0) % 4 * 4;

interface Props { o: Resumen; titulo: string; /** El primero de su historia: todos llevan su color. */ guia: Resumen; ancho?: number; alto?: number; marcado?: boolean }
/** Un libro visto de lomo. Los que esperan están en gris, y mientras se traducen se van pintando desde abajo. */
export const Lomo = memo(function Lomo({ o, titulo, guia, ancho = 50, alto = 200, marcado }: Props) {
  const tono = useTono(guia.espera ? undefined : guia.id, titulo), s = situacion(o), faja = fajaDe(o), numero = numeroDe(o.nombre);
  const largo = alto - 22 - (numero === null ? 0 : ancho * .4 + 12) - (faja ? 32 : 0), { r, t } = letraDe(titulo, ancho * .8, largo, ancho * .4);
  const clase = s.hecho < 1 ? s.hecho > 0 ? " va" : " gris" : "";
  return <a className={`lomo${clase}${marcado ? " marcado" : ""}`} href={o.espera ? "#cola" : `#${o.id}${o.listas ? "/leer" : ""}`} title={`${o.nombre}. ${s.texto}`} aria-label={`${o.nombre}. ${s.texto}`} draggable={false}
    style={{ ...tono, width: ancho, height: alto, "--va": `${s.hecho * 100}%` }}>
    <span className="lomo-titulo" style={{ height: largo, fontSize: Math.max(11.5, t) }}>{r.map((x, i) => <span key={i}>{x}</span>)}</span>
    {numero !== null && <b style={{ fontSize: String(numero).length > 2 ? ancho * .3 : ancho * .4 }}>{numero}</b>}
    {faja && <em className={`faja ${faja.clase}`}>{faja.corta}</em>}
  </a>;
});
