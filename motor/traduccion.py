"""Traduce los diálogos con un modelo local (llama.cpp). Nada sale de la computadora."""
import atexit
import ctypes
import json
import os
import re
import shutil
import socket
import subprocess
import threading
import time
import httpx
from .archivos import Aviso, reemplazar
from .config import BASE, LLAMA, MODELO_COMPRIMIDO, MODELO_TRADUCCION, PUERTO_LLM
from .equipo import plan

URL = f"http://127.0.0.1:{PUERTO_LLM}"
# trust_env=False: sin eso, con un VPN o un intermediario de internet puesto en Windows, los textos irían por él en vez de quedarse aquí
AQUI = {"trust_env": False}
# (idioma, reglas de siempre, reglas que solo se dan si el original dice groserías: mencionarlas de más hace que las invente)
VARIANTES = {
    "latino": ("Latin American Spanish", 'Use "tú" and "ustedes", never "vosotros".', " For swearing avoid words used only in Spain (joder, gilipollas, coger, hostia)."),
    "mexico": ("Mexican Spanish", 'Use "tú" and "ustedes", never "vosotros". Colloquial Mexican register.', " Where the original swears, use Mexican swear words (cabrón, pendejo, chingada madre, mierda), never Spain words (joder, gilipollas, hostia)."),
    "espana": ("European Spanish (Spain)", 'Use "tú" and "vosotros", as in manga published in Spain.', ""),
}
GROSERIA = re.compile(r"fuck|shit|bitch|bastard|\bass(hole)?\b|damn|\bdick|cunt|crap|whore|slut|prick|\bhell\b|piss|クソ|くそ|糞|ちくしょう|畜生|野郎|やろう|てめ|死ね|バカ|馬鹿|ばか|アホ|カス|クズ|ビッチ|ふざけ|ちんこ|まんこ|チンポ|きさま|貴様", re.I)
NOMBRE = {"ja": "Japanese", "en": "English"}
JAPONES = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
# solo lo que diría el modelo al negarse, no lo que dice un personaje: «Lo siento, no lo sabía» es un diálogo normal
NEGATIVA = re.compile(r"(no puedo (traducir|generar|proporcionar)|contenido (inapropiado|explícito|sensible)|\[(censurado|redactado)\]|\bcomo (una )?(ia|inteligencia artificial)\b|\bi (can['’]?t|cannot)\b)", re.I)

GROSERIA_ES = re.compile(r"\b(joder|jod[aeio]\w*|cabr[oó]n\w*|pendej\w+|ching\w+|mierda|put[ao]s?|bastard\w+|carajo|verga|culer\w+|gilipollas|hostia|coño)\b", re.I)
DE_ESPANA = re.compile(r"\b(gilipollas|joder|hostias?|vosotros|vuestr[ao]s?|os|corred|venid|mirad|haced|decid|callad|(?!caos\b|laos\b)\w+aos|(?:mov|pon|met|deten|escond|volv)eos|\w+[áé]is)\b|, t[ií][oa]\b|(?:^|[.!?…¡¿,]\s*)vale\s*[,.!?]", re.I)
_proceso = None
_trabajo = None
_candado = threading.Lock()
A_LA_VEZ = plan().textos      # textos que se traducen al mismo tiempo: cada uno va algo más lento, pero juntos terminan antes
_sin_comprimir = False        # la copia comprimida no se pudo hacer o no abre: se usa el modelo original


def _dispositivos():
    """NVIDIA primero, luego el resto; vacío = solo procesador."""
    try:
        s = subprocess.run([str(LLAMA), "--list-devices"], capture_output=True, text=True, timeout=40, creationflags=0x08000000).stdout
    except Exception:
        return []
    d = re.findall(r"^\s+(\w+\d+):\s*(.+?)\s*\(\d+ MiB, (\d+) MiB free", s, re.M)
    return [(x[0], int(x[2])) for x in sorted(d, key=lambda x: "nvidia" not in x[1].lower())]


def _comprimir():
    """Hace la copia comprimida del modelo. Tarda cerca de un minuto y solo pasa la primera vez."""
    compresor, parte = LLAMA.with_name("llama-quantize.exe"), MODELO_COMPRIMIDO.with_suffix(".parte")
    pesa = MODELO_TRADUCCION.stat().st_size
    if not compresor.exists() or shutil.disk_usage(MODELO_COMPRIMIDO.parent).free < pesa + 2_000_000_000:
        return False
    try:
        with open(BASE / "comprimir.log", "w") as reg:
            p = subprocess.Popen([str(compresor), "--allow-requantize", str(MODELO_TRADUCCION), str(parte), "Q3_K_S", str(min(8, os.cpu_count() or 4))],
                                 stdout=reg, stderr=subprocess.STDOUT, creationflags=0x08000000)
        _atar(p)
        try:
            bien = p.wait(900) == 0
        finally:
            p.kill()
        if bien and parte.stat().st_size > pesa * 0.6:
            reemplazar(parte, MODELO_COMPRIMIDO)
            return True
    except (OSError, subprocess.TimeoutExpired):
        pass
    parte.unlink(missing_ok=True)
    return False


