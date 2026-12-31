"""Lee el texto: manga-ocr para japonés y PP-OCRv6 para inglés."""
import re
import unicodedata
from difflib import SequenceMatcher
from functools import lru_cache
import cv2
import numpy as np
import yaml
from .config import MODELOS
from .sesiones import ejecutar

JAPONES = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]")
LATINO = re.compile(r"[A-Za-z]")
VUELTAS = 24        # letras seguidas dando vueltas a lo mismo (ああああ…): nadie escribe así, el lector se atoró con un dibujo


@lru_cache
def _vocab_ja():
    return (MODELOS / "manga-ocr" / "vocab.txt").read_text(encoding="utf-8").split("\n")


@lru_cache
def _vocab_pp():
    d = yaml.safe_load((MODELOS / "ppocr-rec.yml").read_text(encoding="utf-8"))["PostProcess"]["character_dict"]
    return [""] + [str(c) for c in d] + [" "]


def leer_japones(recortes):
    """Lista de (texto, confianza) para recortes de bloques completos."""
    if not recortes:
        return []
    x = []
    for r in recortes:
        g = cv2.cvtColor(cv2.cvtColor(r, cv2.COLOR_RGB2GRAY), cv2.COLOR_GRAY2RGB)
        g = cv2.resize(g, (224, 224), interpolation=cv2.INTER_AREA if min(g.shape[:2]) > 224 else cv2.INTER_LINEAR)
        x.append((g.astype(np.float32) / 255 - 0.5) / 0.5)
    est = ejecutar("manga-ocr/encoder_model.onnx", {"pixel_values": np.stack(x).transpose(0, 3, 1, 2)})[0]
    ids = np.full((len(x), 1), 2, np.int64)
    fin = np.zeros(len(x), bool)
    notas = [[] for _ in x]
    for _ in range(160):
        faltan = np.nonzero(~fin)[0]        # solo las que siguen sin terminar
        lg = ejecutar("manga-ocr/decoder_model.onnx", {"input_ids": ids[faltan], "encoder_hidden_states": est[faltan]})[0][:, -1]
        sig = np.zeros((len(x), 1), np.int64)
        sig[faltan, 0] = lg.argmax(1)
        ids = np.concatenate([ids, sig], 1)
        for i, p in zip(faltan, 1 / np.exp(lg - lg.max(1, keepdims=True)).sum(1)):
            notas[i].append(float(p))
            u = ids[i, -VUELTAS:]
            if ids[i, -1] == 3:
                fin[i] = True
            elif ids.shape[1] > VUELTAS and any((u[v:] == u[:-v]).all() for v in (1, 2, 3)):
                fin[i], ids[i], notas[i] = True, 0, []      # atorado: no se le esperan las 160 letras y lo leído no cuenta
        if fin.all():
            break
    v = _vocab_ja()
    res = []
    for f, n in zip(ids, notas):
        t = "".join(v[i].removeprefix("##") for i in f if i > 4 and i < len(v))
        t = unicodedata.normalize("NFKC", t).replace("...", "…")
        t = re.sub(r"[・.]{2,}", "…", t)
        t = re.sub(r"…{2,}", "…", t)
        res.append((t, float(np.mean(n)) if n else 0.0))
    return res


