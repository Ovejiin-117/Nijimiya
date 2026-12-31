import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./estilo.css";
import "./inicio.css";

/** Si algo falla al dibujar, se avisa y se puede volver a cargar: nunca una pantalla en blanco. */
class Red extends Component<{ children: ReactNode }, { mal: boolean }> {
  state = { mal: false };
  static getDerivedStateFromError() { return { mal: true }; }
  render() {
    if (!this.state.mal) return this.props.children;
    return <main className="roto" role="alert"><h1>Algo falló en la pantalla</h1><p>Tus mangas y tus correcciones están guardados.</p>
      <button className="boton fuerte" autoFocus onClick={() => location.reload()}>Volver a cargar</button></main>;
  }
}

createRoot(document.getElementById("raiz")!).render(<StrictMode><Red><App /></Red></StrictMode>);
