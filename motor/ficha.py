"""Autor, historia y etiquetas de un manga, sacados del nombre de su archivo o de la ficha que traen algunos CBZ.

Los nombres suelen venir así: «(Evento) [Grupo (Autor)] Título (Serie) [Idioma]» o «Título v03 (2019) (Digital)»."""
import re
import zipfile
from xml.etree import ElementTree

from .etiquetas import llano

RAROS = str.maketrans("［］（）【】", "[]()[]")
# lo que va entre paréntesis o corchetes y no es una persona ni una serie
RUIDO = re.compile(r"[\W\d_]*|c\d+|(?:english|ingles|spanish|espanol|latino|castellano|japanese|japones|korean|coreano|chinese|chino|portuguese|portugues|french|german|italian|russian|eng|esp|spa|jap|jpn|jp|en|es|ja|kr|cn)"
                   r"|(?:.*\b)?(?:digital|raws?|web|rip|hd|hq|ongoing|completed?|completo|decensored|uncensored|sin censura|full color|a color|oneshot|one-shot|edition|edicion|sample|cbz|zip|v\d+|vol\.? ?\d+)(?:\b.*)?"
                   r"|.*(?:scan|fansub|translat|traduc).*")
TOMO = re.compile(r"^(.*?\w.*?)[\s,\-–:(\[]+(?:(?:vol(?:ume|umen)?|tomo|cap(?:[ií]tulo)?|chap(?:ter)?|ch)[\s.]*|[vc#])\d+", re.I)
TOMO_JA = re.compile(r"^(.*?\w.*?)[\s,\-–:]*第?\d+[巻話]")
# las mismas que en src/biblioteca.ts (partesDe), en el mismo orden: la carpeta y el librero deben juntar los mismos volúmenes
NUMERO = [re.compile(p, re.I) for p in (r"(?:(?<![^\W_])(?:(?:vol(?:umen|ume)?|tomo|cap(?:[ií]tulo)?|chap(?:ter)?|ch|parte)[\s._]*|[vc])|#)[0-9]+", r"第?[0-9]+[巻話]", r"\s[0-9]{1,3}\s*$")]
CAMPOS = {"Writer": "autor", "Penciller": "autor", "Series": "serie", "Genre": "etiqueta", "Tags": "etiqueta"}


def _es_ruido(s):
    return bool(RUIDO.fullmatch(llano(s).strip()))


def partir(s):
    return [x for x in (re.sub(r"\s+", " ", x).strip() for x in re.split(r"[,、;]", s)) if x]


def del_nombre(nombre):
    """(título limpio, {clase: [nombres]}). Si el nombre no dice nada, lo devuelve igual."""
    t = re.sub(r"\s+", " ", nombre[:250].translate(RAROS).replace("_", " ")).strip()
    d, titulo = {}, nombre
    resto = re.sub(r"^(?:\([^()]*\) ?)+(?=\[)", "", t)      # el evento donde salió
    while (m := re.match(r"\[([^\[\]]+)\] ?(.+)", resto)) and _es_ruido(m[1]):
        resto = m[2]
    if m:
        g = re.fullmatch(r"(.+?) ?\(([^()]+)\)", m[1].strip())
        d["autor"] = partir(g[2] if g else m[1])
        limpio = re.sub(r"(?: ?[\[{][^\[\]{}]*[\]}])+$", "", m[2]).strip()
        while s := re.fullmatch(r"(.*\S) ?\(([^()]+)\)", limpio):
            limpio = s[1]
            if not _es_ruido(s[2]):
                d["serie"] = [s[2].strip()]      # completa: es el nombre de su carpeta
                break
        if re.search(r"\w", limpio):
            titulo = resto = limpio
    if "serie" not in d and (s := TOMO.match(resto) or TOMO_JA.match(resto)):
        serie = s[1].strip(" -–:,.([")
        if re.search(r"[^\W\d_]", serie) and "[" not in serie:
            d["serie"] = [serie]
            if "autor" not in d:      # sin el año, «Digital» y quién lo escaneó
                titulo = resto
                while (r := re.fullmatch(r"(.*\S) ?[(\[]([^()\[\]]+)[)\]]", titulo)) and _es_ruido(r[2]):
                    titulo = r[1]
    return titulo, {k: v for k, v in d.items() if v}


def historia_de(nombre):
    """La historia a la que pertenece un manga según su nombre: «Capitán Nube Vol. 2» y «Capitán Nube 3» son de «Capitán Nube»; un manga suelto, de sí mismo."""
    titulo, d = del_nombre(nombre)
    if "serie" in d:
        return d["serie"][0]
    m = next((m for p in NUMERO if (m := p.search(titulo))), None)
    return m and re.sub(r"[\s_,\-–:·(\[]+$", "", titulo[:m.start()]) or titulo


def del_zip(archivo):
    """Lo que dice ComicInfo.xml, la ficha que ponen los programas de cómics. Vacío si no la trae o está mal."""
    d = {}
    try:
        with zipfile.ZipFile(archivo) as z:
            i = next((i for i in z.infolist() if i.filename.rsplit("/", 1)[-1].lower() == "comicinfo.xml" and i.file_size < 1_000_000), None)
            x = z.read(i) if i else b""
        if x and b"<!" not in x.replace(b"<!--", b""):      # sin definiciones raras, que solo sirven para trabar programas
            raiz = ElementTree.fromstring(x)
            for campo, clase in CAMPOS.items():
                dice = raiz.findtext(campo) or ""
                for n in [re.sub(r"\s+", " ", dice).strip()] if clase == "serie" else partir(dice):
                    if n and n not in d.setdefault(clase, []):
                        d[clase].append(n)
    except Exception:      # es un extra: nunca impide abrir el manga
        return {}
    return {k: v for k, v in d.items() if v}
