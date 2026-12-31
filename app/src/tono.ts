import { useEffect, useSyncExternalStore, type CSSProperties } from "react";
import { Dato } from "./api";

/* De qué color es la portada de cada manga: su lomo se pinta con él. Se mide una vez y se recuerda. */
type Tono = readonly [matiz: number, viveza: number, claridad: number];
const LUGAR = "nijimiya.lomos", MUCHOS = 3000;
const tonos = new Dato<Record<string, Tono>>((() => { try { return JSON.parse(localStorage.getItem(LUGAR) ?? "{}"); } catch { return {}; } })());
const pedidos = new Set<string>();

/** El matiz que más pesa en la imagen. Viveza 0: está en blanco y negro. */
function medir(img: HTMLImageElement): Tono {
  const lado = 40, c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  c.canvas.width = c.canvas.height = lado;
  c.drawImage(img, 0, 0, lado, lado);
  const d = c.getImageData(0, 0, lado, lado).data, cajas = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  let luz = 0;
  const lineal = (v: number) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  for (let i = 0; i < d.length; i += 4) {      // a OKLab: ahí los colores que se ven parecidos quedan juntos
    const r = lineal(d[i]), g = lineal(d[i + 1]), b = lineal(d[i + 2]);
    const l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
    const x = 1.978 * l - 2.4286 * m + .4506 * s, y = .026 * l + .7828 * m - .8087 * s, viveza = Math.hypot(x, y), claro = .2105 * l + .7936 * m - .0041 * s;
    luz += claro;
    if (viveza < .03) continue;
    const caja = cajas[Math.floor((Math.atan2(y, x) / Math.PI + 1) * 12) % 24];
    caja[0] += x; caja[1] += y; caja[2] += viveza; caja[3] += viveza * claro;
  }
  const mejor = cajas.map((_, i) => [0, 1, 23].map(k => cajas[(i + k) % 24]).reduce((a, k) => a.map((v, j) => v + k[j]))).reduce((a, b) => b[2] > a[2] ? b : a);
  const pesa = mejor[2] / (lado * lado);
  return pesa < .008 ? [0, 0, +(luz / lado / lado).toFixed(2)] : [Math.round(Math.atan2(mejor[1], mejor[0]) * 180 / Math.PI + 360) % 360, +Math.min(.15, .05 + pesa).toFixed(3), +(mejor[3] / mejor[2]).toFixed(2)];
}

function pedir(id: string) {
  if (pedidos.has(id)) return;
  pedidos.add(id);
  const img = new Image();
  img.onload = () => {
    const ya = tonos.leer(), nuevos = { ...(Object.keys(ya).length > MUCHOS ? {} : ya), [id]: medir(img) };
    try { localStorage.setItem(LUGAR, JSON.stringify(nuevos)); } catch { /* se mide otra vez la próxima */ }
    tonos.poner(nuevos);
  };
  img.onerror = () => pedidos.delete(id);
  img.src = `/api/obras/${id}/paginas/1/mini.jpg?l=1`;
}

/** El color del lomo de un libro, como variables de estilo: el de su portada, o uno que sale del nombre si está en blanco y negro. Los claros llevan letra negra y los demás blanca. */
export function useTono(id: string | undefined, nombre: string): CSSProperties {
  const t = useSyncExternalStore(tonos.escuchar, () => id ? tonos.leer()[id] : undefined);
  useEffect(() => { if (id && !t) pedir(id); }, [id, t]);
  const [matiz, viveza, claridad] = t?.[1] ? t : [[...nombre].reduce((s, l) => (s * 31 + l.codePointAt(0)!) % 360, 7), .07, .4], claro = claridad > .68;
  return { "--lomo": `oklch(${claro ? .82 : Math.max(.38, Math.min(.5, claridad))} ${viveza} ${matiz})`, "--lomo-t": claro ? "#17101a" : "#fff" } as CSSProperties;
}
