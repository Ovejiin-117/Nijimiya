"""Construye "Instalar Nijimiya.exe".

El instalador es nuestro (carpeta instalador/): una ventana en C# con el programa comprimido pegado al final. Lo compila Windows, sin instalar nada más.

Uso, desde la carpeta traductor-manga (con Node y Nijimiya ya instalados por instalar.bat):
    %USERPROFILE%\\.traductor-manga\\venv\\Scripts\\python.exe app\\armar.py [carpeta de trabajo]

La carpeta de trabajo debe tener una ruta corta; si no se indica, es C:\\Users\\<tú>\\nijimiya-armar.
"""
import compileall
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from py_compile import PycInvalidationMode

APP = Path(__file__).resolve().parent
RAIZ = APP.parent
BASE = Path.home() / ".traductor-manga"
NO_VAN = ["include", "libs", "tcl", "Scripts", "BUILD", "pythonw.exe", "Lib/idlelib", "Lib/tkinter", "Lib/turtledemo", "Lib/ensurepip", "Lib/test",
          "Lib/lib2to3", "Lib/pydoc_data", "Lib/venv", "Lib/site-packages", "DLLs/tcl86t.dll", "DLLs/tk86t.dll", "DLLs/_tkinter.pyd", "DLLs/_msi.pyd"]
MICROSOFT = ["msvcp140.dll", "msvcp140_1.dll", "msvcp140_2.dll", "msvcp140_atomic_wait.dll", "msvcp140_codecvt_ids.dll", "vcomp140.dll", "concrt140.dll"]


def quitar(p):
    if p.is_dir():
        shutil.rmtree(p)
    else:
        p.unlink(missing_ok=True)


def correr(*orden, en):
    print(">", *orden[:4])
    subprocess.run(orden, cwd=en, check=True, shell=True)


def fuentes(c):
    """Copia lo que se programa: la pantalla, la ventana y el motor."""
    for n in ["src", "electron", "recursos", "programa", "web", "electron-listo"]:
        quitar(c / n)
    for n in ["src", "electron", "recursos"]:
        shutil.copytree(APP / n, c / n)
    for f in APP.iterdir():
        if f.suffix in {".json", ".html", ".ts", ".yml"}:
            shutil.copy2(f, c)
    shutil.copytree(RAIZ / "fuentes", c.parent / "fuentes", dirs_exist_ok=True)      # la hoja de estilo las busca un nivel arriba


