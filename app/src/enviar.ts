import { api, brindis, conectado, Dato, ErrorNijimiya, mensaje } from "./api";
import { irA } from "./App";
import { cola } from "./biblioteca";
import type { EstadoCola } from "./tipos";

/** Qué archivo se está copiando. Sigue aunque se cambie de pantalla. */
export interface Envio { hechos: number; total: number; nombre: string }
export const envio = new Dato<Envio | null>(null);
/** Lo que no se pudo agregar la última vez. Se queda a la vista: quien se va a ir necesita verlo. */
export const faltaron = new Dato("");
/** El estante donde se soltó. */
export interface Destino { autor?: string; historia?: string }
/** Un ZIP, o las imágenes sueltas de un manga. */
export interface Nuevo { nombre: string; archivos: File[] }
interface Pedido { nuevo: Nuevo; datos: Record<string, string>; veces: number; traducir?: object }

const fila: Pedido[] = [];
let total = 0, hechos = 0, ahora: Pedido | null = null;
const alVolver = () => new Promise<void>(listo => { const dejar = conectado.escuchar(() => { if (conectado.leer()) { dejar(); listo(); } }); if (conectado.leer()) { dejar(); listo(); } });

export const esZip = (f: File) => /\.(zip|cbz)$/i.test(f.name), esImagen = (f: File) => /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name);
const empezar = async (ajustes: object, sigue = false) => cola.poner(await api<EstadoCola>("/cola/empezar", { method: "POST", json: { ajustes, sigue } }));

interface Llegada { repetido: boolean; id?: string; borrador?: boolean }
function mandar({ nuevo: { nombre, archivos }, datos }: Pedido) {
  if (esZip(archivos[0])) return api<Llegada>(`/cola?${new URLSearchParams({ ...datos, nombre, borrador: "true" })}`, { method: "POST", body: archivos[0] });
  const f = new FormData();
  f.append("nombre", nombre);
  for (const a of archivos) f.append("archivos", a);
  return api<Llegada>(`/cola/imagenes?${new URLSearchParams(datos)}`, { method: "POST", body: f });
}

/** Copia los mangas uno por uno, en orden: así cien archivos no llenan la memoria. */
export async function agregar(nuevos: Nuevo[], destino?: Destino) {
  const lote = String(Date.now() / 1000), dice = (p: Pedido) => p.nuevo.nombre || p.nuevo.archivos[0].name;
  const orden = [...nuevos].sort((a, b) => a.nombre.localeCompare(b.nombre, undefined, { numeric: true, sensitivity: "base" }));
  fila.push(...orden.map((nuevo, i) => ({ nuevo, veces: 0, datos: { ...destino, lote, i: String(i) } })));
  total += orden.length;
  if (ahora) return;
  faltaron.poner("");
  const repetidos: Llegada[] = [];
  while (ahora = fila.shift() ?? null) {
    const p: Pedido = ahora;
    envio.poner({ hechos, total, nombre: dice(p) });
    try {
      const r = await mandar(p);
      if (r.repetido) repetidos.push(r);
      if (p.traducir) await empezar(p.traducir, true);      // ya se había pulsado «Traducir»
    } catch (e) {
      if (e instanceof ErrorNijimiya && e.apagado) { fila.unshift(p); await alVolver(); continue; }
      if (e instanceof ErrorNijimiya && e.codigo === 507) { faltaron.poner(`${mensaje(e)} Quedaron fuera ${fila.length + 1}, desde «${dice(p)}».`); fila.length = 0; break; }
      if (!p.veces++) { fila.unshift(p); continue; }
      faltaron.poner(faltaron.leer() ? `${faltaron.leer()}, «${dice(p)}»` : `No pude agregar «${dice(p)}»`);
    }
    hechos++;
  }
  const uno = total === 1 && repetidos[0];
  total = hechos = 0;
  ahora = null;
  envio.poner(null);
  if (uno && uno.borrador) brindis("Este manga ya está en la lista.");
  else if (uno) brindis("Este manga ya lo tenías.", "Verlo", () => irA(cola.leer()?.mangas.some(m => m.id === uno.id && !m.abierta) ? "cola" : uno.id!));
  else if (repetidos.length) brindis(repetidos.length === 1 ? "1 ya lo tenías: no lo agregué otra vez." : `${repetidos.length} ya los tenías: no los agregué otra vez.`);
}

/** Lo agregado entra a la cola; lo que todavía se está copiando, en cuanto llegue. */
export function traducir(ajustes: object) {
  for (const p of ahora ? [ahora, ...fila] : fila) p.traducir = ajustes;
  return empezar(ajustes);
}

/** Archivos soltados en la ventana, también los que vienen dentro de carpetas. Cada carpeta con imágenes es un manga. */
const carpetaDe = new WeakMap<File, string>();
export async function soltados(d: DataTransfer): Promise<File[]> {
  const sacar = async (e: FileSystemEntry): Promise<File[]> => {
    if (e.isFile) {
      const f = await new Promise<File>((si, no) => (e as FileSystemFileEntry).file(si, no));
      carpetaDe.set(f, e.fullPath.split("/").slice(1, -1).join(" "));
      return [f];
    }
    const lector = (e as FileSystemDirectoryEntry).createReader(), dentro: FileSystemEntry[] = [];
    for (;;) {      // el navegador los entrega de cien en cien
      const tanda = await new Promise<FileSystemEntry[]>((si, no) => lector.readEntries(si, no));
      if (!tanda.length) break;
      dentro.push(...tanda);
    }
    return (await Promise.all(dentro.map(sacar))).flat();
  };
  return (await Promise.all([...d.items].map(i => i.webkitGetAsEntry()).filter(e => e !== null).map(sacar))).flat();
}

/** Reparte los archivos en mangas: cada ZIP es uno, y las imágenes sueltas de una misma carpeta, otro. */
export function enMangas(archivos: File[]): Nuevo[] {
  const sueltas = new Map<string, File[]>();
  for (const f of archivos.filter(esImagen)) { const c = carpetaDe.get(f) ?? ""; sueltas.set(c, [...sueltas.get(c) ?? [], f]); }
  return [...archivos.filter(esZip).map(f => ({ nombre: f.name, archivos: [f] })), ...[...sueltas].map(([nombre, archivos]) => ({ nombre, archivos }))];
}
