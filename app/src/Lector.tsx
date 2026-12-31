import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { conectado, usar } from "./api";
import { irA, Logo, volver } from "./App";
import { catalogo, guardarLectura, lugarEn, obras, partesDe, traerSiFalta } from "./biblioteca";
import { mensajeEstado } from "./estados";
import { Icono, type NombreIcono } from "./Icono";
import { altoDe, Lomo } from "./Lomo";
import { tema } from "./tema";
import type { Hoja, Obra } from "./tipos";
import { Tapa } from "./Tomo";
import { useObra } from "./useObra";

type Modo = "pagina" | "dos" | "ancho";
const MODOS: [Modo, NombreIcono, string][] = [["pagina", "una", "Una página"], ["dos", "dos", "Dos páginas, como un tomo abierto"], ["ancho", "tira", "A lo ancho, hacia abajo"]];
const FONDOS = ["negro", "gris", "blanco"] as const;
const larga = (h: Hoja) => h.alto > h.ancho * 2.1;      // tiras verticales, como los webtoons
const sola = (h: Hoja) => h.ancho > h.alto || larga(h);      // un dibujo que ya ocupa las dos páginas
const dibujo = (id: string, h: Hoja) => `/api/obras/${id}/paginas/${h.n}/${h.estado === "lista" ? `final.png?v=${h.version}` : "original.png?v=0"}`;
const recordado = <T extends string>(nombre: string, valen: readonly T[]) => valen.find(v => v === localStorage.getItem(`nijimiya.${nombre}`));

/** Qué páginas se ven a la vez. En un tomo abierto la portada va sola; corrida: este empieza sin portada. */
function juntar(hojas: Hoja[], modo: Modo, corrida: boolean): Hoja[][] {
  if (modo !== "dos") return hojas.map(h => [h]);
  const r: Hoja[][] = [];
  for (let i = 0; i < hojas.length; i++) {
    const b = hojas[i + 1];
    if ((i || corrida) && b && !sola(hojas[i]) && !sola(b)) r.push([hojas[i++], b]); else r.push([hojas[i]]);
  }
  return r;
}

/** Pantalla para leer un manga ya traducido. */
export function Lector({ id, inicial, vuelta, avisos }: { id: string; inicial: number; vuelta: number; avisos: ReactNode }) {
  const { obra } = useObra(id, vuelta);
  useEffect(traerSiFalta, [vuelta]);
  return obra ? <Lectura obra={obra} inicial={inicial} avisos={avisos} /> : <><header className="barra"><Logo /></header>{avisos}</>;
}

