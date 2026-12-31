import type { ReactNode } from "react";
import type { Puesta } from "./biblioteca";

const COLOR = { "♀": " f", "♂": " m", "": "" };
interface Props { p: Puesta; clase?: string; al: () => void; titulo?: string; marcada?: boolean | "mixed"; decir?: string; children?: ReactNode }
/** Una etiqueta que se puede pulsar. Las femeninas y las masculinas se distinguen por el color y por su signo. */
export function Chip({ p, clase = "", al, titulo, marcada, decir, children }: Props) {
  return <button type="button" className={`chip${COLOR[p.signo]}${clase && " " + clase}`} title={titulo} aria-pressed={marcada} aria-label={decir ?? (p.signo ? decirla(p) : undefined)} onClick={al}>{p.texto}{p.signo && <em>{p.signo}</em>}{children}</button>;
}
export const decirla = (p: Puesta) => p.signo ? `${p.texto}, ${p.signo === "♂" ? "masculino" : "femenino"}` : p.texto;