def _modelos():
    """El modelo que conviene en esta computadora y, si falla, el original."""
    global _sin_comprimir
    if plan().comprimido and not _sin_comprimir and "TRADUCTOR_MANGA_LLM" not in os.environ:
        if MODELO_COMPRIMIDO.exists() or _comprimir():
            yield MODELO_COMPRIMIDO
            detener()
            MODELO_COMPRIMIDO.unlink(missing_ok=True)      # no abrió: se hará de nuevo la próxima vez
        _sin_comprimir = True
    yield MODELO_TRADUCCION


def _repartos(disp, modelo):
    """Formas de cargar el modelo, de la más rápida a la más segura."""
    pesa = modelo.stat().st_size / 2**20 + 700 + 275 * (A_LA_VEZ - 2)
    r = []
    if disp:
        nombre, libre = disp[0]
        otros = sum(m for _, m in disp[1:])
        if libre > pesa + 500:
            r.append(["-dev", nombre, "-ngl", "99"])
        elif libre > 1500:
            # lo que quepa en la primera tarjeta y el resto en el procesador: más rápido que usar dos tarjetas,
            # y la otra queda libre para borrar páginas al mismo tiempo
            # (33 partes; si se pasa de memoria va a la mitad de velocidad, por eso el margen)
            r.append(["-dev", nombre, "-ngl", str(int((libre - 350) / (modelo.stat().st_size / 2**20 / 33 + 8.5 * (A_LA_VEZ + 1))))])
        if libre - 900 + otros > pesa * 1.1:
            a = max(0.05, min(0.95, (libre - 900) / pesa))
            partes = [a] + [(1 - a) * m / otros for _, m in disp[1:]] if otros else [1]
            r.append(["-dev", ",".join(n for n, _ in disp), "-ngl", "99", "-ts", ",".join(f"{x:.2f}" for x in partes)])
    return r + [["-dev", "none", "-ngl", "0"]]


def _atar(proceso):
    """Windows cierra el traductor cuando se cierra Nijimiya, aunque sea de golpe."""
    try:
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.CreateJobObjectW.restype = ctypes.c_void_p

        class Basico(ctypes.Structure):
            _fields_ = [("a", ctypes.c_int64), ("b", ctypes.c_int64), ("limites", ctypes.c_uint32), ("c", ctypes.c_size_t), ("d", ctypes.c_size_t),
                        ("e", ctypes.c_uint32), ("f", ctypes.c_size_t), ("g", ctypes.c_uint32), ("h", ctypes.c_uint32)]

        class Extendido(ctypes.Structure):
            _fields_ = [("basico", Basico), ("io", ctypes.c_uint64 * 6), ("m", ctypes.c_size_t * 4)]

        global _trabajo
        if _trabajo is None:
            _trabajo = k.CreateJobObjectW(None, None)
            info = Extendido()
            info.basico.limites = 0x2000      # KILL_ON_JOB_CLOSE
            k.SetInformationJobObject(ctypes.c_void_p(_trabajo), 9, ctypes.byref(info), ctypes.sizeof(info))
        k.AssignProcessToJobObject(ctypes.c_void_p(_trabajo), ctypes.c_void_p(int(proceso._handle)))
    except Exception:
        pass


def vivo():
    if _proceso is None or _proceso.poll() is not None:
        return False      # sin proceso no hay a quién preguntar (y Windows tarda 2 s en decirlo)
    try:
        return httpx.get(URL + "/health", timeout=2, **AQUI).status_code == 200
    except httpx.HTTPError:
        return False


def _ocupado():
    """Otro programa contesta en el lugar del traductor."""
    try:
        socket.create_connection(("127.0.0.1", PUERTO_LLM), 0.4).close()
        return True
    except OSError:
        return False