function Lectura({ obra, inicial, avisos }: { obra: Obra; inicial: number; avisos: ReactNode }) {
  const { id, hojas, paginas: total } = obra, manga = obra.ajustes.derecha_a_izquierda;
  // la página total + 1 es el final del capítulo
  const [pagina, setPagina] = useState(() => Math.min(total, inicial || (obra.leida && obra.leida < total ? obra.leida : 1)));
  const [modo, setModo] = useState<Modo>(() => hojas.filter(larga).length > total / 2 ? "ancho" : recordado("modo", MODOS.map(m => m[0])) ?? "pagina");
  const [fondo, setFondo] = useState(() => recordado("fondo", FONDOS) ?? (tema.leer() === "claro" ? "blanco" : "negro")), [corrida, setCorrida] = useState(() => localStorage.getItem(`nijimiya.corrida.${id}`) === "si");
  const pliegos = useMemo(() => juntar(hojas, modo, corrida), [hojas, modo, corrida]), pliego = pliegos.find(p => p.some(h => h.n === pagina)), ultima = pliego?.at(-1)!.n ?? total;
  const marco = useRef<HTMLDivElement>(null), aqui = useRef(pagina), lugar = useRef(0), medida = useRef(0);      // lugar: qué tan abajo va dentro de la página
  const quieto = useQuieto(), [llena, alternarLlena] = usePantallaCompleta(), vivo = usar(conectado), ritmo = useRitmo(ultima);
  useGuardarPagina(id, ultima, total === 1 ? 0 : undefined);

  const poner = useCallback((n: number) => { aqui.current = n; setPagina(n); }, []);
  const bajarA = useCallback((n: number, parte = 0) => {
    const m = marco.current!, h = m.querySelector<HTMLElement>(`[data-n="${n}"]`);
    if (h) m.scrollTop = h.offsetTop + h.offsetHeight * parte;
  }, []);
  const ir = useCallback((n: number) => {
    const m = Math.max(1, Math.min(total + 1, n));
    poner(m);
    lugar.current = 0;
    if (modo === "ancho") bajarA(m);
  }, [total, modo, poner, bajarA]);
  const pasar = useCallback((d: 1 | -1) => {
    const i = pliegos.findIndex(p => p.some(h => h.n === aqui.current)), va = pliegos[(i < 0 ? pliegos.length : i) + d];
    ir(va ? va[0].n : d > 0 ? total + 1 : 1);
  }, [pliegos, ir, total]);

  // a lo ancho: se sabe en qué página va por lo que hay en pantalla, y no se pierde el lugar al cambiar el tamaño de la ventana
  const alBajar = () => {
    if (modo !== "ancho") return;
    const m = marco.current!, linea = m.scrollTop + m.clientHeight * .4;
    if (m.clientWidth !== medida.current) return;      // la ventana está cambiando de tamaño: primero se vuelve al lugar
    const partes = [...m.querySelectorAll<HTMLElement>("[data-n]")];
    const h = m.scrollTop + m.clientHeight >= m.scrollHeight - 3 ? partes.at(-1)! : partes.findLast(x => x.offsetTop <= linea) ?? partes[0];
    lugar.current = (m.scrollTop - h.offsetTop) / h.offsetHeight;
    const n = Number(h.dataset.n);
    if (n !== aqui.current) poner(n);
  };
  useLayoutEffect(() => {
    marco.current!.focus({ preventScroll: true });
    if (modo !== "ancho") return;
    lugar.current = 0;
    bajarA(aqui.current);
    medida.current = marco.current!.clientWidth;
    const o = new ResizeObserver(() => {
      const w = marco.current!.clientWidth;
      if (w !== medida.current) { medida.current = w; bajarA(aqui.current, lugar.current); }
    });
    o.observe(marco.current!);
    return () => o.disconnect();
  }, [modo, bajarA]);

  useEffect(() => {      // las páginas vecinas se cargan antes, para que el cambio sea inmediato
    if (modo === "ancho") return;
    const i = pliegos.findIndex(p => p.some(h => h.n === pagina));
    for (const h of [pliegos[i + 1], pliegos[i + 2], pliegos[i - 1]].flatMap(p => p ?? [])) new Image().src = dibujo(id, h);
  }, [id, pliegos, pagina, modo]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const en = e.target as Element;
      if (e.ctrlKey || e.altKey || e.metaKey || en.closest("input,dialog") || (en.closest("button,a") && (e.key === " " || e.key === "Enter"))) return;
      const hacer: Record<string, () => void> = {
        ArrowLeft: () => pasar(manga ? 1 : -1), ArrowRight: () => pasar(manga ? -1 : 1),
        Home: () => ir(1), End: () => ir(total), f: alternarLlena, F11: alternarLlena, Escape: () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else volver(); },
      };
      if (modo !== "ancho") {
        hacer[" "] = hacer.ArrowDown = hacer.PageDown = () => pasar(1);
        hacer.ArrowUp = hacer.PageUp = () => pasar(-1);
      }
      const f = hacer[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (f) { e.preventDefault(); f(); }
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [ir, pasar, manga, modo, total, alternarLlena]);

  const alTeclado = () => marco.current?.focus({ preventScroll: true });      // tras un clic, las flechas siguen sirviendo
  const cambiarModo = (m: Modo) => { localStorage.setItem("nijimiya.modo", m); if (aqui.current > total) poner(total); setModo(m); };
  const cambiarFondo = (f: typeof FONDOS[number]) => { localStorage.setItem("nijimiya.fondo", f); setFondo(f); };
  const correr = () => { localStorage.setItem(`nijimiya.corrida.${id}`, corrida ? "no" : "si"); setCorrida(!corrida); };
  const nadaAntes = pagina <= total && pliego === pliegos[0], nadaDespues = pagina > total;
  const lado = (d: 1 | -1, cual: "izq" | "der") => <button className={`lado ${cual}`} tabIndex={-1} aria-label={d > 0 ? "Página siguiente" : "Página anterior"} disabled={d > 0 ? nadaDespues : nadaAntes} onClick={() => { pasar(d); alTeclado(); }}><span><Icono de={cual === "izq" ? "ant" : "sig"} t={26} /></span></button>;

  const minutos = Math.round((total - ultima) * ritmo / 60), fin = <Fin id={id} nombre={obra.nombre} n={total + 1} otraVez={() => { ir(1); alTeclado(); }} />;
  const cual = pagina > total ? "Fin" : pliego!.length > 1 ? `Páginas ${pagina === ultima ? ultima - 1 : pagina} y ${ultima} de ${total}` : `Página ${pagina} de ${total}`;
  // el canto del libro: de un lado lo que llevas y del otro lo que falta
  const grueso = Math.min(34, 6 + total * .3), llevas = 3 + grueso * Math.min(1, ultima / total), quedan = 3 + grueso * (1 - Math.min(1, ultima / total)), cantos = manga ? [quedan, llevas] : [llevas, quedan];

  return <main className={`lector ${modo}${pagina > total && modo !== "ancho" ? " en-fin" : ` fondo-${fondo}`}${quieto ? " quieto" : ""}${llena ? " llena" : ""}`}>
    <div className="lector-marco" ref={marco} tabIndex={-1} onScroll={alBajar} aria-label="Página">
      {modo === "ancho"
        ? <>{hojas.map(h => <div key={h.n} className={larga(h) ? "lector-hoja tira" : "lector-hoja"} data-n={h.n} style={{ aspectRatio: `${h.ancho}/${h.alto}` }}>
            <img src={dibujo(id, h)} alt={`Página ${h.n}`} loading="lazy" draggable={false} /><Pendiente obra={obra} h={h} /></div>)}{fin}</>
        : pliego ? <><div className="lector-pliego"><div className="libro" style={{ "--r": pliego.reduce((s, h) => s + h.ancho / h.alto, 0), "--cantos": `${cantos[0] + cantos[1]}px` }}>
              <i className="canto izq" style={{ width: cantos[0] }} />
              <div className={`hojas de-${pliego.length}`} dir={manga ? "rtl" : "ltr"}>{pliego.map(h => <div key={h.n} style={{ "--p": h.ancho / h.alto }}><img src={dibujo(id, h)} alt={`Página ${h.n}`} decoding="sync" draggable={false} /><Pendiente obra={obra} h={h} /></div>)}</div>
              <i className="canto der" style={{ width: cantos[1] }} /></div></div>
            {lado(manga ? 1 : -1, "izq")}{lado(manga ? -1 : 1, "der")}</>
        : fin}
    </div>
    <footer className="lector-pie" onClick={e => { if (!(e.target as Element).closest("input")) alTeclado(); }}>
      <div className="lector-marcas" dir={manga ? "rtl" : "ltr"} style={{ gap: total > 160 ? 0 : total > 70 ? 1 : 3 }}>
        {hojas.map(h => <i key={h.n} className={pliego?.includes(h) ? "aqui" : h.n <= ultima ? "leida" : undefined} />)}
        <input type="range" min={1} max={total} value={Math.min(pagina, total)} aria-label="Ir a la página" onChange={e => ir(Number(e.target.value))} onPointerUp={alTeclado} /></div>
      <button className="medio" onClick={volver}><Icono de="ant" />Al librero</button>
      <b title={obra.nombre}>{obra.nombre}</b>
      <span className="lector-donde">{cual}{ultima === total ? "" : minutos < 2 ? ", queda cerca de 1 minuto" : `, quedan unos ${minutos} minutos`}</span>
      <div className="lector-botones">
        <div role="radiogroup" aria-label="Cómo se ven las páginas">{MODOS.map(([k, i, t]) => <button key={k} className="cuadro" role="radio" aria-checked={modo === k} aria-label={t} title={t} onClick={() => cambiarModo(k)}><Icono de={i} t={21} /></button>)}</div>
        {modo === "dos" && total > 2 && <button className="cuadro" aria-pressed={corrida} aria-label="Cambiar qué páginas van juntas" title="Si un dibujo doble queda partido, cambia qué páginas van juntas" onClick={correr}><Icono de="corre" t={21} /></button>}
        <div role="radiogroup" aria-label="Color de fondo">{FONDOS.map(f => <button key={f} className="cuadro" role="radio" aria-checked={fondo === f} aria-label={`Fondo ${f}`} title={`Fondo ${f}`} onClick={() => cambiarFondo(f)}><i className={`fondo-${f}`} /></button>)}</div>
        <button className="cuadro" aria-label="Corregir los textos" title="Corregir los textos" onClick={() => irA(`${id}/${Math.min(pagina, total)}`)}><Icono de="lapiz" t={21} /></button>
        <button className="cuadro" aria-pressed={llena} aria-label={llena ? "Salir de pantalla completa" : "Pantalla completa"} title={llena ? "Salir de pantalla completa (Esc)" : "Pantalla completa (F)"} onClick={alternarLlena}><Icono de={llena ? "chica" : "llena"} t={21} /></button>
      </div>
    </footer>
    {!vivo && <div className="lector-avisos">{avisos}</div>}
  </main>;
}

