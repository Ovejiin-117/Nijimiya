"""Quita las letras originales y reconstruye lo que había detrás."""
import cv2
import numpy as np
from . import nucleo
from .sesiones import ejecutar


def _disco(r):
    r = max(1, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def _ampliar(caja, m, w, h):
    return max(0, caja[0] - m), max(0, caja[1] - m), min(w, caja[2] + m), min(h, caja[3] + m)


def _hex(c):
    return "#%02x%02x%02x" % tuple(int(round(float(v))) for v in c)


def _color_texto(rec, letras, fondo):
    """Color de la tinta: los píxeles de letra que más se alejan del fondo."""
    # solo el centro de los trazos: así no se confunde la tinta con el borde blanco que la rodea
    dentro = cv2.distanceTransform((letras > 0.5).astype(np.uint8), cv2.DIST_L2, 3)
    fuertes = dentro > max(1.0, 0.55 * dentro.max()) if dentro.max() > 6 else letras > 0.6
    px, todos = rec[fuertes].astype(np.float32), None
    if dentro.max() > 6 and len(px):
        # el fondo no es tinta: si el detector vio juntas varias letras, el centro es el hueco que hay entre ellas
        otro = np.abs(px - fondo).max(1) >= 60
        if otro.mean() < 0.25:
            px = todos = rec[letras > 0.6].astype(np.float32)
            otro = np.abs(px - fondo).max(1) >= 60
        px = px[otro]
        if len(px) > 200:
            lum = px.mean(1)
            px = px[lum <= 128] if (lum <= 128).mean() >= 0.5 else px[lum > 128]
    if len(px) < 20:
        return np.array([0, 0, 0]) if fondo.mean() > 110 else np.array([255, 255, 255])
    d = np.abs(px - fondo).sum(1)
    c = np.median(px[d >= np.percentile(d, 60)], axis=0)
    borroso = todos is not None and (np.abs(todos - c).max(1) < 30).mean() < 0.15      # solo la orilla difuminada
    if borroso or np.abs(c - fondo).max() < 60:
        c = np.array([0, 0, 0]) if fondo.mean() > 110 else np.array([255, 255, 255])
    # tinta neutra: negro o blanco puros. En escaneos gastados cada burbuja daría un gris distinto
    if c.max() - c.min() < 26:
        if c.max() < 118 and fondo.mean() > c.mean():
            c = np.zeros(3)
        elif c.min() > 150 and fondo.mean() < c.mean():
            c = np.full(3, 255.0)
    if c.max() < 60:
        c = np.zeros(3)
    if c.min() > 200:
        c = np.full(3, 255.0)
    return c


def _pura(c):
    """Los grises de un escaneo gastado son negro o blanco."""
    if c.max() - c.min() < 26:
        return np.zeros(3) if c.max() < 118 else np.full(3, 255.0) if c.min() > 150 else c
    return np.zeros(3) if c.max() < 60 else c


def _con_orilla(rec, le, caja, lupa=1):
    """Letras con contorno: (tinta, orilla, dónde está la letra, dónde está la orilla), o None si no tienen.

    La tinta son piezas con forma de letra encerradas por una banda pareja de otro color; más allá de la banda ya es otra cosa.
    """
    x0, y0, x1, y1 = caja
    if 16 <= min(x1 - x0, y1 - y0) < 130:      # en chico, la orilla mide dos o tres píxeles: se mira con lupa
        r = _con_orilla(cv2.resize(rec, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC), cv2.resize(le, None, fx=2, fy=2), [2 * v for v in caja], 2)
        if r:
            return *r[:2], *(cv2.resize(m.astype(np.float32), le.shape[::-1], interpolation=cv2.INTER_AREA) > 0.4 for m in r[2:])
    corto, H, W = min(x1 - x0, y1 - y0), *le.shape
    zona = cv2.dilate((le > 0.15).astype(np.uint8), _disco(4)) > 0
    zona[:max(0, y0)] = zona[y1:] = zona[:, :max(0, x0)] = zona[:, x1:] = False
    px = rec[zona]
    if corto < 16 or len(px) < 200:
        return None
    # los colores que de verdad hay ahí
    clave = (px.astype(np.int32) >> 5) @ (64, 8, 1)
    cuenta = np.bincount(clave, minlength=512)
    colores = []
    for k in cuenta.argsort()[::-1][:12]:
        c = np.median(px[clave == k], axis=0) if cuenta[k] > 0.03 * len(px) else None
        if c is not None and all(np.abs(c - o).max() > 56 for o in colores):
            colores.append(c)
    hay = []
    for tinta in colores[:5]:
        igual = (np.abs(rec.astype(np.int16) - tinta).max(2) < 52).astype(np.uint8)
        n, et, st, _ = cv2.connectedComponentsWithStats(igual, connectivity=4)
        visto = np.bincount(et.ravel(), weights=(zona & (le > 0.1)).ravel(), minlength=n)
        piezas, largo = [], np.zeros(max(W, H), bool)
        X, Y, A, L, s = st.T
        visto[0] = -1      # el 0 es todo lo que no es de este color
        cartel = False
        for i in np.nonzero((np.maximum(A, L) >= 0.4 * corto) & (s >= 30) & (X > 0) & (Y > 0) & (X + A < W) & (Y + L < H) & (visto >= 0.15 * s))[0]:
            x, y, w, h, s = st[i]
            m = np.pad((et[y:y + h, x:x + w] == i).astype(np.uint8), 1)
            curvas, orden = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
            hueco = max((cv2.contourArea(q) for q, o in zip(curvas, orden[0]) if o[3] >= 0), default=0) > 0.02 * s
            afuera = max((q for q, o in zip(curvas, orden[0]) if o[3] < 0), key=cv2.contourArea)
            macizo = cv2.contourArea(afuera) >= 0.86 * cv2.contourArea(cv2.convexHull(afuera))
            if macizo and (w if x1 - x0 >= y1 - y0 else h) > 0.62 * max(x1 - x0, y1 - y0):
                cartel = True      # es el recuadro o la burbuja donde está escrito el texto
                break
            # el hueco de una O es redondo y macizo: no es una letra
            if hueco or max(w, h) > 3 * min(w, h) or not macizo:
                piezas.append(i)
                largo[slice(x, x + w) if x1 - x0 >= y1 - y0 else slice(y, y + h)] = True
        if cartel or largo.sum() < 0.45 * max(x1 - x0, y1 - y0):
            continue
        letra = np.isin(et, piezas)
        lejos = cv2.distanceTransform((~letra).astype(np.uint8), cv2.DIST_L2, 5)
        aro = rec[(lejos > 1.6) & (lejos < 3.2)].astype(np.float32)
        orilla = np.median(aro, axis=0)
        if np.abs(orilla - tinta).max() < 70:
            continue
        otro = np.abs(rec.astype(np.int16) - orilla).max(2) < 60
        parejo = [otro[(lejos > d) & (lejos <= d + 1)] for d in range(1, int(0.34 * corto) + 2)]
        parejo = [q.mean() if len(q) else 0 for q in parejo]
        g = next((d for d, q in enumerate(parejo[1:], 2) if q < 0.8), 0)      # donde deja de ser orilla
        if g < 3 or np.mean(parejo[1:g - 1]) < 0.86:
            continue
        if g <= 2 * lupa + 1:      # el borde suave de cualquier letra es un tono intermedio, no un contorno
            sigue = rec[(lejos > g + 1) & (lejos <= g + 1 + 2 * lupa)]
            paso = (np.median(sigue, axis=0) if len(sigue) else orilla) - tinta
            q = float((orilla - tinta) @ paso / max(1, paso @ paso))
            if q < 0.85 and np.abs(tinta + q * paso - orilla).max() < 30:
                continue
        trazo = 2 * np.percentile(cv2.distanceTransform(letra.astype(np.uint8), cv2.DIST_L2, 5)[letra], 95)
        if trazo < 0.9 * (g - 1):
            continue
        # los signos macizos como el «!» no parecen letra por sí solos: van si tienen la misma orilla
        X, Y, A, L, s = st.T
        y, x = np.nonzero(letra)
        d = 0.5 * corto
        cerca = (X > x.min() - d) & (X + A < x.max() + d) & (Y > y.min() - d) & (Y + L < y.max() + d)
        mas = []
        for i in np.nonzero(cerca & (s > max(8, 0.002 * corto * corto)) & (s < 2 * letra.sum()) & (X > 0) & (Y > 0) & (X + A < W) & (Y + L < H) & (visto >= 0.15 * s))[0]:
            if i in piezas:
                continue
            u, v = np.s_[max(0, Y[i] - 4):Y[i] + L[i] + 4], np.s_[max(0, X[i] - 4):X[i] + A[i] + 4]
            m = (et[u, v] == i).astype(np.uint8)
            aro = (cv2.dilate(m, _disco(3)) > 0) & (cv2.dilate(m, _disco(1)) == 0)
            if aro.any() and otro[u, v][aro].mean() > (0.5 if visto[i] > 0.6 * s[i] else 0.8):
                mas.append(i)
        if mas:
            letra = letra | np.isin(et, mas)
            lejos = cv2.distanceTransform((~letra).astype(np.uint8), cv2.DIST_L2, 5)
        llena = np.zeros(le.shape, np.uint8)
        cv2.drawContours(llena, cv2.findContours(letra.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], -1, 1, -1)
        hay.append((_pura(tinta), _pura(orilla), letra, otro & (lejos <= g + 1), llena > 0))
    # si una está dentro de la otra, la de fuera es la orilla
    hay.sort(key=lambda a: -sum(a[2][b[4]].sum() / a[2].sum() for b in hay if b is not a))
    return hay[0][:4] if hay else None


def _lama(img, mascara, donde, caja):
    """Redibuja mascara (colocada en la caja `donde`) dentro de una ventana cuadrada alrededor de caja."""
    h, w = img.shape[:2]
    ancho, alto = caja[2] - caja[0], caja[3] - caja[1]
    lado = int(max(ancho, alto) + 2 * max(72, 0.35 * max(ancho, alto)))
    cubo = 512 if lado <= 640 else 768 if lado <= 960 else 1024
    lado = max(lado, cubo)
    cx, cy = (caja[0] + caja[2]) // 2, (caja[1] + caja[3]) // 2
    x0 = int(np.clip(cx - lado // 2, 0, max(0, w - lado)))
    y0 = int(np.clip(cy - lado // 2, 0, max(0, h - lado)))
    x1, y1 = min(w, x0 + lado), min(h, y0 + lado)
    rec, m = img[y0:y1, x0:x1], np.zeros((y1 - y0, x1 - x0), np.uint8)
    a, b, c, d = max(x0, donde[0]), max(y0, donde[1]), min(x1, donde[2]), min(y1, donde[3])
    if c > a and d > b:
        m[b - y0:d - y0, a - x0:c - x0] = mascara[b - donde[1]:d - donde[1], a - donde[0]:c - donde[0]]
    rh, rw = rec.shape[:2]
    bajo, der = lado - rh, lado - rw
    q = cv2.copyMakeBorder(rec, 0, bajo, 0, der, cv2.BORDER_REFLECT_101 if min(rh, rw) > max(bajo, der) else cv2.BORDER_REPLICATE)
    qm = cv2.copyMakeBorder(m, 0, bajo, 0, der, cv2.BORDER_CONSTANT, value=0)
    if lado != cubo:
        q = cv2.resize(q, (cubo, cubo), interpolation=cv2.INTER_AREA)
        qm = cv2.resize(qm, (cubo, cubo), interpolation=cv2.INTER_NEAREST)
    x = q.astype(np.float32).transpose(2, 0, 1)[None] / 255
    mm = (qm > 0).astype(np.float32)[None, None]
    y = ejecutar("lama-manga.onnx", {"image": x * (1 - mm), "mask": mm})[0][0].transpose(1, 2, 0)
    if y.max() <= 2:
        y = y * 255
    y = np.clip(y, 0, 255).astype(np.uint8)
    if lado != cubo:
        y = cv2.resize(y, (lado, lado), interpolation=cv2.INTER_CUBIC)
    y = y[:rh, :rw]
    a = cv2.GaussianBlur((m > 0).astype(np.float32), (0, 0), 0.8)[..., None]
    a = np.maximum(a, (m > 0)[..., None])
    img[y0:y1, x0:x1] = np.clip(rec * (1 - a) + y * a + 0.5, 0, 255).astype(np.uint8)


# (celda, marco, rigor, contexto mínimo): primero trozos grandes, luego los rincones con más exigencia
CELDAS = ((34, 13, 0.27, 0.22), (18, 11, 0.2, 0.22), (10, 9, 0.12, 0.4))


def _copiar_trama(img, m, prohibido, celda=34, marco=13, alcance=95, rigor=0.27, minimo=0.22):
    """Rellena huecos copiando la misma trama de al lado, si encaja casi perfecto.

    Las tramas de puntos son periódicas: una copia desplazada es idéntica al original,
    mientras que una red neuronal las deja borrosas. Trabaja por celdas, empezando por las
    que tienen más contexto. Devuelve lo que no se pudo copiar.
    """
    h, w = img.shape[:2]
    gris = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY).astype(np.float32)
    libre = (prohibido == 0)
    resto = m > 0
    ys, xs = np.nonzero(resto)
    if not len(xs):
        return m
    celdas = [(y, x) for y in range(ys.min(), ys.max() + 1, celda) for x in range(xs.min(), xs.max() + 1, celda)
              if resto[y:y + celda, x:x + celda].any()]
    for _ in range(3):
        contexto = lambda c: libre[max(0, c[0] - marco):c[0] + celda + marco, max(0, c[1] - marco):c[1] + celda + marco].mean()
        fallidas = []
        for y, x in sorted(celdas, key=contexto, reverse=True):
            y0, x0, y1, x1 = max(0, y - marco), max(0, x - marco), min(h, y + celda + marco), min(w, x + celda + marco)
            valido = libre[y0:y1, x0:x1].astype(np.float32)
            if valido.mean() < minimo:
                fallidas.append((y, x))
                continue
            Y0, X0, Y1, X1 = max(0, y0 - alcance), max(0, x0 - alcance), min(h, y1 + alcance), min(w, x1 + alcance)
            molde = gris[y0:y1, x0:x1]
            err = cv2.matchTemplate(gris[Y0:Y1, X0:X1], molde, cv2.TM_SQDIFF, mask=valido)
            err = np.sqrt(np.maximum(np.nan_to_num(err, nan=1e12, posinf=1e12), 0) / valido.sum())
            pieza = np.zeros(valido.shape, bool)
            pieza[y - y0:y - y0 + celda, x - x0:x - x0 + celda] = resto[y:y + celda, x:x + celda]
            sucio = cv2.matchTemplate((~libre[Y0:Y1, X0:X1]).astype(np.float32), pieza.astype(np.float32), cv2.TM_CCORR)
            err[sucio > 0.5] = 1e6
            fy, fx = np.unravel_index(err.argmin(), err.shape)
            if err[fy, fx] > max(5, min(rigor * molde[valido > 0].std(), 30)):
                fallidas.append((y, x))
                continue
            sy, sx = Y0 + fy, X0 + fx
            img[y0:y1, x0:x1][pieza] = img[sy:sy + y1 - y0, sx:sx + x1 - x0][pieza]
            gris[y0:y1, x0:x1][pieza] = gris[sy:sy + y1 - y0, sx:sx + x1 - x0][pieza]
            libre[y0:y1, x0:x1][pieza] = True
            resto[y0:y1, x0:x1][pieza] = False
        if len(fallidas) == len(celdas) or not fallidas:
            break
        celdas = fallidas
    return resto.astype(np.uint8) * 255


def _borde_letras(rec, le, letra):
    """El contorno de un color que rodea a las letras, seguido hasta donde de verdad termina."""
    nucleo = (le > 0.3).astype(np.uint8)
    pegado = (cv2.dilate(nucleo, _disco(3)) > 0) & (nucleo == 0)
    if pegado.sum() < 30:
        return np.zeros(le.shape, np.uint8)
    px = rec[pegado].astype(np.int16)
    color = np.median(px, axis=0)
    if (np.abs(px - color).max(1) < 28).mean() < 0.5:      # no hay un contorno parejo
        return np.zeros(le.shape, np.uint8)
    cerca = cv2.dilate(nucleo, _disco(max(4, letra * 0.24))) > 0
    igual = cerca & (np.abs(rec.astype(np.int16) - color).max(2) < 60)
    # sin los puntitos sueltos de la trama, que pueden ser del mismo color
    igual = cv2.morphologyEx((igual | (nucleo > 0)).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    n, et = cv2.connectedComponents(igual.astype(np.uint8), connectivity=4)
    toca = np.unique(et[(nucleo > 0) & igual])
    return cv2.dilate((np.isin(et, toca[toca > 0])).astype(np.uint8), _disco(2))


def _alto(letras, b):
    """Alto de las mayúsculas en píxeles, medido en las letras mismas: la caja del detector sale al doble o a la mitad."""
    x0, y0, x1, y1 = b.caja
    corto = min(x1 - x0, y1 - y0)
    x0, y0, x1, y1 = _ampliar(b.caja, int(max(4, 0.12 * corto)), letras.shape[1], letras.shape[0])
    q = (letras[y0:y1, x0:x1] > 0.5).astype(np.uint8)
    ys, xs = np.nonzero(q)
    if len(ys) < 20:
        return 0.45 * corto
    if b.forma is None:      # los letreros sueltos suelen ir inclinados: derechos ocupan lo menos posible
        s = slice(None, None, len(ys) // 3000 + 1)
        a = np.radians(np.arange(-24, 25, 2))[:, None]
        p = xs[s] * np.cos(a) + ys[s] * np.sin(a) if b.vertical else ys[s] * np.cos(a) - xs[s] * np.sin(a)
        ancho = np.ptp(np.percentile(p, (2, 98), axis=1), axis=0)
        i = int(ancho.argmin())
        if ancho[i] < 0.93 * ancho[12]:
            h, w = q.shape
            g = cv2.getRotationMatrix2D((w / 2, h / 2), float(np.degrees(a[i, 0])), 1)
            c, t = abs(g[0, 0]), abs(g[0, 1])
            W, H = int(h * t + w * c) + 1, int(h * c + w * t) + 1
            g[:, 2] += (W - w) / 2, (H - h) / 2
            q = cv2.warpAffine(q * 255, g, (W, H)) > 127
    lados = cv2.connectedComponentsWithStats(np.asarray(q, np.uint8), connectivity=8)[2][1:, 2 if b.vertical else 3]
    if not len(lados):
        return 0.45 * corto
    alto = float(np.percentile(lados[lados >= 0.45 * lados.max()], 85))
    return alto if alto > 0.28 * corto or len(b.lineas) > 1 else 0.45 * corto      # solo se vio un pedazo de las letras


def _recuadro(rec, le, caja):
    """El fondo parejo que hay justo detrás de las letras, aunque alrededor haya otra cosa.

    Es el caso de un letrero en un recuadro chico: afuera hay trama o gris, pero las letras están sobre un solo color.
    Devuelve (color, dónde está ese fondo, dónde están las letras, es un recuadro cerrado) o None.
    """
    H, W = le.shape
    x0, y0, x1, y1 = caja
    acostado, largo = x1 - x0 >= y1 - y0, max(x1 - x0, y1 - y0)
    poco = min(1, float(le.max()) / 0.7)      # hay letreros que el detector apenas vio
    if poco < 0.2:
        return None
    zona = le > 0.3 * poco
    zona[:max(0, y0)] = zona[y1:] = zona[:, :max(0, x0)] = zona[:, x1:] = False
    px = rec[zona]
    if len(px) < 100:
        return None
    clave = (px.astype(np.int32) >> 4) @ (256, 16, 1)
    cuenta = np.bincount(clave, minlength=4096)
    colores = []
    for k in cuenta.argsort()[::-1][:8]:
        c = np.median(px[clave == k], axis=0) if cuenta[k] > 0.06 * len(px) else None
        if c is not None and all(np.abs(c - o).max() > 26 for o in colores):
            colores.append(c)
    mejor = None
    for color in colores[:3]:
        igual = np.abs(rec.astype(np.int16) - color).max(2) <= 26
        n, et, st, _ = cv2.connectedComponentsWithStats((~igual).astype(np.uint8), connectivity=8)
        visto = np.bincount(et.ravel(), weights=(le > 0.25 * poco).ravel(), minlength=n)
        X, Y, A, L, s = st.T
        suelta = (X > 0) & (Y > 0) & (X + A < W) & (Y + L < H)
        suelta[0] = False
        vale = suelta & (visto >= 0.15 * s) & (s >= 4)
        for i in np.nonzero(vale & ((A if acostado else L) > 0.62 * largo))[0]:      # muy largo para ser una letra
            m = np.pad((et[Y[i]:Y[i] + L[i], X[i]:X[i] + A[i]] == i).astype(np.uint8), 1)
            q = max(cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], key=cv2.contourArea)
            if cv2.contourArea(q) >= 0.86 * cv2.contourArea(cv2.convexHull(q)):
                if s[i] > 0.4 * cv2.contourArea(q):
                    vale[:] = False      # el recuadro es eso, y este color es el de afuera
                    break
                vale[i] = False      # la línea del recuadro
        if not vale.any():
            continue
        alto = float((L if acostado else A)[vale].max())
        letras = vale[et]
        chicas = vale & (np.maximum(A, L) < 0.3 * alto)
        if chicas.sum() > 3 + 1.2 * (vale & ~chicas).sum():      # los puntitos de una trama
            continue
        if alto < 6 or np.ptp(np.nonzero(letras.any(0 if acostado else 1))[0]) < 0.5 * largo:
            continue
        # sin la trama ni las rayas de afuera, que también tienen huecos de este color
        k = max(5, int(0.6 * alto)) | 1
        parte = cv2.morphologyEx(np.pad((igual | letras).astype(np.uint8), k, mode="edge"), cv2.MORPH_OPEN, np.ones((k, k), np.uint8))[k:-k, k:-k]
        _, ep = cv2.connectedComponents(parte, connectivity=4)
        cuales = np.bincount(ep[letras])
        cuales[0] = 0
        if not cuales.any() or cuales.max() < 0.95 * letras.sum():
            continue
        fondo = ep == cuales.argmax()
        nitido = False      # se ve claramente dónde termina
        cerrado = not (fondo[0].any() or fondo[-1].any() or fondo[:, 0].any() or fondo[:, -1].any())
        if cerrado:      # el contorno que sigue a unas letras no es un recuadro
            q = max(cv2.findContours(fondo.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], key=cv2.contourArea)
            r = cv2.minAreaRect(q)[1]
            orillas = (cv2.dilate(fondo.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & ~fondo
            nitido = (~igual[orillas]).mean() >= 0.95
            if cv2.contourArea(q) < (0.92 if nitido else 0.96) * r[0] * r[1]:
                continue
            if not nitido:
                # no se ve dónde acaba. Entre los puntos de una trama siempre cabe un rectángulo así: tiene que sobrar más margen
                hueco = cv2.distanceTransform(np.pad(igual.astype(np.uint8), 1, mode="edge"), cv2.DIST_L2, 5)[1:-1, 1:-1][~parte.astype(bool)]
                hueco = 2 * float(np.percentile(hueco, 99.5)) if len(hueco) else 0
                (ya, xa), (yb, xb) = np.nonzero(fondo), np.nonzero(letras)
                if max(xb.min() - xa.min(), xa.max() - xb.max(), yb.min() - ya.min(), ya.max() - yb.max()) < hueco + 3 + 0.1 * alto:
                    continue
        if not nitido and cuales.max() < 0.995 * letras.sum():
            continue
        if cerrado:      # sin muescas: ahí se va a escribir
            fondo = cv2.morphologyEx(np.pad(fondo.astype(np.uint8), k), cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))[k:-k, k:-k] > 0
        # letras del mismo porte que quedaron fuera: el texto no está todo sobre este fondo
        otras = suelta & ~vale & (visto > 0.5 * s) & ((L if acostado else A) > 0.6 * alto) & ((A if acostado else L) < 0.62 * largo)
        if s[otras].sum() > 0.1 * letras.sum():
            continue
        if mejor is None or letras.sum() > mejor[2].sum():
            # el color se toma lejos de las letras: pegado a ellas viene alterado por el escaneo
            lejos = fondo & (cv2.dilate(letras.astype(np.uint8), _disco(4)) == 0) & (np.abs(rec.astype(np.int16) - color).max(2) <= 12)
            if lejos.sum() > 60:
                color = np.median(rec[lejos], axis=0)
            mejor = color.astype(np.float32), fondo, letras, cerrado
    return mejor


def _corta(b):
    return len(b.texto.split()) <= 2 and len(b.texto) <= 11


def soltar(bloques, letras, img=None):
    """Un ¡PUM! sobre fondo blanco no está en una burbuja aunque lo parezca: la «burbuja» es la viñeta entera."""
    altos = {id(b): _alto(letras, b) for b in bloques if b.forma is not None}
    normal = np.median(list(altos.values())) if altos else 0
    for b in bloques:
        if b.forma is None or not _corta(b) or b.area <= 5.5 * (b.caja[2] - b.caja[0]) * (b.caja[3] - b.caja[1]):
            continue
        if altos[id(b)] <= 1.3 * normal:
            if img is None:
                continue
            x0, y0, x1, y1 = _ampliar(b.caja, int(max(8, 0.3 * altos[id(b)])), *letras.shape[::-1])
            if not _con_orilla(img[y0:y1, x0:x1], letras[y0:y1, x0:x1], [b.caja[0] - x0, b.caja[1] - y0, b.caja[2] - x0, b.caja[3] - y0]):
                continue
        b.forma = b.burbuja = None


def _completar(rec, le, tinta, caja):
    """En letras muy grandes el detector solo ve un pedazo: se suman enteras las del mismo color que están en su lugar.

    caja: la del texto, dentro de rec.
    """
    igual = (np.abs(rec.astype(np.int16) - tinta).max(2) < 48).astype(np.uint8)
    n, et, st, _ = cv2.connectedComponentsWithStats(igual, connectivity=4)
    visto = np.bincount(et.ravel(), weights=(le > 0.3).ravel(), minlength=n)
    H, W = igual.shape
    x0, y0, x1, y1 = caja
    corto = min(x1 - x0, y1 - y0)
    # lo que sigue más allá de la zona es parte del dibujo
    sueltas = [i for i in range(1, n) if st[i][0] > 0 and st[i][1] > 0 and st[i][0] + st[i][2] < W and st[i][1] + st[i][3] < H]
    grandes = [i for i in sueltas if st[i][3] > 0.35 * corto]
    suma = [i for i in grandes if 0.02 * st[i][4] < visto[i] < 0.97 * st[i][4]]
    a_medias = [st[i][3] for i in suma if visto[i] < 0.6 * st[i][4]]
    if a_medias:      # si a una letra le falta más de la mitad, a sus vecinas pudo no verlas
        alto = max(a_medias)
        for i in set(sueltas) - set(suma):
            x, y, w, h, s = st[i]
            dentro = x >= x0 - 3 and y >= y0 - 3 and x + w <= x1 + 3 and y + h <= y1 + 3
            if dentro and (0.6 * alto < h < 1.4 * alto or (min(w, h) > 0.1 * corto and s > 0.6 * w * h)):
                suma.append(i)
    if suma:
        le[np.isin(et, suma)] = 1


def _tapar_huecos(f, le):
    """Una burbuja no tiene hoyos: si quedó uno donde van las letras es que ahí el detector las vio a medias."""
    n, et, st, _ = cv2.connectedComponentsWithStats((f == 0).astype(np.uint8), connectivity=8)
    H, W = f.shape
    for i in range(1, n):
        x, y, w, h, s = st[i]
        if x > 0 and y > 0 and x + w < W and y + h < H:
            u, v = np.s_[max(0, y - 5):y + h + 5], np.s_[max(0, x - 5):x + w + 5]
            m = (et[u, v] == i).astype(np.uint8)
            if (le[u, v][(cv2.dilate(m, _disco(4)) > 0) & (m == 0)] > 0.25).mean() > 0.4:
                f[u, v][m > 0] = 1
    return f


def borrar(img, bloques, letras):
    """Devuelve la página sin los textos de `bloques`; anota colores en cada bloque."""
    h, w = img.shape[:2]
    res, letras = img.copy(), letras.copy()
    gris = nucleo.color_medio(img) < 2.5
    pendientes = []
    for b in bloques:
        ancho, alto = b.caja[2] - b.caja[0], b.caja[3] - b.caja[1]
        letra = np.median([min(np.linalg.norm(l[1] - l[0]), np.linalg.norm(l[2] - l[1])) for l in b.lineas]) if b.lineas else min(ancho, alto) * 0.5
        b.tam_original = float(letra)
        x0, y0, x1, y1 = _ampliar(b.caja, int(max(8, letra * 0.7)), w, h)
        rec, le = img[y0:y1, x0:x1], letras[y0:y1, x0:x1]
        zona = np.ones(le.shape, bool)
        if b.forma is not None:
            f = _tapar_huecos(b.forma[y0:y1, x0:x1].astype(np.uint8), le)
            f = cv2.copyMakeBorder(f, 1, 1, 1, 1, cv2.BORDER_REPLICATE)
            zona = cv2.erode(f, _disco(max(3, letra * 0.12)))[1:-1, 1:-1] > 0
        cerca = cv2.dilate((le > 0.15).astype(np.uint8), _disco(max(2, letra * 0.1))) > 0
        fondo_px = rec[zona & ~cerca].astype(np.float32)
        if len(fondo_px) < 50:
            fondo_px = rec[~cerca].astype(np.float32) if (~cerca).any() else rec.reshape(-1, 3).astype(np.float32)
        fondo = np.median(fondo_px, axis=0)
        dif = np.abs(fondo_px - fondo).max(1)
        liso = np.percentile(dif, 92) < 14
        suya = [b.caja[0] - x0, b.caja[1] - y0, b.caja[2] - x0, b.caja[3] - y0]
        cuadro = _recuadro(rec, le, suya)
        if cuadro and not cuadro[3] and b.forma is not None and liso and np.abs(cuadro[0] - fondo).max() <= 14:
            cuadro = None
        lejano, fondo = fondo, cuadro[0] if cuadro else fondo
        tinta = _color_texto(rec, np.where(cuadro[2], np.maximum(le, 0.7), 0) if cuadro else le, fondo)
        b.orilla, suelto = None, None
        if b.forma is None or _corta(b):
            con = _con_orilla(rec, le, suya)
            if con and cuadro and cuadro[3] and np.abs(con[1] - cuadro[0]).max() < 40:
                con = None
            if con:
                tinta, b.orilla, cuadro, fondo = con[0], _hex(con[1]), None, lejano
                suelto = con[2] | con[3]
                le[suelto] = 0
                le[con[2]] = 1
                medida = _alto(letras, b)      # sin contar la orilla
                le[suelto] = 1
            elif b.forma is None and not cuadro:
                _completar(rec, le, tinta, suya)
        b.color, b.fondo, b.liso = _hex(tinta), _hex(fondo), bool(liso)
        b.alto = _alto(letras, b) if suelto is None else medida
        if cuadro:
            m = (cuadro[2] | ((le > 0.4) & cuadro[1])).astype(np.uint8)
            m = (cv2.dilate(m, _disco(max(2, letra * 0.09))) > 0) & cuadro[1]
            res[y0:y1, x0:x1][m] = fondo.astype(np.uint8)
            ys, xs = np.nonzero(cuadro[1])
            g = [int(x0 + xs.min()), int(y0 + ys.min()), int(x0 + xs.max() + 1), int(y0 + ys.max() + 1)]
            solo = not any(o is not b and min(o.caja[2], g[2]) > max(o.caja[0], g[0]) and min(o.caja[3], g[3]) > max(o.caja[1], g[1]) for o in bloques)
            if cuadro[3] and solo:      # la traducción va dentro del recuadro
                b.forma = np.zeros((h, w), bool)
                b.forma[y0:y1, x0:x1] = cuadro[1]
                b.burbuja, b.area, b.liso = g, len(ys), True
        elif liso:
            distinto = (np.abs(rec.astype(np.int16) - fondo).max(2) > 16) & zona
            n, et, st, _ = cv2.connectedComponentsWithStats(distinto.astype(np.uint8), connectivity=8)
            toca = np.bincount(et.ravel(), weights=(le > 0.25).ravel(), minlength=n)
            m = np.zeros(le.shape, np.uint8)
            canto = zona & (cv2.erode(np.pad(zona.astype(np.uint8), 1, mode="edge"), _disco(2))[1:-1, 1:-1] == 0)
            en_canto = np.bincount(et.ravel(), weights=canto.ravel(), minlength=n)
            contorno = np.zeros(le.shape, bool)      # trozos de la línea de la burbuja: no se tocan
            for i in range(1, n):
                a, bb, c, d, s = st[i]
                if b.forma is not None and en_canto[i] > 0 and toca[i] < 0.6 * s:
                    contorno |= et == i
                    continue
                en_borde = a == 0 or bb == 0 or a + c >= et.shape[1] or bb + d >= et.shape[0]
                if toca[i] > 0.15 * s or (not en_borde and s < letra * letra * 2 and b.forma is not None):
                    m[et == i] = 1
            m |= ((le > 0.4) & zona).astype(np.uint8)
            m = cv2.dilate(m, _disco(max(2, letra * 0.09))) > 0
            m &= (zona | (le > 0.4)) & (cv2.dilate(contorno.astype(np.uint8), _disco(1)) == 0)
            res[y0:y1, x0:x1][m] = fondo.astype(np.uint8)
        else:
            # el borde blanco que suele rodear a las letras sueltas también se va
            q = cv2.dilate((le > 0.2).astype(np.uint8), _disco(max(3, letra * (0.1 if b.forma is not None else 0.17))))
            if suelto is None:
                q |= _borde_letras(rec, le, letra)
            else:      # ya se sabe dónde terminan letra y orilla: lo que se ve entre ellas ayuda a rehacer el dibujo
                q &= cv2.dilate(suelto.astype(np.uint8), _disco(max(6, letra * 0.2))) == 0
                q |= cv2.dilate(suelto.astype(np.uint8), _disco(3))
            if b.forma is not None:
                q &= zona.astype(np.uint8)
            if q.any():
                pendientes.append((b.caja, (x0, y0, x1, y1), q * 255))
    prohibido = np.zeros((h, w), np.uint8)
    for _, (x0, y0, x1, y1), m in pendientes:
        prohibido[y0:y1, x0:x1] |= m
    for caja, zona, m in pendientes:
        # alrededor queda todo lo que _copiar_trama puede llegar a mirar
        v = _ampliar(zona, 150, w, h)
        m = cv2.copyMakeBorder(m, zona[1] - v[1], v[3] - zona[3], zona[0] - v[0], v[2] - zona[2], cv2.BORDER_CONSTANT, value=0)
        pagina, ocupado = res[v[1]:v[3], v[0]:v[2]], prohibido[v[1]:v[3], v[0]:v[2]]
        for celda, marco, rigor, minimo in CELDAS:
            if m.any():
                antes = m > 0
                m = _copiar_trama(pagina, m, ocupado, celda, marco, rigor=rigor, minimo=minimo)
                ocupado[antes & (m == 0)] = 0
        if not m.any():
            continue
        _lama(res, m, v, caja)
        if gris:
            z = m > 0
            pagina[z] = pagina[z].mean(1, keepdims=True).astype(np.uint8)
    return res