def iniciar(espera=240):
    """Arranca el modelo si no está listo. Tarda unos 20 s la primera vez."""
    global _proceso, _ultimo
    with _candado:
        if _proceso and _proceso.poll() is None and vivo():
            return
        if not MODELO_TRADUCCION.exists():
            raise Aviso("Falta el modelo que traduce. Cierra Nijimiya y ábrelo otra vez para descargarlo.")
        for modelo, reparto in ((m, r) for m in _modelos() for r in _repartos(_dispositivos(), m)):
            detener()
            if _ocupado():
                raise Aviso("Otro programa está usando el lugar del traductor. Cierra Nijimiya y ábrelo otra vez.")
            # -cram 0: sin eso guarda en memoria los textos ya traducidos, hasta 8 GB, y en una cola larga ahoga la computadora
            orden = [str(LLAMA), "-m", str(modelo), "-c", str(2048 * (A_LA_VEZ + 1)), "-np", str(A_LA_VEZ), "-kvu", "-cram", "0", "--port", str(PUERTO_LLM),
                     "--host", "127.0.0.1", "--jinja", "-fa", "on"] + reparto
            try:      # el registro de la vez anterior explica por qué se cayó
                reemplazar(BASE / "traductor.log", BASE / "traductor.anterior.log")
            except OSError:
                pass
            with open(BASE / "traductor.log", "w") as reg:
                _proceso = subprocess.Popen(orden, stdout=reg, stderr=subprocess.STDOUT, creationflags=0x08000000)
            _atar(_proceso)
            _ultimo = time.time()
            fin = _ultimo + espera
            while time.time() < fin and _proceso.poll() is None:
                if vivo():
                    return
                time.sleep(0.4)
        raise Aviso("El traductor no pudo arrancar. Cierra otros programas pesados y reintenta esta página.")      # por qué, en traductor.log


@atexit.register
def detener():
    global _proceso
    if _proceso and _proceso.poll() is None:
        _proceso.terminate()
        try:
            _proceso.wait(8)
        except subprocess.TimeoutExpired:
            _proceso.kill()
    _proceso = None


SIN_RESPUESTA = 90      # segundos sin una sola palabra nueva: el traductor está colgado
_sitios = threading.BoundedSemaphore(A_LA_VEZ)
_pidiendo = 0
_ultimo = time.time()


def _pedir(prompt, claves, temperatura, tope, top_p=0.6):
    """Pide una traducción. Si el traductor se cuelga o se cae, lo reinicia y lo intenta una vez más."""
    global _ultimo, _pidiendo
    with _sitios:
        with _candado:
            _pidiendo += 1
        try:
            for intento in range(2):
                este = _proceso
                try:
                    return _preguntar(prompt, claves, temperatura, tope, top_p)
                except (httpx.TransportError, httpx.HTTPStatusError) as e:
                    if isinstance(e, httpx.HTTPStatusError) and e.response.status_code < 500:      # está bien, pero no acepta este texto: reiniciarlo no sirve
                        print("El traductor no aceptó un texto:", e, flush=True)
                        raise Aviso("El traductor no pudo con un texto de esta página. Reinténtala.") from None
                    with _candado:
                        if _proceso is este:      # si no, quien pedía al mismo tiempo ya lo reinició
                            detener()
                    if intento:
                        raise Aviso("El traductor dejó de responder. Cierra otros programas pesados y reintenta esta página.")
                    iniciar()
        finally:
            with _candado:
                _pidiendo -= 1
                _ultimo = time.time()


def descansar(segundos):
    """Suelta la memoria (unos 6 GB) si nadie ha pedido nada en ese tiempo. Se vuelve a cargar solo."""
    with _candado:
        if _proceso and not _pidiendo and time.time() - _ultimo > segundos:
            detener()


def _preguntar(prompt, claves, temperatura, tope, top_p):
    """claves: los nombres de las respuestas que se quieren, o cuántas: así contesta con una lista, que tiene menos que escribir y sale antes."""
    if isinstance(claves, int):
        esquema = {"type": "array", "items": {"type": "string"}, "minItems": claves, "maxItems": claves}
    else:
        esquema = {"type": "object", "properties": {k: {"type": "string"} for k in claves}, "required": claves, "additionalProperties": False}
    pedido = {
        "stream": True,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": temperatura, "top_p": top_p, "top_k": 20 if top_p < 0.8 else 60, "repeat_penalty": 1.05, "max_tokens": tope, "cache_prompt": True,
        "response_format": {"type": "json_schema", "json_schema": {"name": "textos", "schema": esquema}},
    }
    texto = ""
    with httpx.stream("POST", URL + "/v1/chat/completions", timeout=httpx.Timeout(10, read=SIN_RESPUESTA), json=pedido, **AQUI) as r:
        r.raise_for_status()
        for linea in r.iter_lines():
            if linea.startswith("data: {"):
                trozo = json.loads(linea[6:]).get("choices") or [{}]
                texto += trozo[0].get("delta", {}).get("content") or ""
    try:
        d = json.loads(texto)
        return [str(v) for v in d] if isinstance(claves, int) else {k: str(v) for k, v in d.items() if k in claves}
    except (ValueError, KeyError, AttributeError):
        return [] if isinstance(claves, int) else {}


