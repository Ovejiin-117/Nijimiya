import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icono, type NombreIcono } from "./Icono";

export interface Accion { icono: NombreIcono; texto: string; al: () => void; peligro?: boolean }
/** El botón ⋯ y su menú. Las que no aplican llegan como false. */
export function Mas({ etiqueta, acciones, clase = "redondo" }: { etiqueta: string; acciones: (Accion | false | undefined | null | "")[]; clase?: string }) {
  const [abierto, setAbierto] = useState(false), caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: Event) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("pointerdown", fuera); document.addEventListener("focusin", fuera);
    caja.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("focusin", fuera); };
  }, [abierto]);
  useLayoutEffect(() => {      // siempre entero dentro de la ventana
    const m = abierto && caja.current!.querySelector<HTMLElement>(".menu");
    if (!m) return;
    const r = m.getBoundingClientRect(), sobra = document.documentElement.clientWidth - 8 - r.right, b = caja.current!.getBoundingClientRect();
    m.style.translate = `${r.left < 8 ? 8 - r.left : Math.min(0, sobra)}px`;
    if (r.top > b.top && r.bottom > innerHeight - 8 && b.top - r.height > 8) m.classList.add("arriba");
  }, [abierto]);
  const cerrar = () => { setAbierto(false); caja.current?.querySelector<HTMLElement>("button")?.focus(); };
  const teclas = (e: KeyboardEvent) => {
    if (!abierto) return;
    if (e.key === "Escape") { e.stopPropagation(); cerrar(); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const t = [...caja.current!.querySelectorAll<HTMLElement>("[role=menuitem]")], i = t.indexOf(document.activeElement as HTMLElement);
    t[(i + (e.key === "ArrowDown" ? 1 : -1) + t.length) % t.length].focus();
  };
  const van = acciones.filter(a => !!a);
  return van.length > 0 && <div className="mas" ref={caja} onKeyDown={teclas}>
    <button className={clase} aria-haspopup="menu" aria-expanded={abierto} aria-label={etiqueta} title={etiqueta} onClick={() => setAbierto(!abierto)}><Icono de="puntos" t={22} /></button>
    {abierto && <div className="menu" role="menu">{van.map(a => <button key={a.texto} role="menuitem" className={a.peligro ? "peligro" : undefined} onClick={() => { cerrar(); a.al(); }}><Icono de={a.icono} />{a.texto}</button>)}</div>}
  </div>;
}