/** Al terminar, el libro vuelve a su estante y el que sigue queda a la mano. */
function Fin({ id, nombre, n, otraVez }: { id: string; nombre: string; n: number; otraVez: () => void }) {
  usar(obras); usar(catalogo);
  const l = lugarEn(id), sigue = l?.sigue, numero = sigue && partesDe(sigue.nombre).numero, guia = l?.serie.mangas[0];
  return <div className="lector-fin" data-n={n}>
    <div className="fin-estante">
      {l && <div className="fin-lomos" aria-hidden="true">{[...l.antes, l.o].map(o => <Lomo key={o.id} o={o} titulo={l.serie.nombre} guia={guia!} ancho={74} alto={altoDe(l.serie.nombre, 380) + (o === l.o ? 22 : 0)} marcado={o === l.o} />)}</div>}
      <div className="fin-texto"><h2>Fin</h2><p>Terminaste «{nombre}». Ya está de vuelta en su estante{sigue && ", y el que sigue te espera aquí"}.</p>
        {sigue && <a className="grande vivo" href={`#${sigue.id}/leer`}><Icono de="libro" /><span>Seguir con {numero ? `el volumen ${numero}` : `«${sigue.nombre}»`}</span></a>}
        <div className="fila"><button className="grande" onClick={otraVez}>Leer otra vez</button><button className={sigue ? "grande" : "grande vivo"} onClick={volver}>Volver a tus mangas</button></div></div>
      {sigue && <Tapa o={sigue} ancho={290} />}
    </div>
    <div className="tabla" aria-hidden="true" />
  </div>;
}