def _normal(t):
    """MAYÚSCULAS de cómic a frase normal: el modelo traduce mejor así."""
    letras = [c for c in t if c.isalpha()]
    if len(letras) < 2 or sum(c.isupper() for c in letras) < 0.8 * len(letras):
        return t
    t = re.sub(r"(^|[.!?]\s+|\.\.\.\s*)([\"'(]*)([a-z])", lambda m: m[1] + m[2] + m[3].upper(), t.lower())
    return re.sub(r"\bi(?=$|[ ',.!?])", "I", t)


def pulir(t, original=""):
    """Arregla puntuación española y restos típicos del modelo."""
    t = re.sub(r"\s+", " ", t).strip().strip("「」『』").strip()
    if t.startswith('"') and t.endswith('"') and t.count('"') == 2 and '"' not in original:
        t = t[1:-1]
    t = t.replace("...", "…").replace("。", ".").replace("、", ", ").replace("！", "!").replace("？", "?")
    t = re.sub(r"…{2,}", "…", t)
    t = re.sub(r"\s+([!?,.;:…])", r"\1", t)
    t = re.sub(r"([¿¡])\s+", r"\1", t)
    t = re.sub(r"([!?])[.,](?=\s|$)", r"\1", t)
    # signos sin pareja o repetidos de más: "¿¡Oye, qué tal?" -> "¿Oye, qué tal?"
    for abre, cierra in ("¡!", "¿?"):
        if abre in t and cierra not in t:      # si el original lo lleva, solo faltó cerrarlo
            t = t.rstrip(" .") + cierra if re.search(rf"[{cierra}{'！' if cierra == '!' else '？'}]", original) else t.replace(abre, "")
        doble = re.search(rf"[{cierra}！？]{{2}}", original) if cierra == "!" else None
        t = re.sub(rf"\{cierra}{{2,}}", cierra * (2 if doble else 1), t)
        t = re.sub(rf"\{abre}{{2,}}", abre, t)
    t = re.sub(r"¡([^¡!]*)!!", r"¡¡\1!!", t)
    # una sola frase que se exclama en el original y salió sin signos
    if re.fullmatch(r"[^.!?…。！？]+[!！]+", original.strip()) and re.fullmatch(r"[^.!?…¡¿]+\.?", t):
        t = "¡" + t[:1].upper() + t[1:].rstrip(".") + "!"
    # abre lo que se cierra: "Qué haces?" -> "¿Qué haces?"
    partes = re.split(r"(?<=[.!?…])\s+", t)
    for i, p in enumerate(partes):
        cierre = re.search(r"[!?]+$", p)
        if cierre:
            antes = " ".join(partes[:i])      # "¡Corre… corre!" ya abrió en el trozo anterior
            falta = "".join(a for a, c in ("¡!", "¿?") if c in cierre[0] and a not in p and antes.count(a) <= antes.count(c))
            if falta:
                m = re.match(r"^[…\"(—-]*\s*", p)
                p = m[0] + falta + p[m.end():]
        partes[i] = p
    t = " ".join(partes)
    return t[:1].upper() + t[1:] if t[:1].isalpha() and not original.startswith(("…", "...")) else t


def _de_aqui(t, variante):
    """En español de América, lo que el modelo a veces dice como en España."""
    if variante == "espana":
        return t
    t = re.sub(r"\b(qué|quién|cómo|dónde|cuándo) (?:coño|cojones)\b", r"\1 carajos", t, flags=re.I)
    return re.sub(r"¿vale\?", "¿sí?", t)


def _dudosa(orig, t, idioma):
    if not t.strip() or JAPONES.search(t) or NEGATIVA.search(t):
        return True
    if len(orig) > 14 and re.sub(r"\W", "", orig).lower() == re.sub(r"\W", "", t).lower():
        return True
    largo = len(orig) * (4.2 if idioma == "ja" else 1.9) + 28
    return len(t) > largo


