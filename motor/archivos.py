"""Leer y guardar en disco: datos, imágenes y archivos ZIP."""
import json
import os
import re
import time
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 160_000_000
COMPRIMIDOS = {".zip", ".cbz"}
# cuántas veces crece una imagen al trabajar con ella: se guardan el original, la página limpia y la traducida, sin perder calidad, y el ZIP terminado
CRECE = {".jpg": 11, ".jpeg": 11, ".webp": 17, ".avif": 26, ".png": 4, ".gif": 5, ".bmp": 1.9}
IMAGENES = set(CRECE)


class Aviso(RuntimeError):
    """Un problema que se le puede contar tal cual a la persona. Lo demás se queda en el registro."""


def leer(p: Path):
    """Datos guardados. Si está dañado da ValueError. Si Windows no deja leerlo en este momento, se insiste un poco."""
    for espera in (0.03, 0.1, 0.3, 1, 2):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except PermissionError:
            time.sleep(espera)
    return json.loads(p.read_text(encoding="utf-8"))


def copia(p: Path):
    """Dónde se guarda la segunda copia de un archivo que no se puede perder."""
    return p.with_name(p.stem + ".copia" + p.suffix)


def leer_seguro(p: Path, vale):
    """Los datos de p o, si está dañado, los de su copia. None si ninguno sirve. vale: comprueba que sean lo que se espera."""
    cerrado = None
    for f in (p, copia(p)):
        try:
            if vale(d := leer(f)):
                return d
        except (FileNotFoundError, ValueError, KeyError, TypeError, AttributeError):
            continue
        except OSError as e:      # no se deja leer, que no es lo mismo que estar dañado: darlo por perdido borraría algo bueno
            cerrado = e
    if cerrado:
        raise cerrado
    return None


def guardar_seguro(p: Path, d):
    guardar(p, d)
    guardar(copia(p), d)


def guardar(p: Path, d):
    t = p.with_suffix(".tmp")
    with open(t, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())      # un apagón no deja el archivo a medias
    reemplazar(t, p)


def reemplazar(nuevo: Path, p: Path):
    """Pone un archivo en lugar de otro. Windows lo impide mientras alguien (el antivirus, por ejemplo) lo está leyendo: se insiste un poco."""
    for espera in (0.03, 0.1, 0.3, 1, 2):
        try:
            return nuevo.replace(p)
        except PermissionError:
            time.sleep(espera)
    nuevo.replace(p)


def orden_natural(s):
    return [int(x) if x.isdecimal() else x.lower() for x in re.split(r"(\d+)", s)]


PESO_MAYOR, MAS_HOJAS = 80_000_000, 9999


def hojas(z: zipfile.ZipFile):
    """Las imágenes de un ZIP en orden de lectura, y aparte las que no se pueden usar: pesan demasiado, o ya son más de las que caben en un manga."""
    todas = sorted((i for i in z.infolist() if Path(i.filename).suffix.lower() in IMAGENES and not i.is_dir() and "__MACOSX" not in i.filename), key=lambda i: orden_natural(i.filename))
    caben = [i for i in todas if i.file_size < PESO_MAYOR]
    return caben[:MAS_HOJAS], [i for i in todas if i.file_size >= PESO_MAYOR] + caben[MAS_HOJAS:]


def nombre_hoja(n, cuantas):
    """«007», o «0007» si son más de 999: así cualquier lector las pone en orden."""
    return str(n).zfill(max(3, len(str(cuantas))))


def imagenes_de(nombre, archivo, malos):
    """Nombre y contenido de una imagen suelta, o de todas las de un ZIP o CBZ."""
    ext = Path(nombre).suffix.lower()
    if ext in COMPRIMIDOS:
        with zipfile.ZipFile(archivo) as z:
            usa, fuera = hojas(z)
            malos += [Path(i.filename).name for i in fuera]
            for i in usa:
                try:
                    yield Path(i.filename).name, z.read(i)
                except Exception:
                    malos.append(Path(i.filename).name)   # una hoja dañada no tira el capítulo entero
    elif ext in IMAGENES:
        yield Path(nombre).name, archivo.read()


def abrir(archivo):
    """Imagen en gris o en color, derecha y sin transparencias."""
    im = ImageOps.exif_transpose(Image.open(archivo))
    if im.mode.startswith("I"):      # 16 bits por punto: Pillow dejaría en blanco todos los grises
        im = Image.fromarray((np.clip(np.asarray(im), 0, 65535).astype(np.uint16) >> 8).astype(np.uint8))
    if im.mode in ("RGBA", "LA", "PA", "P"):
        im = im.convert("RGBA")
        im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im)
    return im.convert("L" if im.mode in ("1", "L") else "RGB")


def mini(im):
    im = im.convert("RGB")
    if im.height > im.width * 1.6:
        im = im.crop((0, 0, im.width, int(im.width * 1.45)))
    im.thumbnail((260, 380), Image.LANCZOS, reducing_gap=2)
    return im
