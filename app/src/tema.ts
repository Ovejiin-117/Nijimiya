import { Dato } from "./api";

/* Claro u oscuro, y el color de Nijimiya. Mientras la persona no elija, siempre es claro, aunque Windows esté en oscuro. */
export type Tema = "claro" | "oscuro";
export const COLORES = [["rosa", "Rosa"], ["rojo", "Rojo"], ["azul", "Azul"], ["verde", "Verde"], ["negro", "Sin color"]] as const;
const TEMA = "nijimiya.tema", COLOR = "nijimiya.color", raiz = document.documentElement;
// en el programa manda lo que recuerda la ventana, que ya abre así: también se elige al instalar. En el navegador, lo que recuerda la página
const cual = (): Tema => (window.nijimiya ? matchMedia("(prefers-color-scheme:dark)").matches : localStorage.getItem(TEMA) === "oscuro") ? "oscuro" : "claro";

export const tema = new Dato<Tema>(cual());
export const color = new Dato(localStorage.getItem(COLOR) ?? "rosa");
const pintar = () => { raiz.dataset.tema = tema.leer(); raiz.dataset.color = color.leer(); };
pintar(); tema.escuchar(pintar); color.escuchar(pintar);

export function ponerTema(t: Tema) {
  localStorage.setItem(TEMA, t);
  window.nijimiya?.tema(t);      // la ventana lo recuerda para abrir ya con ese color
  raiz.classList.add("cambia-tema");
  tema.poner(t);
  setTimeout(() => raiz.classList.remove("cambia-tema"), 350);
}
export function ponerColor(c: string) { localStorage.setItem(COLOR, c); color.poner(c); }