def _enderezar(img, esq):
    """Recorta un renglón inclinado y lo deja horizontal."""
    s, d = esq.sum(1), np.diff(esq, axis=1)[:, 0]
    p = np.array([esq[s.argmin()], esq[d.argmin()], esq[s.argmax()], esq[d.argmax()]], np.float32)
    w = int(max(np.linalg.norm(p[1] - p[0]), np.linalg.norm(p[2] - p[3])))
    h = int(max(np.linalg.norm(p[3] - p[0]), np.linalg.norm(p[2] - p[1])))
    if w < 4 or h < 4:
        return None
    m = cv2.getPerspectiveTransform(p, np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32))
    return cv2.warpPerspective(img, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def leer_renglones(recortes):
    """Lista de (texto, confianza) para recortes horizontales."""
    v = _vocab_pp()
    res = [("", 0.0)] * len(recortes)
    ancho = lambda r: int(np.ceil(r.shape[1] * 48 / r.shape[0]))
    orden = sorted(range(len(recortes)), key=lambda i: ancho(recortes[i]))
    for k in range(0, len(orden), 6):
        ids = orden[k:k + 6]
        w = max(160, max(ancho(recortes[i]) for i in ids))
        w = int(np.ceil(w / 32) * 32)
        x = np.zeros((len(ids), 3, 48, w), np.float32)
        for j, i in enumerate(ids):
            r = cv2.cvtColor(recortes[i], cv2.COLOR_RGB2BGR)
            r = cv2.resize(r, (min(w, max(8, ancho(r))), 48), interpolation=cv2.INTER_LINEAR)
            x[j, :, :, :r.shape[1]] = (r.astype(np.float32) / 255 - 0.5).transpose(2, 0, 1) / 0.5
        y = ejecutar("ppocr-rec.onnx", {"x": x})[0]
        for j, i in enumerate(ids):
            c, p = y[j].argmax(1), y[j].max(1)
            q = (c > 0) & np.concatenate([[True], c[1:] != c[:-1]])
            if q.any():
                res[i] = ("".join(v[t] if t < len(v) else "" for t in c[q]), float(p[q].mean()))
    return res


def _agrupar_renglones(lineas):
    """Junta trozos que están a la misma altura y ordena de arriba abajo."""
    filas = []
    for l in sorted(lineas, key=lambda l: l[:, 1].mean()):
        cy, alto = l[:, 1].mean(), np.ptp(l[:, 1])
        for f in filas:
            if abs(f[0][:, 1].mean() - cy) < 0.45 * min(alto, np.ptp(f[0][:, 1])):
                f.append(l)
                break
        else:
            filas.append([l])
    return [sorted(f, key=lambda l: l[:, 0].min()) for f in filas]


def _alargar(l, caja, solo):
    """Extiende un renglón casi horizontal hasta el borde del bloque para no perder puntuación."""
    x0, y0, x1, y1 = caja
    alto = min(np.linalg.norm(l[1] - l[0]), np.linalg.norm(l[2] - l[1]))
    if solo:
        return np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], np.float32)
    if np.ptp(l[:, 1]) > alto * 1.35:   # renglón inclinado: se respeta tal cual
        return l
    a, b, c, d = l[:, 0].min(), l[:, 1].min(), l[:, 0].max(), l[:, 1].max()
    a, c = min(a, max(x0, a - 1.4 * alto)), max(c, min(x1, c + 1.4 * alto))
    return np.array([[a, b], [c, b], [c, d], [a, d]], np.float32)


def _recorte(img, caja, margen=0.05):
    x0, y0, x1, y1 = caja
    m = max(4, int(margen * max(x1 - x0, y1 - y0)))
    return img[max(0, y0 - m):y1 + m, max(0, x0 - m):x1 + m]


def _unir(filas):
    t = ""
    for f in filas:
        f = f.strip()
        if not f:
            continue
        if re.search(r"[A-Za-z]-$", t) and re.match(r"[A-Za-z]", f):
            t = t[:-1] + f            # palabra partida con guion al final del renglón
        else:
            t = (t + " " + f).strip()
    t = t.translate(str.maketrans("！？，．：；（）’‘“”", "!?,.:;()''\"\""))
    t = re.sub(r"\s+([!?,.;:])", r"\1", t)
    t = re.sub(r"([,;!?])(?=[A-Za-z])", r"\1 ", t)
    return re.sub(r"\.{3,}|…", "...", t)


