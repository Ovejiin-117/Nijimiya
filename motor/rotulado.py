"""Escribe la traducción dentro de las burbujas, siguiendo su forma, como lo haría un rotulista."""
import os
import re
import unicodedata
from functools import lru_cache
from itertools import groupby
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from . import nucleo
from .config import FUENTES

TIPOS = {
    "balsamiq": ("BalsamiqSans-Bold.ttf", "Balsamiq"),
    "comicneue": ("ComicNeue-Bold.ttf", "Comic Neue"),
    "comicrelief": ("ComicRelief-Bold.ttf", "Comic Relief"),
    "manuscrita": ("PatrickHand-Regular.ttf", "Manuscrita"),
    "bangers": ("Bangers-Regular.ttf", "Bangers (gritos)"),
    "sigmar": ("SigmarOne-Regular.ttf", "Sigmar (impacto)"),
}
INTERLINEA = 1.06
PESO = {"comicneue": 0.017, "manuscrita": 0.012}
ANGOSTAS = {"bangers": 1.22, "manuscrita": 1.12}   # letras angostas: más grandes para que se lean igual
# ♥ ♪ ★ casi nunca vienen en las letras de cómic: se toman de la letra de símbolos de Windows
SIMBOLOS = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts" / "seguisym.ttf"
SS = 3   # se dibuja al triple y se reduce: bordes limpios


@lru_cache(maxsize=400)
def _fuente(nombre, tam):
    return ImageFont.truetype(str(FUENTES / TIPOS.get(nombre, TIPOS["comicneue"])[0]), tam)


@lru_cache(maxsize=4000)
def _tiene(nombre, c):
    f = _fuente(nombre, 40)
    return c.isspace() or bytes(f.getmask(c)) != bytes(f.getmask("\uffff"))


@lru_cache(maxsize=100)
def _simbolo(tam):
    return ImageFont.truetype(str(SIMBOLOS), tam)


@lru_cache(maxsize=4000)
def _es_simbolo(c):
    if unicodedata.category(c) not in ("So", "Sm") or not SIMBOLOS.exists():
        return False
    f = _simbolo(40)
    return bytes(f.getmask(c)) != bytes(f.getmask("\uffff"))


def _tramos(nombre, texto):
    """Parte el texto en trozos: (trozo, si va con la letra de símbolos)."""
    return [("".join(g), ajeno) for ajeno, g in groupby(texto, lambda c: not _tiene(nombre, c) and _es_simbolo(c))]


def _de_simbolo(nombre, tam):
    """La letra de símbolos, del tamaño que les toca junto a esta letra."""
    return _simbolo(max(1, round(tam * _metricas(nombre)[0] * 1.55)))


def _largo(nombre, tam, texto):
    return sum((_de_simbolo(nombre, tam) if ajeno else _fuente(nombre, tam)).getlength(t) for t, ajeno in _tramos(nombre, texto))


def _escribir(d, p, texto, nombre, tam, **como):
    """Como ImageDraw.text, con los símbolos centrados a la altura de las mayúsculas."""
    x, y = p
    mayus, sube = _metricas(nombre)
    for t, ajeno in _tramos(nombre, texto):
        f = _de_simbolo(nombre, tam) if ajeno else _fuente(nombre, tam)
        if ajeno:
            for c in t:
                _, y0, _, y1 = f.getbbox(c)
                d.text((x, y + (sube + mayus / 2) * tam - (y0 + y1) / 2), c, font=f, **como)
                x += f.getlength(c)
        else:
            d.text((x, y), t, font=f, **como)
            x += f.getlength(t)


@lru_cache(maxsize=20000)
def _ancho(nombre, palabra):
    """Ancho relativo al tamaño de letra."""
    return _largo(nombre, 200, palabra) / 200


@lru_cache
def _metricas(nombre):
    """Altura de mayúscula y dónde empieza, relativas al tamaño."""
    x0, y0, x1, y1 = _fuente(nombre, 200).getbbox("HEN")
    return (y1 - y0) / 200, y0 / 200


