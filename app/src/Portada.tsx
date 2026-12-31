import { memo } from "react";

/** Una portada. Mientras el manga se traduce está en gris, y se va pintando desde abajo. parte: cuánto va, de 0 a 1. */
export const Portada = memo(function Portada({ src, parte = 1 }: { src: string; parte?: number }) {
  const p = parte * 100;
  return <span className={parte < 1 ? "pintada gris" : "pintada"}>
    <img src={src} alt="" loading="lazy" draggable={false} />
    {parte > 0 && parte < 1 && <img src={src} alt="" draggable={false} style={{ clipPath: `polygon(0 ${94 - p}%, 100% ${106 - p}%, 100% 100%, 0 100%)` }} />}
  </span>;
});
export const Barra = ({ parte }: { parte: number }) => <i className="barrita" aria-hidden="true"><i style={{ width: `${parte * 100}%` }} /></i>;
