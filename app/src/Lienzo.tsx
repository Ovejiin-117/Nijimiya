import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { mensajeEstado } from "./estados";
import type { Editar, Elegido } from "./Taller";
import type { Bloque, Hoja, Obra } from "./tipos";

export type Vista = "final" | "comparar" | "original";
interface Props {
  obra: Obra; hoja: Hoja; vista: Vista; real: boolean; elegido: Elegido | null;
  elegir: (e: Elegido | null) => void; editar: Editar; reintentar: () => void;
}

export function Lienzo({ obra, hoja, vista, real, elegido, elegir, editar, reintentar }: Props) {
  const lienzo = useRef<HTMLDivElement>(null), papel = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.3);        // cuánto se achica la página para que quepa
  const [corte, setCorte] = useState(50);
  const { ancho, alto, n } = hoja;

  const medir = useCallback(() => {
    const l = lienzo.current!, largo = alto > ancho * 2.1;
    const cabe = Math.min((l.clientWidth - 36) / ancho, largo ? 1 : Math.max(230, l.clientHeight - 36) / alto);
    setK(real ? 1 / Math.min(devicePixelRatio, 1.5) : largo ? Math.min(cabe, 760 / ancho) : cabe);
  }, [ancho, alto, real]);
  useLayoutEffect(() => {
    medir();
    const o = new ResizeObserver(medir);
    o.observe(lienzo.current!);
    return () => o.disconnect();
  }, [medir]);
  useEffect(() => { lienzo.current!.scrollTo(0, 0); }, [n]);

  const url = (cual: string, v: number) => `/api/obras/${obra.id}/paginas/${n}/${cual}.png?v=${v}`;
  const mover = (e: PointerEvent) => { const r = papel.current!.getBoundingClientRect(); setCorte(Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100))); };

  return <div className="lienzo-caja">
    <div className="lienzo" ref={lienzo} tabIndex={-1}>
      <div className="hoja" ref={papel} style={{ width: ancho * k, height: alto * k }}>
        <img src={vista === "original" ? url("original", 0) : url("final", hoja.version)} alt={`Página ${n}, ${vista === "original" ? "original" : "traducida"}`} draggable={false} />
        {vista === "comparar" && <>
          <div className="recorte" style={{ clipPath: `inset(0 ${100 - corte}% 0 0)` }}><img src={url("original", 0)} alt="" draggable={false} /></div>
          <div className="corte" role="slider" tabIndex={0} aria-label="Comparar original y traducción" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(corte)} style={{ left: corte + "%" }}
            onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) mover(e); }}
            onKeyDown={e => { const d = { ArrowLeft: -4, ArrowRight: 4 }[e.key]; if (d) { e.preventDefault(); setCorte(c => Math.max(0, Math.min(100, c + d))); } }}><span /></div>
        </>}
        {vista === "final" && <div className="marcas">{hoja.bloques.map((b, i) =>
          <Marca key={i} n={i + 1} b={b} hoja={hoja} k={k} elegida={elegido?.i === i} elegir={() => elegir({ i, enfocar: true })}
            mover={(dx, dy) => { elegir({ i, enfocar: false }); editar(n, i, { dx: Math.round((b.dx || 0) + dx), dy: Math.round((b.dy || 0) + dy) }); }} />)}</div>}
      </div>
    </div>
    {hoja.estado === "error"
      ? <div className="velo mal" role="status">No pude terminar esta página: {hoja.error} <button className="boton chico" onClick={reintentar}>Reintentar</button></div>
      : hoja.estado !== "lista" && <div className="velo" role="status">{mensajeEstado(obra, hoja)}</div>}
  </div>;
}

/** Recuadro con número sobre cada texto: clic para editar, arrastrar para mover. */
function Marca({ n, b, hoja, k, elegida, elegir, mover }: { n: number; b: Bloque; hoja: Hoja; k: number; elegida: boolean; elegir: () => void; mover: (dx: number, dy: number) => void }) {
  const [d, setD] = useState<[number, number] | null>(null);
  const inicio = useRef<[number, number] | null>(null), arrastro = useRef(false);
  useEffect(() => setD(null), [hoja.version]);      // ya se dibujó en su nuevo lugar
  const [x0, y0, x1, y1] = b.marco || b.burbuja || b.caja, mx = b.marco ? 0 : b.dx || 0, my = b.marco ? 0 : b.dy || 0;
  const p = (v: number, total: number) => v / total * 100 + "%";
  const fin = () => {
    if (inicio.current && d && Math.hypot(...d) > 3) { arrastro.current = true; mover(d[0] / k, d[1] / k); } else setD(null);
    inicio.current = null;
  };
  return <button className={`marca${elegida ? " elegida" : ""}${b.dudosa ? " dudosa" : ""}`} tabIndex={-1} title="Clic para editar, arrastra para mover"
    style={{ left: p(x0 + mx, hoja.ancho), top: p(y0 + my, hoja.alto), width: p(x1 - x0, hoja.ancho), height: p(y1 - y0, hoja.alto), transform: d ? `translate(${d[0]}px,${d[1]}px)` : undefined }}
    onClick={() => { if (arrastro.current) arrastro.current = false; else if (!elegida) elegir(); }}
    onPointerDown={e => {
      if (e.button !== 0 || !(elegida || e.pointerType === "mouse")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      arrastro.current = false;
      inicio.current = [e.clientX, e.clientY];
    }}
    onPointerMove={e => { if (inicio.current) setD([e.clientX - inicio.current[0], e.clientY - inicio.current[1]]); }}
    onPointerUp={fin} onPointerCancel={fin}><span className="numero">{n}</span></button>;
}
