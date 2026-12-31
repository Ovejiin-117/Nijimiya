import { useSyncExternalStore } from "react";
import type { Obra } from "./tipos";

/** Un dato compartido entre componentes. */
export class Dato<T> {
  private oyentes = new Set<() => void>();
  constructor(private valor: T) {}
  leer = () => this.valor;
  poner = (v: T) => { if (v !== this.valor) { this.valor = v; this.oyentes.forEach(f => f()); } };
  escuchar = (f: () => void) => { this.oyentes.add(f); return () => { this.oyentes.delete(f); }; };
}
export const usar = <T,>(d: Dato<T>) => useSyncExternalStore(d.escuchar, d.leer);

export class ErrorNijimiya extends Error {
  constructor(mensaje: string, readonly apagado = false, readonly codigo = 0) { super(mensaje); }
}
export const conectado = new Dato(true);

interface Opciones { method?: "POST" | "PATCH" | "DELETE"; json?: unknown; body?: FormData | Blob }

export async function api<T = Obra>(ruta: string, { json, ...op }: Opciones = {}): Promise<T> {
  const pedido: RequestInit = json === undefined ? op : { ...op, body: JSON.stringify(json), headers: { "Content-Type": "application/json" } };
  let r: Response;
  try { r = await fetch("/api" + ruta, pedido); }
  catch {
    const vivo = await fetch("/api/estado").then(x => x.ok, () => false);
    if (!vivo) conectado.poner(false);
    throw new ErrorNijimiya(vivo ? "Se cortó el envío. Inténtalo de nuevo." : "Nijimiya está apagado.", !vivo);
  }
  if (!r.ok) throw new ErrorNijimiya((await r.json().catch(() => null))?.detail || "Algo falló. Inténtalo de nuevo.", false, r.status);
  return r.json();
}

/* Avisos cortos abajo de la pantalla */
export interface Aviso { texto: string; boton?: string; accion?: () => void }
export const aviso = new Dato<Aviso | null>(null);
let reloj = 0;
export function brindis(texto: string, boton?: string, accion?: () => void) {
  aviso.poner({ texto, boton, accion });
  clearTimeout(reloj);
  reloj = window.setTimeout(() => aviso.poner(null), boton ? 9000 : 4500);
}
export const mensaje = (e: unknown) => e instanceof Error ? e.message : String(e);
/** Si falla, lo avisa. Devuelve si salió bien: un «ya quedó» solo se dice cuando es cierto. */
export const intentar = async (f: () => Promise<unknown>) => { try { await f(); return true; } catch (e) { brindis(mensaje(e)); return false; } };

/* Pregunta antes de algo que no se puede deshacer */
export interface Pregunta { texto: string; boton: string; peligro: boolean; responder: (si: boolean) => void }
export const pregunta = new Dato<Pregunta | null>(null);
export const preguntar = (texto: string, boton: string, peligro = true) =>
  new Promise<boolean>(listo => pregunta.poner({ texto, boton, peligro, responder: si => { pregunta.poner(null); listo(si); } }));

export async function eliminar(o: { id: string; nombre: string; zip?: object }) {
  if (!await preguntar(`¿Eliminar «${o.nombre}» y sus traducciones?${o.zip ? " También se borra su ZIP de la carpeta «Mangas de Nijimiya»." : ""} No se puede deshacer.`, "Eliminar")) return false;
  await api("/obras/" + o.id, { method: "DELETE" });
  return true;
}

/* Correcciones hechas mientras Nijimiya estaba apagado: se guardan cuando vuelve */
let porGuardar: [string, object][] = [];
export async function guardarCambio<T>(ruta: string, json: object) {
  try { return await api<T>(ruta, { method: "PATCH", json }); }
  catch (e) { if (e instanceof ErrorNijimiya && e.apagado) porGuardar.push([ruta, json]); throw e; }
}
export async function guardarPendientes() {
  const cambios = porGuardar;
  porGuardar = [];
  for (const [ruta, json] of cambios) await guardarCambio(ruta, json).catch(() => {});
}
