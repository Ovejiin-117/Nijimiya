import type { ReactNode } from "react";
import { Icono, type NombreIcono } from "./Icono";
import type { Destino } from "./enviar";
import type { Recibir } from "./recibir";

/** Un espacio vacío del librero, con la forma de lo que va ahí. Se puede pulsar o soltar encima. para: el autor o la historia de ese estante. */
export function Hueco({ r, para, icono = "mas", titulo, children, clase = "", t = 30 }: { r: Recibir; para?: Destino; icono?: NombreIcono; titulo: ReactNode; children?: ReactNode; clase?: string; t?: number }) {
  return <button className={`hueco-libro ${clase}`} data-suelta="" data-autor={para?.autor} data-historia={para?.historia} onClick={() => r.elegir(para)}><Icono de={icono} t={t} /><b>{titulo}</b>{children}</button>;
}
