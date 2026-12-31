import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/* El librero: lo que se pone se reparte en tantas repisas como hagan falta para el ancho de la ventana. */
export interface Pieza { clave: string; ancho: number; nodo: ReactNode }
/** Lo que va junto: los libros de un autor o de una historia, y el letrero de abajo. minimo: lo que necesita su letrero. */
export interface Monton { clave: string; piezas: Pieza[]; minimo?: number; letrero?: ReactNode }
interface Props {
  montones: Monton[];
  /** Espacio entre libros y entre montones. */
  junto?: number; aparte?: number;
  /** Un sujetalibros entre un montón y otro. */
  sujetas?: boolean;
  /** Lo que ocupa el espacio libre al final: donde se sueltan más. */
  relleno?: ReactNode; minRelleno?: number;
  /** Todos del mismo ancho, entre estos dos, para que las repisas queden parejas. */
  parejos?: [number, number];
  /** Con parejos: repartidos entre las repisas, y no llenando una antes de empezar la otra. */
  repartidos?: boolean;
  clase?: string; etiqueta?: string;
}
interface Trozo { m: Monton; piezas: Pieza[]; ancho: number; primero: boolean }

const ORILLA = 28;
function acomodar(montones: Monton[], ancho: number, junto: number, aparte: number) {
  const filas: Trozo[][] = [[]];
  let usado = 0;
  const otra = () => { filas.push([]); usado = 0; };
  for (const m of montones) {
    let faltan = m.piezas, primero = true;
    while (faltan.length) {
      const antes = usado ? usado + aparte : 0, libre = ancho - antes;
      let n = 0, mide = 0;
      while (n < faltan.length && mide + (n ? junto : 0) + faltan[n].ancho <= libre) mide += (n ? junto : 0) + faltan[n++].ancho;
      const entero = n === faltan.length && Math.max(mide, primero ? m.minimo ?? 0 : 0) <= libre;
      if (!entero && usado) { otra(); continue; }      // no cabe junto a los otros: empieza su propia repisa
      n = Math.max(1, n);
      const w = Math.min(ancho, Math.max(mide || faltan[0].ancho, primero ? m.minimo ?? 0 : 0));
      filas.at(-1)!.push({ m, piezas: faltan.slice(0, n), ancho: w, primero });
      usado = antes + w; faltan = faltan.slice(n); primero = false;
      if (faltan.length) otra();
    }
  }
  return { filas, usado };
}

export function Repisas({ montones, junto = 3, aparte = 52, sujetas, relleno, minRelleno = 130, parejos, repartidos, clase = "", etiqueta }: Props) {
  const caja = useRef<HTMLDivElement>(null), [ancho, setAncho] = useState(0);
  useLayoutEffect(() => {
    const medir = () => setAncho(caja.current!.clientWidth);
    medir();
    const o = new ResizeObserver(medir);
    o.observe(caja.current!);
    return () => o.disconnect();
  }, []);
  if (parejos && ancho) {
    const n = montones.length + (relleno ? 1 : 0), libre = ancho - ORILLA + aparte, caben = Math.max(1, Math.floor(libre / (parejos[0] + aparte))), por = repartidos ? Math.ceil(n / Math.ceil(n / caben)) : caben, w = Math.min(parejos[1], Math.floor(libre / por) - aparte);
    montones = montones.map(m => ({ ...m, piezas: m.piezas.map(p => ({ ...p, ancho: w })) }));
    minRelleno = Math.min(minRelleno, w);
  }
  const { filas, usado } = ancho ? acomodar(montones, ancho - ORILLA, junto, aparte) : { filas: [], usado: 0 };
  if (relleno && ancho && usado && ancho - ORILLA - usado - aparte < minRelleno) filas.push([]);
  const con = relleno || filas.at(-1)?.length ? filas : filas.slice(0, -1);
  return <div ref={caja} className={`repisas ${clase}`} role="group" aria-label={etiqueta}>{con.map((fila, i) => <div key={i} className="repisa">
    <ul className="estante" style={{ gap: aparte }}>
      {fila.map((t, k) => <li key={t.m.clave} className="monton" style={{ width: t.ancho, gap: junto, "--a": t.ancho }}>{t.piezas.map(p => <div key={p.clave} className="puesto" style={{ width: p.ancho }}>{p.nodo}</div>)}{sujetas && k < fila.length - 1 && <span className="sujeta" aria-hidden="true" />}</li>)}
      {relleno && i === con.length - 1 && <li className="relleno">{relleno}</li>}
    </ul>
    <div className="tabla" aria-hidden="true" />
    {fila.some(t => t.primero && t.m.letrero) && <div className="letreros" style={{ gap: aparte }}>{fila.map(t => <div key={t.m.clave} style={{ width: t.ancho, "--a": t.ancho }}>{t.primero && t.m.letrero}</div>)}</div>}
  </div>)}</div>;
}