def _otra_redaccion(texto, original, idioma, destino, reglas, glosario, ctx, actual):
    """Tres traducciones fieles de una vez; se queda con la primera distinta de la actual que no invente nada."""
    fijos = "".join(f"\nAlways translate `{a}` as `{b}`." for a, b in (glosario or {}).items() if a.strip() and b.strip() and a.lower() in texto.lower())
    contexto = f"\nPrevious dialogue, only for context:\n{ctx}\n" if ctx else ""
    prompt = f"""Translate this {NOMBRE[idioma]} manga line into `{destino}` in three different ways: `a`, `b` and `c`. All three keep the exact meaning, tone and strength of the original, sound like natural spoken dialogue and are equally short, but use different words or word order. Add nothing that is not in the original. {reglas}{fijos}
{contexto}
Current translation, do not repeat it: {actual}

Line: {texto}"""
    igual = lambda x, y: re.sub(r"\W", "", x).lower() == re.sub(r"\W", "", y).lower()
    for calor in (0.5, 0.9):
        d = _pedir(prompt, ["a", "b", "c"], calor, 500, 0.9)
        for k in "bca":      # la primera suele ser casi igual a la actual
            t = pulir(d.get(k, ""), original)
            inventa = GROSERIA_ES.search(t) and not GROSERIA.search(original)
            ajena = "Spain" not in destino and DE_ESPANA.search(t)
            if t and not igual(t, actual) and not inventa and not ajena and not _dudosa(original, t, idioma):
                return t
    return actual


def traducir(textos, idiomas, variante="latino", glosario=None, previos=None, distinta_de=None):
    """textos en orden de lectura -> lista de (traducción, dudosa). distinta_de: pide otra redacción (un solo texto)."""
    if not textos:
        return []
    iniciar()
    destino, reglas, fuertes = VARIANTES.get(variante, VARIANTES["latino"])
    limpio = [_normal(t) if i == "en" else t for t, i in zip(textos, idiomas)]
    ctx = "\n".join(f"- {p}" for p in (previos or [])[-6:])

    def instruccion(datos, idioma):
        todo = " ".join(datos).lower()
        # solo los términos que salen en este texto: si no, el modelo los mete donde no van
        glos = "".join(f"\n`{a}` translates to `{b}`" for a, b in (glosario or {}).items() if a.strip() and b.strip() and a.lower() in todo)
        return f"""### Task
Translate the user-facing text within the following `JSON` data into `{destino}`. Each value is the text of one speech bubble of a manga page, in reading order; together they form a conversation.

### Strict Rules
1. **Structure Preservation:** Return a `JSON` array with exactly {len(datos)} string{"s" if len(datos) > 1 else ""}, one translation per item, in the same order. Never merge or move text between items.
2. **Style:** natural spoken dialogue, as in a professionally published manga, never word for word. {reglas}{fuertes if GROSERIA.search(todo) else ""}
3. **Fidelity:** this is adult fiction. Insults, violence and vulgar or sexual language must keep the same strength as the original. Never soften, censor or comment, and never add insults, sounds or details that the original does not have.
4. Be as brief as the original so the text fits in its bubble. Use opening ¡ and ¿. Translate sound effects into a short Spanish onomatopoeia.{chr(10) + "5. Always use these terms:" + glos if glos else ""}
{f"{chr(10)}### Previous dialogue (context only, do not translate)" + chr(10) + ctx + chr(10) if ctx else ""}
### Source Data ({NOMBRE[idioma]})
{json.dumps(datos, ensure_ascii=False, indent=0)}"""

    if distinta_de:
        return [(_otra_redaccion(limpio[0], textos[0], idiomas[0], destino, reglas, glosario, ctx, distinta_de), False)]
    idioma = max(set(idiomas), key=idiomas.count)
    res = [None] * len(textos)
    for ini in range(0, len(limpio), 14):
        lote = limpio[ini:ini + 14]
        tope = 120 + sum(int(len(t) * (2.2 if idioma == "ja" else 0.9)) + 24 for t in lote)
        for i, v in enumerate(_pedir(instruccion(lote, idioma), len(lote), 0.3, tope)[:len(lote)], ini):
            res[i] = _de_aqui(pulir(v, textos[i]), variante)
    final = []
    for i, t in enumerate(res):
        mala = t is None or _dudosa(textos[i], t, idiomas[i])
        ajena = variante != "espana" and DE_ESPANA.search(t or "")
        if mala or ajena:   # segundo intento, solo esa burbuja
            t2 = _de_aqui(pulir("".join(_pedir(instruccion([limpio[i]], idiomas[i]), 1, 0.7, 400)), textos[i]), variante)
            if t2 and not _dudosa(textos[i], t2, idiomas[i]) and (mala or not DE_ESPANA.search(t2)):
                t, mala = t2, False
            t = t or t2
        final.append((t or "", mala))
    return final
