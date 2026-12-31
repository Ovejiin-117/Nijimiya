import { usar, Dato } from "./api";

/** Listas de opciones que comparten la pantalla de inicio y los ajustes de cada manga. */
type Opcion = readonly [valor: string, texto: string];
const LISTAS = {
  idioma: ["Idioma original", [["auto", "Detectar solo"], ["ja", "Japonés"], ["en", "Inglés"]]],
  variante: ["Traducir a", [["latino", "Español latino"], ["mexico", "Español de México"], ["espana", "Español de España"]]],
  derecha_a_izquierda: ["Se lee de", [["1", "Derecha a izquierda"], ["0", "Izquierda a derecha"]]],
  efectos: ["Onomatopeyas", [["1", "Traducir"], ["0", "Dejar las originales"]]],
  mayusculas: ["Mayúsculas", [["1", "Todo en mayúsculas"], ["0", "Normal"]]],
} as const satisfies Record<string, readonly [string, readonly Opcion[]]>;
export type NombreOpcion = keyof typeof LISTAS;

export function Opcion({ nombre, valor }: { nombre: NombreOpcion; valor?: string | boolean }) {
  const [titulo, opciones] = LISTAS[nombre];
  return <label>{titulo}
    <select name={nombre} defaultValue={typeof valor === "boolean" ? String(+valor) : valor}>
      {opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select></label>;
}

/** "1" y "0" son sí y no. */
const valor = (v: string) => v === "1" || (v === "0" ? false : v);
/** Lee las listas de un formulario. */
export function leerOpciones(f: HTMLFormElement) {
  const r: Record<string, string | boolean> = {};
  for (const s of f.querySelectorAll("select")) r[s.name] = valor(s.value);
  return r;
}

/* Cómo se traduce lo que se suelte. Se recuerda de una vez a otra. */
const FRASE = {
  idioma: [["auto", "el idioma que detecte"], ["ja", "japonés"], ["en", "inglés"]],
  variante: [["latino", "español latino"], ["mexico", "español de México"], ["espana", "español de España"]],
  derecha_a_izquierda: [["1", "derecha a izquierda"], ["0", "izquierda a derecha"]],
  efectos: [["1", "traducen"], ["0", "dejan igual"]],
} as const satisfies Record<string, readonly Opcion[]>;
type EnFrase = keyof typeof FRASE;
const elegidas = new Dato<Partial<Record<EnFrase, string>>>((() => { try { return JSON.parse(localStorage.getItem("nijimiya.opciones") ?? "{}"); } catch { return {}; } })());
const cual = (n: EnFrase, e = elegidas.leer()) => FRASE[n].some(([v]) => v === e[n]) ? e[n]! : FRASE[n][0][0];
export const ajustesElegidos = () => Object.fromEntries((Object.keys(FRASE) as EnFrase[]).map(n => [n, valor(cual(n))]));

function Lista({ n }: { n: EnFrase }) {
  const e = usar(elegidas);
  return <select id={`op-${n}`} aria-label={LISTAS[n][0]} value={cual(n, e)} onChange={x => { const v = { ...e, [n]: x.target.value }; localStorage.setItem("nijimiya.opciones", JSON.stringify(v)); elegidas.poner(v); }}>
    {FRASE[n].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
  </select>;
}
const DICE: [EnFrase, string][] = [["idioma", "Están en"], ["variante", "Pásalos a"], ["derecha_a_izquierda", "Se leen de"], ["efectos", "Los ¡PUM! y ¡ZAS! se"]];
export const ComoLosQuieres = () => <><h2>Cómo los quieres</h2>{DICE.map(([n, t]) => <label key={n} title={n === "efectos" ? "Las onomatopeyas" : undefined}>{t}<Lista n={n} /></label>)}</>;
