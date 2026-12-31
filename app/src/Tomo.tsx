import { memo, type MouseEvent } from "react";
import { eliminar, intentar } from "./api";
import { irA } from "./App";
import { CLASES, faltanDe, fajaDe, mini, numeroDe, ordenar, paginas, situacion, traer, type Puesta } from "./biblioteca";
import { Chip } from "./Chip";
import { verTodo } from "./filtro";
import { Icono } from "./Icono";
import { Mas } from "./Mas";
import { Barra, Portada } from "./Portada";
import type { Catalogo, Clase, Resumen } from "./tipos";

interface Props {
  o: Resumen; catalogo: Catalogo;
  /** Cuando se están eligiendo varios: si este ya está elegido. */
  elegido?: boolean; alElegir: (id: string) => void;
  /** Abre el cuadro de etiquetas, o el de su autor e historia. */
  cambiar: (id: string, clase?: Clase) => void;
}

/** Un libro visto de frente, con su faja de papel. */
export const Tapa = memo(function Tapa({ o, ancho, conFaja = true, elegido, alElegir }: { o: Resumen; ancho?: number; conFaja?: boolean; elegido?: boolean; alElegir?: (id: string) => void }) {
  const s = situacion(o), faja = conFaja ? fajaDe(o) : null, eligiendo = elegido !== undefined && !o.espera, leer = o.listas > 0, va = o.espera ? "cola" : `${o.id}${leer ? "/leer" : ""}`;
  const abrir = (e: MouseEvent) => { if (eligiendo) { e.preventDefault(); alElegir?.(o.id); } };
  return <a className={`tapa${eligiendo ? " eligiendo" : ""}${elegido ? " elegida" : ""}`} href={`#${va}`} onClick={abrir} role={eligiendo ? "checkbox" : undefined} aria-checked={eligiendo ? elegido : undefined} style={ancho ? { width: ancho } : undefined} draggable={false}
    aria-label={eligiendo ? o.nombre : `${leer ? "Leer" : "Ver"} ${o.nombre}. ${s.texto}`} onKeyDown={e => { if (eligiendo && e.key === " ") { e.preventDefault(); alElegir?.(o.id); } }}>
    <Portada src={mini(o)} parte={s.hecho} />
    {faja && <em className={`faja ${faja.clase}`}>{faja.larga}</em>}
    {eligiendo && <span className="marca-elegido">{elegido && <Icono de="listo" t={22} />}</span>}
  </a>;
});
/** corta: sin las páginas. */
const Situacion = ({ o, corta }: { o: Resumen; corta?: boolean }) => { const s = situacion(o); return <span className={`situacion ${s.clase}`}>{corta ? s.texto.split(" · ")[0] : s.texto}{s.avance !== undefined && <Barra parte={s.avance} />}</span>; };
const Nombres = ({ de }: { de: Puesta[] }) => de.map((p, i) => <span key={p.clave}>{i > 0 && ", "}<button className="enlace" title={`Ver todo de ${p.texto}`} onClick={() => verTodo(p.clave)}>{p.texto}</button></span>);

/** El letrero de un manga: cómo se llama, de quién es y qué se puede hacer con él. */
export const LetreroManga = memo(function LetreroManga({ o, catalogo, elegido, cambiar, numero }: Omit<Props, "alElegir"> & { numero?: boolean }) {
  const autores = ordenar(catalogo, o.etiquetas ?? []).filter(x => x.etiqueta.clase === "autor"), n = numero ? numeroDe(o.nombre) : null;
  return <div className={`letrero-manga${n === null ? " con-nombre" : ""}`}>{n !== null ? <><strong title={o.nombre}>{n}</strong><Situacion o={o} corta /></> : <div><b title={o.nombre}>{o.nombre}</b>{autores.length > 0 && <p><Nombres de={autores} /></p>}<Situacion o={o} /></div>}
    {elegido === undefined && !o.espera && <Opciones o={o} cambiar={cambiar} />}</div>;
});

/** El mismo manga con todos sus datos a la vista. Cada dato lleva a los demás mangas que lo tienen. */
export const TomoFicha = memo(function TomoFicha({ o, catalogo, elegido, alElegir, cambiar }: Props) {
  const libre = elegido === undefined && !o.espera, todas = ordenar(catalogo, o.etiquetas ?? []), de = (k: Clase) => todas.filter(p => p.etiqueta.clase === k), autores = de("autor"), series = de("serie"), etiquetas = de("etiqueta"), s = situacion(o);
  return <li className={`tomo-ficha${elegido ? " elegida" : ""}`}>
    <Tapa o={o} conFaja={false} elegido={elegido} alElegir={alElegir} />
    <div>
      <div className="tomo-pie"><div><h2 title={o.nombre}>{o.nombre}</h2><p>{autores.length ? <Nombres de={autores} /> : libre && <button className="enlace suave" onClick={() => cambiar(o.id, "autor")}>Poner autor</button>}</p></div>{libre && <Opciones o={o} cambiar={cambiar} />}</div>
      {series.length > 0 && <p className="tomo-serie"><span>{CLASES.serie.una}</span><Nombres de={series} /></p>}
      <div className="chips">{etiquetas.map(p => <Chip key={p.clave} p={p} clase="chica" titulo={`Ver todos con ${p.texto}`} al={() => verTodo(p.clave)} />)}{libre && <button className="chip chica vacia" aria-label={`Poner etiquetas a ${o.nombre}`} onClick={() => cambiar(o.id)}><Icono de="mas" t={13} />Etiquetas</button>}</div>
      <p className="tomo-notas"><Situacion o={o} />{!o.espera && <span>{s.avance === undefined ? "" : `${paginas(o.paginas)} · `}{new Date(o.creada * 1000).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" })}</span>}</p>
    </div>
  </li>;
});

export const Opciones = ({ o, cambiar }: Pick<Props, "o" | "cambiar">) => <Mas etiqueta={`Más opciones de ${o.nombre}`} acciones={[
  o.listas > 0 && { icono: "libro", texto: "Leer", al: () => irA(`${o.id}/leer`) },
  { icono: "carpeta", texto: "Autor e historia", al: () => cambiar(o.id, "autor") },
  { icono: "etiqueta", texto: "Etiquetas", al: () => cambiar(o.id) },
  { icono: "lapiz", texto: faltanDe(o) ? "Ver cómo va" : "Corregir textos", al: () => irA(o.id) },
  { icono: "basura", texto: "Eliminar", peligro: true, al: () => intentar(async () => { if (await eliminar(o)) await traer(); }) },
]} />;