def _sin_solidos(img, b, letras):
    """Quita cuadros rellenos (ventanas, botones, azulejos) confundidos con letras y ajusta la caja al texto real."""
    x0, y0, x1, y1 = b.caja
    le = letras[y0:y1, x0:x1]
    n, et, st, _ = cv2.connectedComponentsWithStats((le > 0.2).astype(np.uint8), connectivity=8)
    if n < 3:
        return
    normal = float(np.median([max(s[2], s[3]) for s in st[1:] if s[4] > 12] or [0]))
    fuera = np.zeros(le.shape, bool)
    for i in range(1, n):
        a, c, w, h, s = st[i]
        if min(w, h) < max(7, 0.35 * normal) or not 0.6 < w / h < 1.67 or s < 0.8 * w * h:
            continue
        m = max(2, int(min(w, h) * 0.22))
        dentro = img[y0 + c + m:y0 + c + h - m, x0 + a + m:x0 + a + w - m].reshape(-1, 3).astype(np.float32)
        if len(dentro) and dentro.std(0).max() < 9:
            fuera[max(0, c - 3):c + h + 3, max(0, a - 3):a + w + 3] = True
    if not fuera.any():
        return
    resto = (le > 0.35) & ~fuera
    if resto.sum() < 0.15 * (le > 0.35).sum():      # casi todo son cuadros: lo decide el filtro de ruido
        return
    # manchas flojas alrededor de los cuadros tampoco cuentan para la caja
    n, et, st, _ = cv2.connectedComponentsWithStats(resto.astype(np.uint8), connectivity=8)
    firmes = [s for s in st[1:] if s[4] > 0.12 * normal * normal]
    if not firmes:
        return
    le[fuera] = 0
    m = int(max(3, 0.25 * normal))
    a, c = min(s[0] for s in firmes), min(s[1] for s in firmes)
    d, e = max(s[0] + s[2] for s in firmes), max(s[1] + s[3] for s in firmes)
    fuera_caja = np.ones(le.shape, bool)
    fuera_caja[max(0, c - m):e + m, max(0, a - m):d + m] = False
    le[fuera_caja] = 0
    b.caja = [int(max(x0, x0 + a - m)), int(max(y0, y0 + c - m)), int(min(x1, x0 + d + m)), int(min(y1, y0 + e + m))]
    X0, Y0, X1, Y1 = b.caja
    b.lineas = [np.clip(l, [X0, Y0], [X1, Y1]).astype(np.float32) for l in b.lineas
                if X0 <= l[:, 0].mean() <= X1 and Y0 <= l[:, 1].mean() <= Y1]


def leer(img, bloques, letras, idioma="auto"):
    """Rellena texto e idioma y descarta lo que no es texto. idioma: auto | ja | en."""
    for b in bloques:
        if b.forma is None:
            _sin_solidos(img, b, letras)
    renglones, dueños = [], []
    for i, b in enumerate(bloques):
        b.texto, b.idioma, b.nota_lectura = "", "ja" if idioma == "auto" else idioma, 0.0
        if idioma == "ja" or (idioma == "auto" and b.vertical and len(b.lineas) > 0 and _muy_vertical(b)):
            continue
        filas = _agrupar_renglones(b.lineas) or [[np.array([[b.caja[0], b.caja[1]], [b.caja[2], b.caja[1]], [b.caja[2], b.caja[3]], [b.caja[0], b.caja[3]]], np.float32)]]
        for n, f in enumerate(filas):
            for l in f:
                if len(f) == 1:
                    l = _alargar(l, b.caja, len(filas) == 1 and not b.vertical)
                r = _enderezar(img, l)
                if r is not None:
                    renglones.append(r)
                    dueños.append((i, n))
    por_bloque = {}
    for (i, n), (t, c) in zip(dueños, leer_renglones(renglones)):
        por_bloque.setdefault(i, {}).setdefault(n, []).append((t, c))
    for i, filas in por_bloque.items():
        b = bloques[i]
        todo = [x for n in sorted(filas) for x in filas[n]]
        t = _unir([" ".join(x[0] for x in filas[n] if x[1] > 0.4) for n in sorted(filas)])
        lat, jap = len(LATINO.findall(t)), len(JAPONES.findall(t))
        b.nota_lectura = float(np.mean([c for _, c in todo])) if todo else 0
        if idioma == "en" or lat > jap:
            b.idioma, b.texto = "en", t
    # en modo automático manda la mayoría de la página: evita mezclar por un error suelto
    if idioma == "auto" and bloques:
        peso_en = sum(len(b.texto) for b in bloques if b.idioma == "en" and b.nota_lectura > 0.75)
        peso_ja = sum(len(b.lineas) * 6 for b in bloques if b.idioma == "ja")
        if peso_en < 0.25 * peso_ja:
            for b in bloques:
                if b.nota_lectura < 0.9 or len(b.texto) < 4:
                    b.idioma = "ja"
    pend = [b for b in bloques if b.idioma == "ja"]
    for b, (t, n) in zip(pend, leer_japones([_recorte(img, b.caja) for b in pend])):
        b.texto, b.nota_lectura = t, n
    return _confirmar(img, _sin_ruido(bloques, letras))


