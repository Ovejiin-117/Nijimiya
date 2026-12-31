"""Una página de principio a fin."""
import re
import numpy as np
from . import borrado, deteccion, lectura


def analizar(img, idioma="auto", derecha_a_izquierda=True):
    """Imagen RGB -> (bloques como dict, página sin texto, mapa de burbujas)."""
    h, w = img.shape[:2]
    bl, letras = deteccion.detectar(img)
    bl = lectura.leer(img, bl, letras, idioma)
    bl = deteccion.ordenar(bl, derecha_a_izquierda, h, w)[:250]
    borrado.soltar(bl, letras, img)
    limpia = borrado.borrar(img, bl, letras)
    formas = np.zeros((h, w), np.uint8)
    dentro = [b.tam_original for b in bl if b.forma is not None]
    normal = float(np.median(dentro)) if dentro else w * 0.02
    dialogo = [b.alto for b in bl if b.forma is not None]
    dialogo = float(np.median(dialogo)) if dialogo else w * 0.0156
    res = []
    for i, b in enumerate(bl):
        if b.forma is not None:
            x0, y0, x1, y1 = b.burbuja
            z = formas[y0:y1, x0:x1]
            z[b.forma[y0:y1, x0:x1] & (z == 0)] = i + 1
        letrasutiles = re.sub(r"[\W_]", "", b.texto)
        kana = bool(re.fullmatch(r"[\u3040-\u30ffー]+", letrasutiles))
        grande = b.alto > 1.25 * dialogo or b.tam_original > 1.55 * normal
        palabras = [re.sub(r"\W", "", p).lower() for p in b.texto.split()]
        repite = 1 < len(palabras) <= 4 and len(set(palabras)) == 1      # KNOCK KNOCK, HA HA HA
        efecto = b.forma is None and (len(palabras) <= 2 and (
            (kana and len(letrasutiles) <= 7) or (grande and len(letrasutiles) <= 9)) or (grande and repite))
        res.append({
            "id": i, "caja": b.caja, "burbuja": b.burbuja if b.forma is not None else None, "en_burbuja": b.forma is not None,
            "tipo": "efecto" if efecto else "dialogo" if b.forma is not None else "suelto",
            "idioma": b.idioma, "texto": b.texto, "traduccion": "", "dudosa": False, "a_mano": False,
            "tam_original": round(b.tam_original, 1), "alto": round(b.alto, 1), "color": b.color, "orilla": b.orilla, "fondo": b.fondo, "liso": b.liso,
            "fuente": None, "escala": 1, "dx": 0, "dy": 0, "oculto": False,
        })
    return res, limpia, formas