def preparar(texto, fuente, mayusculas=True):
    t = re.sub(r"\s+", " ", texto or "").strip()
    if mayusculas:
        t = t.upper()
    cambio = {"…": "...", "—": "-", "–": "-", "«": '"', "»": '"', "“": '"', "”": '"', "’": "'", "~": "-", "〜": "-"}
    return "".join(c if _tiene(fuente, c) or (c not in cambio and _es_simbolo(c)) else cambio.get(c, "") for c in t).strip()


def silabas(palabra):
    """Separación silábica básica del español (suficiente para guiones de rotulación)."""
    p = palabra.lower()
    V, F = "aeiouáéíóúü", "aeoáéíóú"
    grupos = {a + b for a in "bcfgp" for b in "lr"} | {"dr", "tr", "ch", "ll", "rr"}
    cortes, i, n = [], 0, len(p)
    while i < n:
        while i < n and p[i] not in V:
            i += 1
        if i >= n:
            break
        while i + 1 < n and p[i + 1] in V and not (p[i] in F and p[i + 1] in F):
            i += 1
        j = i + 1
        if j < n and p[j] in V:          # hiato
            cortes.append(j)
            i = j
            continue
        k = j
        while k < n and p[k] not in V:
            k += 1
        if k >= n:
            break
        cons = p[j:k]
        if len(cons) <= 1 or cons in grupos:
            c = j
        elif cons[-2:] in grupos:
            c = k - 2
        else:
            c = k - 1
        cortes.append(c)
        i = k
    partes, a = [], 0
    for c in cortes:
        if c - a >= 2 and n - c >= 2 and palabra[a:c].strip("¿¡\"'(-.…"):
            partes.append(palabra[a:c])
            a = c
    return partes + [palabra[a:]]


class Region:
    """Zona donde cabe el texto: para cada fila, medio ancho libre alrededor del eje central."""

    def __init__(self, x0, y0, cx, cy, medio):
        self.x0, self.y0, self.cx, self.cy, self.medio = x0, y0, cx, cy, medio

    @classmethod
    def de_caja(cls, x0, y0, x1, y1):
        h, w = max(1, int(y1 - y0)), x1 - x0
        return cls(x0, y0, w / 2, h / 2, np.full(h, w / 2))


@lru_cache(maxsize=20000)
def _junta(fuente, izq, der, con_espacio):
    """Lo que suma juntar dos piezas en un renglón (el espacio y el ajuste entre sus letras)."""
    medio = " " if con_espacio else ""
    return _ancho(fuente, izq + medio + der) - _ancho(fuente, izq) - _ancho(fuente, der)


def _medir_piezas(piezas, fuente):
    """piezas: (texto, pegada_a_la_anterior) -> lo que necesita nucleo.ajustar."""
    ancho = [_ancho(fuente, t) for t, _ in piezas]
    junta = [0.0] + [_junta(fuente, a[-1:], t[:1], not pegada) for (a, _), (t, pegada) in zip(piezas, piezas[1:])]
    guion = [_junta(fuente, t[-1:], "-", False) + _ancho(fuente, "-") for t, _ in piezas]
    return ancho, junta, guion, [len(re.sub(r"\W", "", t)) for t, _ in piezas], [p for _, p in piezas]


def ajustar(texto, region, fuente, tope, piso, partir=True):
    """Mayor tamaño de letra con el que el texto cabe bien. Devuelve (tam, renglones, y inicial)."""
    palabras = texto.split(" ")
    enteras = [(p, False) for p in palabras]
    silabeadas = [(x, k > 0) for p in palabras for k, x in enumerate(silabas(p) if len(p) > 6 else [p])]
    r = nucleo.ajustar(region.medio, region.cy, _medir_piezas(enteras, fuente), _medir_piezas(silabeadas, fuente),
                       _ancho(fuente, texto), _ancho(fuente, " "), _metricas(fuente)[0], INTERLINEA, tope, piso, partir)
    if r is None:
        return None
    tam, arriba, partidas, cortes = r
    piezas, lineas, i = silabeadas if partidas else enteras, [], 0
    for j in cortes:
        t = "".join(p if k == 0 or pegada else " " + p for k, (p, pegada) in enumerate(piezas[i:j]))
        lineas.append(t + ("-" if j < len(piezas) and piezas[j][1] else ""))
        i = j
    return tam, lineas, arriba


