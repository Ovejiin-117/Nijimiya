import { useState, type DragEvent } from "react";

/* Mover cosas con el mouse dentro de Nijimiya: una etiqueta a otra sección, un manga a otro autor, el orden de la cola. */
type Que = "etiqueta" | "manga" | "cola";
let llevo: { que: Que; id: string } | null = null;
export const arrastra = (que: Que, id: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => { e.stopPropagation(); llevo = { que, id }; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); },
  onDragEnd: () => { llevo = null; },
});
/** Un lugar donde se puede soltar. encima: lo que se arrastra está justo ahí. */
export function useDestino(que: Que, al: (id: string) => void) {
  const [encima, setEncima] = useState(false), es = () => llevo?.que === que;
  return [encima, {
    onDragOver: (e: DragEvent) => { if (es()) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setEncima(true); } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false); },
    onDrop: (e: DragEvent) => { setEncima(false); if (es()) { e.preventDefault(); const { id } = llevo!; llevo = null; al(id); } },
  }] as const;
}