def programa(c):
    shutil.copytree(RAIZ / "motor", c / "programa/motor", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(RAIZ / "fuentes", c / "programa/fuentes")
    shutil.copy2(RAIZ / "servidor.py", c / "programa")
    shutil.copytree(c / "web", c / "programa/web")
    quitar(RAIZ / "web")      # la misma pantalla, para quien abre Nijimiya en el navegador con iniciar.bat
    shutil.copytree(c / "web", RAIZ / "web", ignore=shutil.ignore_patterns("arranque*"))


def piezas(c):
    """Python y el traductor, solo con lo que Nijimiya usa."""
    py, ll, ms = c / "python", c / "llama", c / "microsoft"
    if not ms.exists():
        subprocess.run(["uv", "pip", "install", "--quiet", "--target", str(ms), "--python", sys.executable, "msvc-runtime==14.51.36231"], check=True)
    quitar(py)
    quitar(ll)
    shutil.copytree(sys.base_prefix, py, ignore=shutil.ignore_patterns("__pycache__"))
    for n in NO_VAN:
        quitar(py / n)
    for f in (py / "DLLs").glob("_test*"):
        f.unlink()
    shutil.copytree(BASE / "venv/Lib/site-packages", py / "Lib/site-packages", ignore=shutil.ignore_patterns(
        "sympy*", "isympy.py", "mpmath*", "opencv_videoio_ffmpeg*", "__pycache__", "tests", "*.pyi", "*.lib", "*.h", "_virtualenv*"))
    for n in ["transformers", "tools", "quantization", "datasets"]:
        quitar(py / "Lib/site-packages/onnxruntime" / n)
    shutil.copytree(BASE / "llama", ll)
    for f in ll.iterdir():
        if not re.fullmatch(r"LICENSE.*|llama-(server|quantize)(-impl)?\.(exe|dll)|llama(-common)?\.dll|mtmd\.dll|libomp\.dll|ggml(-base|-vulkan|-cpu-.*)?\.dll", f.name):
            f.unlink()
    for d in (py, ll):
        for n in MICROSOFT:
            shutil.copy2(ms / n, d)
    for n in ("vcruntime140.dll", "vcruntime140_1.dll"):
        shutil.copy2(py / n, ll)
    compactar(py)


def compactar(py):
    """Python ya compilado y su biblioteca en un solo archivo: el antivirus revisa muchos menos, y Nijimiya instala y abre antes."""
    lib = py / "Lib"
    compileall.compile_dir(lib, quiet=2, stripdir=str(lib), legacy=True, invalidation_mode=PycInvalidationMode.UNCHECKED_HASH)      # stripdir: sin el nombre de la carpeta donde se armó
    for f in [f for f in lib.rglob("*.py") if "cv2" not in f.parts]:      # OpenCV lee los suyos como texto
        if f.with_suffix(".pyc").exists():
            f.unlink()
    sitio = lib / "site-packages"
    with zipfile.ZipFile(py / "python312.zip", "w") as z:
        for f in sorted(lib.rglob("*")):
            if f.is_file() and sitio not in f.parents:
                z.write(f, f.relative_to(lib))
                f.unlink()
    for d in list(lib.iterdir()):
        if d != sitio:
            quitar(d)


NET = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319"      # viene con Windows


def instalador(s):
    """Comprime el programa, compila la ventana del instalador y los junta en un solo archivo."""
    de, todo, paquete, exe = APP / "instalador", s / "win-unpacked", s / "paquete.7z", s / "Instalar Nijimiya.exe"
    subprocess.run([de / "7za.exe", "a", "-t7z", "-mx=9", "-bso0", "-bsp0", paquete, "."], cwd=todo, check=True)
    return pegar(s, de, [f for f in todo.rglob("*") if f.is_file()], todo, paquete, exe)


def pegar(s, de, archivos, todo, paquete, exe):
    version, modelos = json.loads((APP / "package.json").read_text("utf8"))["version"], json.loads((APP / "modelos.json").read_text("utf8"))
    (s / "Paquete.cs").write_text(f"""[assembly: System.Reflection.AssemblyVersion("{version}")]
static class Paquete {{ public const string Version = "{version}"; public const long Pesa = {sum(f.stat().st_size for f in archivos)}, Descarga = {sum(m["bytes"] for m in modelos)}; public const int Largo = {max(len(str(f.relative_to(todo))) for f in archivos)}; }}
""", "utf8")
    marca, xaml = (APP / "src/Marca.tsx").read_text("utf8"), (de / "Ventana.xaml").read_text("utf8")
    for n in ["ORILLA", "TINTA", "CORAZON"]:
        xaml = xaml.replace("{{%s}}" % n, re.search(rf'const {n} = "([^"]+)"', marca)[1])
    (s / "Ventana.xaml").write_text(xaml, "utf8")
    (s / "7za.exe.gz").write_bytes(gzip.compress((de / "7za.exe").read_bytes(), 9, mtime=0))
    # las letras van como las espera WPF: dentro de «<nombre>.g.resources»
    subprocess.run(["powershell", "-NoProfile", "-Command", f"""$w = New-Object Resources.ResourceWriter '{s / "Instalador.g.resources"}'
        Get-ChildItem '{de / "letras"}' | ForEach-Object {{ $w.AddResource('letras/' + $_.Name, [IO.MemoryStream]::new([IO.File]::ReadAllBytes($_.FullName)), $true) }}; $w.Close()"""], check=True)
    base = s / "Instalador.exe"
    subprocess.run([NET / "csc.exe", "/nologo", "/codepage:65001", "/target:winexe", "/platform:x64", "/optimize", "/warnaserror", f"/out:{base}", f"/win32icon:{APP / 'recursos/icono.ico'}", f"/win32manifest:{de / 'app.manifest'}",
                    f"/lib:{NET / 'WPF'}", "/r:PresentationFramework.dll,PresentationCore.dll,WindowsBase.dll,System.Xaml.dll", f"/res:{s / 'Instalador.g.resources'},Instalador.g.resources", f"/res:{s / 'Ventana.xaml'},Ventana.xaml", f"/res:{s / '7za.exe.gz'},7za.exe.gz",
                    *de.glob("*.cs"), s / "Paquete.cs"], check=True)
    with open(exe, "wb") as a:
        for f in (base, paquete):
            with open(f, "rb") as b:
                shutil.copyfileobj(b, a, 1 << 22)
    return exe


def main():
    c = Path(sys.argv[1] if len(sys.argv) > 1 else Path.home() / "nijimiya-armar").resolve() / "c"
    c.mkdir(parents=True, exist_ok=True)
    solo = sys.argv[2:]      # para repetir un paso: pantalla, piezas o instalador
    if not solo or "pantalla" in solo:
        fuentes(c)
        correr("npm", "ci", "--no-audit", "--no-fund", en=c)      # las versiones exactas de package-lock.json: se arma siempre con lo mismo que se probó
        correr("npx", "tsc", "--noEmit", en=c)
        correr("npx", "tsc", "-p", "electron", en=c)
        correr("npx", "vite", "build", "--logLevel", "warn", en=c)
        programa(c)
    if not solo or "piezas" in solo:
        piezas(c)
    if not solo or "instalador" in solo:
        quitar(c / "instalador")
        correr("npx", "electron-builder", "--win", "--dir", "--publish", "never", en=c)
        print("Listo:", instalador(c / "instalador"))


if __name__ == "__main__":
    main()
