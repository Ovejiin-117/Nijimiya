"""Encuentra burbujas, bloques de texto y la máscara de las letras."""
from dataclasses import dataclass, field
import cv2
import numpy as np
from . import nucleo
from .sesiones import ejecutar

LADO = 1024


@dataclass
class Bloque:
    caja: list[int]                      # x0, y0, x1, y1 del texto
    burbuja: list[int] | None = None       # caja de la burbuja que lo contiene
    forma: np.ndarray | None = None      # máscara (página completa) del interior de la burbuja
    area: int = 0                        # píxeles de esa forma
    lineas: list = field(default_factory=list)
    vertical: bool = False
    confianza: float = 0.0


def _teselas(alto, ancho):
    """Las páginas muy largas (webtoon) se analizan por tramos con traslape."""
    if alto <= ancho * 2.1:
        return [(0, alto)]
    paso_alto = int(ancho * 1.45)
    paso = int(paso_alto * 0.75)
    ys = list(range(0, max(1, alto - paso_alto), paso)) + [alto - paso_alto]
    return [(y, y + paso_alto) for y in ys]


def _iou_min(a, b):
    """Intersección sobre el área menor: detecta también cajas contenidas en otras."""
    x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    menor = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return inter / max(menor, 1)


def _iou(a, b):
    x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    return inter / max((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter, 1)


def _depurar(cajas, umbral, medida):
    buenas = []
    for c in sorted(cajas, key=lambda c: -c[1]):
        if all(medida(c[0], b[0]) < umbral for b in buenas):
            buenas.append(c)
    return buenas


def _rtdetr(img):
    h, w = img.shape[:2]
    x = cv2.resize(img, (640, 640), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
    etiquetas, cajas, notas = ejecutar(
        "bubble-text-detector.onnx",
        {"images": x.transpose(2, 0, 1)[None], "orig_target_sizes": np.array([[w, h]], np.int64)},
    )
    return [(cajas[0][i].tolist(), float(notas[0][i]), int(etiquetas[0][i])) for i in range(len(notas[0])) if notas[0][i] > 0.3]


def _carta(img, relleno):
    h, w = img.shape[:2]
    e = LADO / max(h, w)
    nh, nw = round(h * e), round(w * e)
    lienzo = np.full((LADO, LADO, 3), relleno, np.uint8)
    lienzo[:nh, :nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if e < 1 else cv2.INTER_LINEAR)
    return lienzo.astype(np.float32).transpose(2, 0, 1)[None] / 255, nh, nw, e


def _ctd(img):
    """comic-text-detector: máscara fina de letras y mapa de renglones."""
    h, w = img.shape[:2]
    x, nh, nw, e = _carta(img, 0)
    blk, seg, det = ejecutar("comic-text-detector.onnx", {"images": x})
    a_pagina = lambda m: cv2.resize(m[:nh, :nw], (w, h), interpolation=cv2.INTER_LINEAR)
    b = blk[0]
    nota = b[:, 4] * b[:, 5:].max(1)
    cajas = []
    for f, n in zip(b[nota > 0.45], nota[nota > 0.45]):
        cx, cy, bw, bh = f[:4] / e
        cajas.append(([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], float(n), 2))
    return a_pagina(seg[0, 0]), a_pagina(det[0, 0]), _depurar(cajas, 0.4, _iou)


def _formas(img):
    """Interior de cada burbuja (segmentación): (máscara, área, caja)."""
    h, w = img.shape[:2]
    x, nh, nw, e = _carta(img, 114)
    prop, proto = ejecutar("bubble-seg.onnx", {"images": x})
    p = prop[0].T
    p = p[p[:, 4] > 0.35]
    cajas = [([f[0] - f[2] / 2, f[1] - f[3] / 2, f[0] + f[2] / 2, f[1] + f[3] / 2], float(f[4]), f[5:]) for f in p]
    res = []
    for caja, nota, coef in _depurar(cajas, 0.55, _iou):
        m = 1 / (1 + np.exp(-np.tensordot(coef, proto[0], 1)))
        m = cv2.resize(m, (LADO, LADO), interpolation=cv2.INTER_LINEAR)[:nh, :nw]
        x0, y0, x1, y1 = [int(max(0, v)) for v in caja]
        r = np.zeros_like(m)
        r[y0:y1 + 1, x0:x1 + 1] = m[y0:y1 + 1, x0:x1 + 1]
        r = cv2.resize(r, (w, h), interpolation=cv2.INTER_LINEAR) > 0.5
        area, caja = nucleo.medir(r)
        if area > 400:
            res.append((r, area, caja))
    return res


def _renglones(mapa, caja, vertical_probable=None):
    """Rectángulos de renglón (o columna) dentro de un bloque."""
    h, w = mapa.shape
    x0, y0, x1, y1 = caja
    m = max(6, int(0.04 * max(x1 - x0, y1 - y0)))
    x0, y0, x1, y1 = max(0, x0 - m), max(0, y0 - m), min(w, x1 + m), min(h, y1 + m)
    rec = (mapa[y0:y1, x0:x1] > 0.3).astype(np.uint8)
    res = []
    for c in cv2.findContours(rec, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
        a, per = cv2.contourArea(c), cv2.arcLength(c, True)
        if a < 40 or per == 0:
            continue
        (cx, cy), (bw, bh), ang = cv2.minAreaRect(c)
        d = 2 * a * 1.6 / per  # el mapa DB sale encogido: se expande
        if min(bw, bh) + d < 7:
            continue
        esq = cv2.boxPoints(((cx + x0, cy + y0), (bw + d, bh + d), ang))
        res.append(esq)
    return res


def _pegar_bordes(img, caja):
    h, w = img.shape[:2]
    x0, y0, x1, y1 = caja
    return [int(max(0, x0)), int(max(0, y0)), int(min(w, np.ceil(x1))), int(min(h, np.ceil(y1)))]


def _interior(gris, caja_burbuja, caja_texto, letras):
    """Respaldo cuando no hay segmentación: inunda el fondo de la burbuja desde el texto."""
    x0, y0, x1, y1 = caja_burbuja
    rec = gris[y0:y1, x0:x1]
    tx0, ty0, tx1, ty1 = caja_texto
    zona = np.zeros_like(rec, bool)
    zona[max(0, ty0 - y0):ty1 - y0, max(0, tx0 - x0):tx1 - x0] = True
    fondo = rec[zona & (letras[y0:y1, x0:x1] < 0.1)]
    if fondo.size < 30:
        return None
    med = np.median(fondo)
    igual = (np.abs(rec.astype(int) - med) < 30).astype(np.uint8)
    igual[(letras[y0:y1, x0:x1] > 0.2) & zona] = 1
    n, et = cv2.connectedComponents(igual)
    votos = np.bincount(et[zona & (igual > 0)], minlength=n)
    votos[0] = 0
    if not votos.any():
        return None
    r = (et == votos.argmax()).astype(np.uint8)
    r = cv2.morphologyEx(r, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    # si toca casi todo el borde de la caja, no era una burbuja cerrada
    borde = np.concatenate([r[0], r[-1], r[:, 0], r[:, -1]]).mean()
    if borde > 0.6 or r.mean() < 0.25:
        return None
    m = np.zeros(gris.shape, bool)
    m[y0:y1, x0:x1] = r > 0
    return m


def detectar(img):
    """img: RGB uint8. Devuelve (bloques, máscara de letras 0..1)."""
    h, w = img.shape[:2]
    gris = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    letras, mapa = np.zeros((h, w), np.float32), np.zeros((h, w), np.float32)
    burbujas, textos, extra, formas = [], [], [], []
    for ya, yb in _teselas(h, w):
        t = img[ya:yb]
        sube = lambda c: [c[0], c[1] + ya, c[2], c[3] + ya]
        for c, n, k in _rtdetr(t):
            (burbujas if k == 0 else textos).append((sube(c), n, k))
        s, d, cc = _ctd(t)
        letras[ya:yb] = np.maximum(letras[ya:yb], s)
        mapa[ya:yb] = np.maximum(mapa[ya:yb], d)
        extra += [(sube(c), n, k) for c, n, k in cc]
        for f, area, c in _formas(t):
            if len(f) < h:
                m = np.zeros((h, w), bool)
                m[ya:yb] = f
                f = m
            formas.append((f, area, sube(c)))
    burbujas = _depurar(burbujas, 0.6, _iou)
    textos = _depurar(textos, 0.6, _iou_min)
    # lo que solo vio el segundo detector también cuenta, si tiene letras de verdad
    for c, n, k in extra:
        if all(_iou_min(c, t[0]) < 0.25 for t in textos):
            x0, y0, x1, y1 = _pegar_bordes(img, c)
            if (letras[y0:y1, x0:x1] > 0.4).mean() > 0.12:
                textos.append((c, n, k))
    unicas = []
    for f in sorted(formas, key=lambda f: -f[1]):
        if all(nucleo.solape(f[0], f[2], u[0], u[2]) / max(1, min(f[1], u[1])) < 0.5 for u in unicas):
            unicas.append(f)

    bloques = []
    for c, n, k in textos:
        caja = _pegar_bordes(img, c)
        if caja[2] - caja[0] < 8 or caja[3] - caja[1] < 8:
            continue
        b = Bloque(caja=caja, confianza=n)
        cx, cy = (caja[0] + caja[2]) // 2, (caja[1] + caja[3]) // 2
        dentro = [g for g in burbujas if _iou_min(g[0], caja) > 0.65 and g[0][0] <= cx <= g[0][2] and g[0][1] <= cy <= g[0][3]]
        area = lambda g: (g[0][2] - g[0][0]) * (g[0][3] - g[0][1])
        rx0, ry0, rx1, ry1 = caja
        for f, _, _ in reversed(unicas):       # del más chico al más grande
            if f[ry0:ry1, rx0:rx1].mean() > 0.6:
                b.forma = f
                break
        if dentro:
            b.burbuja = _pegar_bordes(img, min(dentro, key=area)[0])
        if b.forma is None and b.burbuja:
            b.forma = _interior(gris, b.burbuja, caja, letras)
            if b.forma is None:
                b.burbuja = None if k == 2 else b.burbuja
        if b.forma is not None:
            b.area, b.burbuja = nucleo.medir(b.forma)
        b.lineas = _renglones(mapa, caja)
        if b.lineas:
            lados = [(np.linalg.norm(l[1] - l[0]), np.linalg.norm(l[2] - l[1]), l) for l in b.lineas]
            alto = sum(np.ptp(l[:, 1]) for *_, l in lados)
            ancho = sum(np.ptp(l[:, 0]) for *_, l in lados)
            b.vertical = alto > ancho * 1.15
        else:
            b.vertical = caja[3] - caja[1] > (caja[2] - caja[0]) * 1.3
        bloques.append(b)

    # dos textos en una misma burbuja doble: cada uno se queda con su mitad
    for i, a in enumerate(bloques):
        for b in bloques[i + 1:]:
            if a.forma is not None and b.forma is not None and nucleo.solape(a.forma, a.burbuja, b.forma, b.burbuja) > 0.8 * min(a.area, b.area):
                ca = np.array([(a.caja[0] + a.caja[2]) / 2, (a.caja[1] + a.caja[3]) / 2])
                cb = np.array([(b.caja[0] + b.caja[2]) / 2, (b.caja[1] + b.caja[3]) / 2])
                yy, xx = np.mgrid[0:h, 0:w]
                v = cb - ca
                lado = (xx - (ca[0] + cb[0]) / 2) * v[0] + (yy - (ca[1] + cb[1]) / 2) * v[1]
                a.forma, b.forma = a.forma & (lado < -3), b.forma & (lado > 3)
                for q in (a, b):
                    q.area, c = nucleo.medir(q.forma)
                    if q.area:
                        q.burbuja = c
                    else:
                        q.forma = None
    return bloques, letras


def ordenar(bloques, derecha_a_izquierda, h, w):
    """Orden de lectura por cortes sucesivos: primero filas, luego columnas."""
    caja = lambda b: b.burbuja or b.caja

    def cortar(gr, eje):
        gr = sorted(gr, key=lambda b: caja(b)[eje])
        grupos, fin = [[gr[0]]], caja(gr[0])[eje + 2]
        for b in gr[1:]:
            c = caja(b)
            holgura = 0.15 * (c[eje + 2] - c[eje])
            if c[eje] >= fin - holgura:
                grupos.append([b])
            else:
                grupos[-1].append(b)
            fin = max(fin, c[eje + 2])
        return grupos

    def rec(gr):
        if len(gr) <= 1:
            return gr
        filas = cortar(gr, 1)
        if len(filas) > 1:
            return [b for f in filas for b in rec(f)]
        cols = cortar(gr, 0)
        if len(cols) > 1:
            return [b for c in (reversed(cols) if derecha_a_izquierda else cols) for b in rec(c)]
        s = -1 if derecha_a_izquierda else 1
        return sorted(gr, key=lambda b: caja(b)[1] / h * 1.5 + s * (caja(b)[0] + caja(b)[2]) / 2 / w)

    return rec(list(bloques)) if bloques else []