def _luminancia(h):
    r, g, b = (int(h[i:i + 2], 16) for i in (1, 3, 5))
    return 0.299 * r + 0.587 * g + 0.114 * b


def _limites_libres(gris, caja, otras, w, h):
    """Hasta dónde puede crecer un texto suelto sin pisar burbujas ni salirse de la viñeta."""
    x0, y0, x1, y1 = caja
    izq, der = 0.012 * w, 0.988 * w
    for o in otras:
        if o[1] < y1 and o[3] > y0:
            if o[2] <= (x0 + x1) / 2:
                izq = max(izq, o[2] + 6)
            elif o[0] >= (x0 + x1) / 2:
                der = min(der, o[0] - 6)
    franja = gris[max(0, y0):y1, :]
    if franja.shape[0] > 12:      # marcos de viñeta: columnas oscuras casi completas junto a columnas claras
        osc = (franja < 90).mean(0) > 0.93
        for x in np.nonzero(osc)[0]:
            if x < x0:
                izq = max(izq, x + 8)
            elif x > x1:
                der = min(der, x - 8)
    return min(izq, x0), max(der, x1)


def _dibujar(img, lineas, tam, cx, arriba, fuente, color, borde, grosor):
    px = int(round(tam * SS))
    sube = _metricas(fuente)[1]
    paso = tam * INTERLINEA
    anchos = [_largo(fuente, px, l) for l in lineas]
    mar = int((grosor + tam * 0.5) * SS)
    W, H = int(max(anchos)) + 2 * mar, int(((len(lineas) - 1) * paso + tam * 1.3) * SS) + 2 * mar
    W, H = (W // SS + 1) * SS, (H // SS + 1) * SS
    capa = Image.new("RGBA", (W, H), (borde or color) + "00")
    # un trazo mínimo engorda la letra: en papel de manga las fuentes finas se pierden
    capas = [(borde, int(round(grosor * SS)))] if borde else []
    for col, g in capas + [(color, int(round(tam * PESO.get(fuente, 0) * SS)))]:
        d = ImageDraw.Draw(capa)
        for i, (l, a) in enumerate(zip(lineas, anchos)):
            # la puntuación final cuelga un poco: el renglón se ve mejor centrado
            cuelga = 0.5 * _largo(fuente, px, re.search(r"[.,…]*$", l)[0]) if len(lineas) > 1 else 0
            p = ((W - a) / 2 + cuelga * 0.6, mar + (i * paso - sube * tam) * SS)
            _escribir(d, p, l, fuente, px, fill=col, stroke_width=g, stroke_fill=col)
    nucleo.pegar(img, capa, SS, cx - W / SS / 2, arriba - mar / SS)


def _efecto(img, texto, caja, fuente, color, borde, factor, alto=0, libre=None):
    """Onomatopeya: llena su espacio, del tamaño del original; en columnas altas apila las letras.

    alto: el de las letras originales (0 si no se midió); libre: hasta dónde puede crecer a los lados.
    """
    x0, y0, x1, y1 = caja
    w, h = x1 - x0, y1 - y0
    limpio = texto.strip("¡!¿?.… ")
    mayus, sube = _metricas(fuente)
    # una palabra corta no se infla para llenar el lugar de una larga, ni una larga se achica para caber en el de una corta
    menos, mas = (0.95 * alto / mayus, 1.12 * alto / mayus) if alto else (0, 1e9)
    if h > 1.7 * w and 1 < len(limpio) <= 8 and " " not in limpio:
        letras = list(limpio)
        tam = min(w * 1.02 / max(_ancho(fuente, c) for c in letras), h / (len(letras) * (mayus + 0.1)))
        tam = min(max(tam, min(menos, 1.25 * h / (len(letras) * (mayus + 0.1)))), mas) * factor
        paso = tam * (mayus + 0.1)
        arr = (y0 + y1) / 2 - (paso * len(letras) - 0.1 * tam) / 2
        for g_solo in (True, False):   # primero todos los bordes, luego todas las letras
            for i, c in enumerate(letras):
                desv = (0.05 if i % 2 else -0.05) * w
                _dibujar(img, [c], tam, (x0 + x1) / 2 + desv, arr + i * paso, fuente, borde if g_solo else color, borde if g_solo else None, tam * 0.085 if g_solo else 0)
        return tam
    girado = h > 1.7 * w
    W, H = (h, w) if girado else (w, h)
    ancho = max(_ancho(fuente, texto), 0.1)
    tam = min(W * 0.97 / ancho, H * 0.92 / mayus)
    if tam < menos:
        cabe = 1.25 * W if girado or not libre else min(1.8 * W, libre[1] - libre[0])
        tam = max(tam, min(menos, cabe * 0.97 / ancho))
    tam = max(min(tam, mas) * factor, 12)
    g = tam * 0.085
    px = int(tam * SS)
    mar = int((g + tam * 0.35) * SS)
    cw, ch = int(_largo(fuente, px, texto)) + 2 * mar, int(tam * (mayus + 0.35) * SS) + 2 * mar
    capa = Image.new("RGBA", (cw // SS * SS, ch // SS * SS), borde + "00")
    d = ImageDraw.Draw(capa)
    p = (mar, mar - sube * tam * SS + 0.1 * tam * SS)
    _escribir(d, p, texto, fuente, px, fill=borde, stroke_width=int(g * SS), stroke_fill=borde)
    _escribir(d, p, texto, fuente, px, fill=color)
    capa = capa.rotate(-90 if girado else 4, expand=True, resample=Image.BICUBIC)
    capa = capa.crop((0, 0, capa.width // SS * SS, capa.height // SS * SS))
    cx, medio = (x0 + x1) / 2, ancho * tam / 2
    if libre and not girado and libre[1] - libre[0] >= 2 * medio:      # lo que creció, hacia donde hay lugar
        cx = float(np.clip(cx, libre[0] + medio, libre[1] - medio))
    nucleo.pegar(img, capa, SS, cx - capa.width / SS / 2, (y0 + y1) / 2 - capa.height / SS / 2)
    return tam


def _marco(antes, ahora):
    """Caja de lo que se acaba de escribir: es lo que se toca y se arrastra en pantalla."""
    c = nucleo.diferencia(antes, ahora)
    return c and [c[0] - 4, c[1] - 4, c[2] + 4, c[3] + 4]


def componer(original, limpia, bloques, formas, ajustes):
    """bloques: lista de dict (ver proceso.py); formas: mapa de etiquetas (0 = fuera, i+1 = burbuja i)."""
    img = limpia.copy()
    h, w = img.shape[:2]
    gris = cv2.cvtColor(limpia, cv2.COLOR_RGB2GRAY)
    base = ajustes.get("fuente", "comicneue")
    en_burbuja = [b["tam_original"] for b in bloques if b["en_burbuja"]] or [b["tam_original"] for b in bloques] or [w * 0.02]
    normal = float(np.clip(np.median(en_burbuja), w * 0.013, w * 0.032))
    piso = max(9, w * 0.0085)
    cajas = [b["burbuja"] or b["caja"] for b in bloques]
    for i, b in enumerate(bloques):
        m = int(max(10, b["tam_original"]))
        if b.get("oculto") or (b["tipo"] == "efecto" and not ajustes.get("efectos", True)):
            x0, y0, x1, y1 = b["caja"]
            s = np.s_[max(0, y0 - m):y1 + m, max(0, x0 - m):x1 + m]
            img[s] = original[s]
    for i, b in enumerate(bloques):
        b["tam"], b["cabe"], b["marco"] = 0, True, None
        if b.get("oculto") or (b["tipo"] == "efecto" and not ajustes.get("efectos", True)):
            continue
        efecto = b["tipo"] == "efecto"
        previa = None if b["en_burbuja"] else img.copy()
        fuente = b.get("fuente") or ("bangers" if efecto else base)
        texto = preparar(b["traduccion"], fuente, ajustes.get("mayusculas", True) or efecto)
        if not texto:
            continue
        factor = float(b.get("escala") or 1)
        color = b.get("color_manual") or b["color"]
        dx, dy = b.get("dx", 0), b.get("dy", 0)
        claro = _luminancia(color) > 128
        contorno = not b.get("color_manual") and b.get("orilla") or ("#000000" if claro else "#ffffff")
        if efecto:
            c = [b["caja"][0] + dx, b["caja"][1] + dy, b["caja"][2] + dx, b["caja"][3] + dy]
            alto, libre = b.get("alto", 0), None
            if alto:      # los mangas de antes de la 1.7.1 no lo traen
                libre = [v + dx for v in _limites_libres(gris, b["caja"], [x for j, x in enumerate(cajas) if j != i], w, h)]
            b["tam"] = round(_efecto(img, texto, c, fuente, color, contorno, factor, alto, libre), 1)
            b["marco"] = _marco(previa, img)
            continue
        # un grito dibujado más grande en el original también va más grande aquí
        propio = b["tam_original"] / normal
        k = (0.95 if b["idioma"] == "ja" else 1.1) * 0.71 / _metricas(fuente)[0]
        k *= min(propio, 1.7) if propio > 1.25 else 1.0
        if not b["en_burbuja"] and b.get("alto"):      # un letrero suelto, del tamaño que tenía
            k = max(k, min(0.95 * b["alto"] / _metricas(fuente)[0] / normal, 4 * k))
        tope = normal * k * factor * ANGOSTAS.get(fuente, 1)
        forma = b.get("id", i) + 1      # el orden de lectura pudo cambiar después de trazar el mapa
        dentro = nucleo.interior(formas, forma) if b["en_burbuja"] and nucleo.medir(formas, forma)[0] > 200 else None
        if dentro:
            reg = Region(*dentro)
            r = ajustar(texto, reg, fuente, tope, piso)
            borde = None if b["liso"] and not b.get("orilla") else contorno
        else:
            x0, y0, x1, y1 = b["caja"]
            izq, der = _limites_libres(gris, b["caja"], [c for j, c in enumerate(cajas) if j != i], w, h)
            r, reg = None, None
            inicial = max(x1 - x0, 0.5 * (y1 - y0))   # una columna japonesa pasa a bloque horizontal
            for mult, partir in ((1, 0), (1.35, 0), (1.8, 0), (2.4, 0), (3.2, 0), (4.5, 0), (1.35, 1), (3.2, 1)):
                if partir and r and r[0] > 0.6 * tope:
                    break
                a = min(inicial * mult, w * 0.5)
                cx = float(np.clip((x0 + x1) / 2, izq + a / 2, der - a / 2)) if der - izq > a else (izq + der) / 2
                a = min(a, der - izq)
                q = Region.de_caja(cx - a / 2, y0 - 4, cx + a / 2, y1 + 4)
                s = ajustar(texto, q, fuente, tope, piso, bool(partir))
                if s and (r is None or s[0] > 1.08 * r[0]):
                    r, reg = s, q
                if r and r[0] >= 0.9 * tope:
                    break
            borde = contorno if not b["liso"] or b["fondo"] != "#ffffff" or b.get("orilla") else None
        if r is None:       # no cabe ni en pequeño: se escribe igual y se avisa
            b["cabe"] = False
            x0, y0, x1, y1 = b["burbuja"] or b["caja"]
            m = (x1 - x0) * 0.1
            alto = (y1 - y0) * 1.6
            cy = (y0 + y1) / 2
            reg = Region.de_caja(x0 - m, cy - alto / 2, x1 + m, cy + alto / 2)
            r = ajustar(texto, reg, fuente, tope, 6) or (piso, [texto], reg.cy)
            borde = borde or contorno
        tam, lineas, arriba = r
        b["tam"] = round(float(tam), 1)
        _dibujar(img, lineas, tam, reg.x0 + reg.cx + dx, reg.y0 + arriba + dy, fuente, color, borde, max(1.5, tam * 0.13))
        if previa is not None:
            b["marco"] = _marco(previa, img)
    return img
