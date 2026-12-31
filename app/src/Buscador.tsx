import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { usar } from "./api";
import { irA } from "./App";
import { catalogo, CLASES, leerClave, llano, useConteo, type Contada } from "./biblioteca";
import { decirla } from "./Chip";
import { buscarCon, filtrar, filtro, leerPedido, verTodo } from "./filtro";
import { Icono } from "./Icono";

const CUANTAS = 9;

/** El buscador de arriba: filtra por nombre mientras se escribe y propone etiquetas, autores e historias. dentro: el autor del estante que se está viendo. */
export function Buscador({ fuera, dentro }: { fuera: boolean; dentro?: string }) {
  const { texto, con, sin } = usar(filtro), c = usar(catalogo), conteo = useConteo(), id = useId();
  const [abierto, setAbierto] = useState(false), [marcada, setMarcada] = useState(-1);
  const pedido = leerPedido(texto), b = llano(pedido.busca), antes = llano(pedido.antes).replace(/^series?$/, "historia");
  const propuestas = useMemo(() => {
    if (!b && !antes) return [];
    return conteo.filter(x => !con.includes(x.p.clave) && !sin.includes(x.p.clave) && (!antes || llano(CLASES[x.p.etiqueta.clase].una) === antes || llano(CLASES[x.p.etiqueta.clase].varias) === antes) && llano(x.p.texto).includes(b))
      .sort((x, y) => +llano(y.p.texto).startsWith(b) - +llano(x.p.texto).startsWith(b) || y.cuantos - x.cuantos).slice(0, CUANTAS);
  }, [conteo, c, b, antes, con, sin]);
  const ver = abierto && propuestas.length > 0;

  const elegir = (x: Contada) => {
    filtrar({ texto: "" }); setMarcada(-1); setAbierto(false);
    const { clase } = x.p.etiqueta;
    if ((clase === "autor" || clase === "serie") && !pedido.sin && !con.length && !sin.length) return verTodo(x.p.clave);      // sin nada más que buscar, basta con abrir su estante
    if (dentro && leerClave(c, dentro)) buscarCon(dentro);      // dentro de un autor se busca entre lo suyo
    buscarCon(x.p.clave, pedido.sin);
    if (fuera) irA("");
  };
  const teclas = (e: KeyboardEvent) => {
    if (e.key === "Escape" && ver) { e.preventDefault(); setAbierto(false); }
    if (e.key === "Enter") {
      const x = propuestas[marcada] ?? (pedido.sin || antes ? propuestas[0] : undefined);
      if (x) elegir(x); else { setAbierto(false); if (fuera && texto) irA(""); }
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && propuestas.length) {
      e.preventDefault(); setAbierto(true);
      setMarcada(m => e.key === "ArrowDown" ? (m + 1) % propuestas.length : (m <= 0 ? propuestas.length : m) - 1);
    }
  };
  return <div className="buscador-caja" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setAbierto(false); }}>
    <label className="buscador"><Icono de="lupa" /><input type="search" value={texto} placeholder="Buscar" aria-label="Buscar por nombre, autor, historia o etiqueta" autoComplete="off" spellCheck={false}
      role="combobox" aria-expanded={ver} aria-controls={id} aria-autocomplete="list" aria-activedescendant={ver && marcada >= 0 ? `${id}-${marcada}` : undefined}
      onFocus={() => setAbierto(true)} onKeyDown={teclas} onChange={e => { filtrar({ texto: e.target.value }); setMarcada(-1); setAbierto(true); }} /></label>
    {ver && <div className="propuestas" onPointerDown={e => e.preventDefault()}>
      <ul id={id} role="listbox" aria-label="Sugerencias">{propuestas.map((x, i) => { const { p, cuantos } = x; return (
        <li key={p.clave} id={`${id}-${i}`} role="option" aria-selected={i === marcada} aria-label={`${pedido.sin ? "Sin " : ""}${decirla(p)}, ${CLASES[p.etiqueta.clase].una.toLowerCase()}, ${cuantos}`} onClick={() => elegir(x)}>
          <b className={p.signo === "♀" ? "f" : p.signo ? "m" : ""}>{pedido.sin && "Sin "}{p.texto}{p.signo && <em>{p.signo}</em>}</b><span>{CLASES[p.etiqueta.clase].una}</span><small>{cuantos}</small></li>); })}</ul>
      <p>{pedido.sin ? "Se quitarán los mangas que la tengan." : <>Para excluir, escribe un guion antes: <b>-{(propuestas[0].p.texto.split(" ")[0]).toLowerCase()}</b></>}</p>
    </div>}
  </div>;
}