function Pendiente({ obra, h }: { obra: Obra; h: Hoja }) {
  if (h.estado === "lista") return null;
  return <p className="lector-pendiente" role="status" dir="ltr">{h.estado === "error" ? "Esta página no se pudo traducir." : `Sin traducir todavía. ${mensajeEstado(obra, h)}`}</p>;
}

/** Los segundos que tardas en cada página, para decir cuánto falta. */
function useRitmo(n: number) {
  const [ritmo, setRitmo] = useState(() => Number(localStorage.getItem("nijimiya.ritmo")) || 15), antes = useRef({ n, t: Date.now() });
  useEffect(() => {
    const a = antes.current, van = n - a.n, s = (Date.now() - a.t) / 1000 / van;
    if (!van) return;
    antes.current = { n, t: Date.now() };
    if (van > 0 && van <= 2 && s > 2 && s < 90) setRitmo(r => { const nuevo = r * .85 + s * .15; localStorage.setItem("nijimiya.ritmo", nuevo.toFixed(1)); return nuevo; });
  }, [n]);
  return ritmo;
}

/** Los controles se apagan cuando el mouse lleva un rato sin moverse. */
function useQuieto() {
  const [quieto, setQuieto] = useState(false);
  useEffect(() => {
    let reloj = 0, x = -1, y = -1;
    const despertar = () => { setQuieto(false); clearTimeout(reloj); reloj = window.setTimeout(() => setQuieto(true), 2600); };
    const mover = (e: PointerEvent) => {      // al bajar la página el navegador avisa de movimientos aunque el mouse siga en el mismo punto
      if (e.type === "pointerdown" || (x >= 0 && (e.screenX !== x || e.screenY !== y))) despertar();
      x = e.screenX; y = e.screenY;
    };
    despertar();
    addEventListener("pointermove", mover); addEventListener("pointerdown", mover);
    return () => { clearTimeout(reloj); removeEventListener("pointermove", mover); removeEventListener("pointerdown", mover); };
  }, []);
  return quieto;
}

function usePantallaCompleta() {
  const [llena, setLlena] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setLlena(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => { document.removeEventListener("fullscreenchange", f); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, []);
  const alternar = useCallback(() => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); }, []);
  return [llena, alternar] as const;
}

/** Recuerda la página en la que vas. Abrir un manga sin avanzar no cambia nada, salvo que solo tenga una página: verla es leerlo. */
function useGuardarPagina(id: string, n: number, empieza = n) {
  const guardada = useRef(empieza), ultima = useRef(n);
  const enviar = useCallback(() => {
    if (guardada.current === ultima.current) return;
    const antes = guardada.current;
    guardada.current = ultima.current;
    guardarLectura(id, ultima.current).catch(() => { guardada.current = antes; });
  }, [id]);
  useEffect(() => { ultima.current = n; const r = setTimeout(enviar, 400); return () => clearTimeout(r); }, [n, enviar]);
  useEffect(() => { addEventListener("pagehide", enviar); return () => { removeEventListener("pagehide", enviar); enviar(); }; }, [enviar]);
}