def _sin_ruido(bloques, letras):
    """Descarta tramas, ventanas y rayas que parecen texto pero no lo son."""
    peso = {k: sum(len(b.texto) * b.nota_lectura for b in bloques if b.idioma == k and b.forma is not None) for k in ("ja", "en")}
    ajeno = {"ja": peso["ja"] < 0.15 * peso["en"], "en": peso["en"] < 0.15 * peso["ja"]}
    buenos = []
    for b in bloques:
        util = re.sub(r"[\W_]", "", b.texto)
        if not util and not (b.forma is not None and re.search(r"[!?…]", b.texto)):
            continue
        # un techo parece una A, una luna una O y tres postes III. De una letra sola solo importa traducir la I
        if re.fullmatch("[A-Za-z0-9]", util) and (util != "I" or b.forma is None or b.nota_lectura < 0.75 or b.confianza < 0.55):
            continue
        if b.idioma == "en" and b.nota_lectura < 0.45:
            continue
        if len(util) > 1 and not util.strip("Il1i") and (b.forma is None or b.nota_lectura < 0.9 or b.confianza < 0.55):
            continue
        if b.forma is None:
            x0, y0, x1, y1 = b.caja
            if (letras[y0:y1, x0:x1] > 0.4).mean() < 0.06:
                continue
            exigido = 0.72 if b.confianza > 0.6 else 0.85
            if b.nota_lectura < (0.93 if ajeno[b.idioma] else exigido):
                continue
        buenos.append(b)
    return buenos


def _girar(r, grados):
    h, w = r.shape[:2]
    return cv2.warpAffine(r, cv2.getRotationMatrix2D((w / 2, h / 2), grados, 1), (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def _confirmar(img, bloques):
    """Vuelve a leer lo dudoso de otras cuatro maneras y se queda con la lectura en que más coinciden.

    Unas letras dicen siempre casi lo mismo. Un tren, una ventana o una cruz, cada vez otra cosa: esos se dejan en paz.
    """
    util = lambda t: len(re.sub(r"[\W_]", "", t))
    igual = lambda a, b: SequenceMatcher(None, a, b).ratio()
    grande = lambda b: ((b.caja[2] - b.caja[0]) * (b.caja[3] - b.caja[1])) ** 0.5 > 0.12 * min(img.shape[:2])
    corto = lambda b: util(b.texto) < 3 if b.forma is None else not util(b.texto) and grande(b)
    dudas = [b for b in bloques if b.idioma == "ja" and b.nota_lectura < (0.97 if corto(b) else 0.94)]
    otras = []
    for b in dudas:
        r = _recorte(img, b.caja)
        x0, y0, x1, y1 = b.caja
        otras += [img[y0:y1, x0:x1], _girar(r, 5), _girar(r, -5), 255 - r]
    otras = [x for i in range(0, len(otras), 16) for x in leer_japones(otras[i:i + 16])]
    fuera = set()
    for i, b in enumerate(dudas):
        cinco = [(b.texto, b.nota_lectura)] + otras[4 * i:4 * i + 4]
        nota = np.mean([n for _, n in cinco])
        parecidos = [np.mean([igual(a, t) for k, (t, _) in enumerate(cinco) if k != j]) for j, (a, _) in enumerate(cinco)]
        mejor = max(range(5), key=lambda j: (round(parecidos[j], 3), j == 0, cinco[j][1]))
        texto, parecido = cinco[mejor][0], parecidos[mejor]
        if not util(texto) or not util(b.texto):
            # solo signos (… !!): unas ventanas encendidas se les parecen mucho y, si se quedan como están, se ven igual de bien
            bien = parecido >= 0.9 and nota >= (0.97 if grande(b) else 0.9)
        else:
            bien = parecido >= 0.5 and nota >= (0.82 if parecido < 0.55 else 0.75 if parecido < 0.7 else 0.6)      # cuanto menos coinciden, más claras deben estar
        if bien:
            b.texto, b.nota_lectura = texto, max(b.nota_lectura, float(nota))
        else:
            fuera.add(id(b))
    return [b for b in bloques if id(b) not in fuera]


def _muy_vertical(b):
    largos = [l for l in b.lineas if np.ptp(l[:, 1]) > 2 * np.ptp(l[:, 0])]
    return len(largos) >= 0.6 * len(b.lineas)
