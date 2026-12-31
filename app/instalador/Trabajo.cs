// Lo que hace el instalador, sin ventana: elegir carpeta, instalar, pasar los mangas y quitar.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

/// Donde está instalado ahora. Vieja: lo puso el instalador de antes (hasta la 1.9), que repartía las cosas en varias carpetas.
class Puesta {
    public string Carpeta, Programa, Version, Quitador; public bool Vieja;
    /// Si en la pantalla se eligió oscuro.
    public bool Oscuro { get { try { return File.ReadAllText(Path.Combine(Nijimiya.Datos(this), "tema.json")).Contains("oscuro"); } catch (Exception) { return false; /* no lo ha elegido */ } } }
}
class Avance { public double Parte; public string Texto; }
/// Un problema que se le puede contar tal cual a la persona.
class Problema : Exception { public Problema(string m) : base(m) { } }
/// Lo que se sabe de una carpeta antes de usarla.
class Lugar { public string Ruta, Mal, Nota; public long Libre, Total, Falta, /* de lo que se descarga */ Baja; }

static class Nijimiya {
    public const string GUID = "5bba6e4d-a979-51bb-aa94-bedc6a68c772";      // no debe cambiar: por él, una versión reemplaza a la otra
    public const string APP = "local.nijimiya.app", AVISOS = "{64013057-F4ED-4FEA-87E6-AF1C499F5A30}";      // los mismos que en electron/main.ts
    const string ANOTADO = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + GUID;
    const string PROGRAMA = "Programa", DATOS = "Datos", MANGAS = "Mangas de Nijimiya", QUITAR = "Quitar Nijimiya.exe";      // también en electron/rutas.ts
    public const long COPIA = 3400000000;      // el modelo comprimido, que se hace en algunas computadoras
    /// Lo que Nijimiya guarda en Datos. Al quitar no se borra nada que no esté aquí.
    static readonly string[] APUNTES = { "ventana", "ventana.json", "tema.json", "nijimiya.log", "nijimiya.anterior.log", "traductor.log", "traductor.anterior.log", "comprimir.log" };

    public static readonly string Yo = Assembly.GetExecutingAssembly().Location;
    static readonly string Casa = Environment.GetEnvironmentVariable("USERPROFILE");
    static string Escritorio { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolderOption.Create), "Nijimiya.lnk"); } }
    static string Inicio { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs, Environment.SpecialFolderOption.Create), "Nijimiya.lnk"); } }
    public static bool HayEscritorio { get { return File.Exists(Escritorio); } }

    // ---------- el paquete: va pegado al final de este mismo archivo ----------
    static long corte = -1;
    /// Dónde termina el instalador y empieza el paquete. 0: no trae paquete, así que es «Quitar Nijimiya».
    public static long Corte { get {
        if (corte >= 0) return corte;
        using (var f = new BinaryReader(new FileStream(Yo, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))) {
            f.BaseStream.Position = 0x3c; int pe = f.ReadInt32();
            f.BaseStream.Position = pe + 6; int partes = f.ReadUInt16();
            f.BaseStream.Position = pe + 20; int extra = f.ReadUInt16();
            long fin = 0;
            for (int i = 0; i < partes; i++) { f.BaseStream.Position = pe + 24 + extra + 40 * i + 16; long mide = f.ReadUInt32(), desde = f.ReadUInt32(); fin = Math.Max(fin, desde + mide); }
            return corte = f.BaseStream.Length > fin + 1000 ? fin : 0;
        }
    } }

    // ---------- lo que ya hay ----------
    public static Puesta Actual() {
        using (var k = Registry.CurrentUser.OpenSubKey(ANOTADO)) {
            if (k == null) return null;
            var orden = Regex.Match((string)k.GetValue("UninstallString") ?? "", "^\"([^\"]+)\"");
            if (!orden.Success) return null;
            string q = orden.Groups[1].Value, programa = Path.GetDirectoryName(q);
            bool nueva = Path.GetFileName(q) == QUITAR;
            if (!Directory.Exists(programa)) return null;      // la borraron a mano
            return new Puesta { Programa = programa, Carpeta = nueva ? Path.GetDirectoryName(programa) : null, Version = (string)k.GetValue("DisplayVersion") ?? "", Quitador = q, Vieja = !nueva };
        }
    }
    public static string Datos(Puesta p) { return p.Vieja ? Path.Combine(Casa, ".traductor-manga") : Path.Combine(p.Carpeta, DATOS); }
    public static Puesta EnCarpeta(string carpeta) { return new Puesta { Carpeta = carpeta, Programa = Path.Combine(carpeta, PROGRAMA), Quitador = Yo, Version = "" }; }

    static bool HayAlgo(string p) { return File.Exists(p) || (Directory.Exists(p) && Directory.EnumerateFileSystemEntries(p).Any()); }
    static bool ConLibrero(string c) { return HayAlgo(Path.Combine(c, DATOS, "mangas")) || HayAlgo(Path.Combine(c, DATOS, "models")) || HayAlgo(Path.Combine(c, MANGAS)); }
    static bool EsNuestra(string c) { return File.Exists(Path.Combine(c, PROGRAMA, "Nijimiya.exe")) || ConLibrero(c) || Directory.Exists(Path.Combine(c, PROGRAMA + ".nuevo")); /* se fue la luz a media instalación */ }

    /// Lo que hay que pasar a la carpeta nueva: de dónde y a dónde.
    static List<KeyValuePair<string, string>> PorPasar(Puesta antes, string carpeta) {
        var r = new List<KeyValuePair<string, string>>();
        bool junta = antes != null && !antes.Vieja;
        string datos = junta ? Path.Combine(antes.Carpeta, DATOS) : Path.Combine(Casa, ".traductor-manga"), arriba = junta ? antes.Carpeta : Casa, nuevos = Path.Combine(carpeta, DATOS);
        if (string.Equals(datos, nuevos, StringComparison.OrdinalIgnoreCase)) return r;
        var estantes = new List<string> { MANGAS };
        var cosas = new List<string> { "models", "mangas" };
        cosas.AddRange(APUNTES);
        if (Directory.Exists(datos)) foreach (string f in Directory.GetFiles(datos, "*.log")) {      // una versión con otro nombre: Nijimiya termina de cambiarlo al abrir (electron/antes.ts)
            string n = Path.GetFileName(f), nombre = Regex.Match(n, "^[a-z]+").Value;
            if (cosas.Contains(n) || nombre == "") continue;
            cosas.Add(n); estantes.Add("Mangas de " + nombre);
        }
        // dos libreros no se mezclan: el de antes se queda donde está. Pero si aquí solo hay ZIP y allá ya no, es un cambio que se quedó a medias: se termina
        bool choca = HayAlgo(Path.Combine(nuevos, "mangas")) || (HayAlgo(Path.Combine(carpeta, MANGAS)) && estantes.Any(e => HayAlgo(Path.Combine(arriba, e))));
        foreach (string c in cosas) if (HayAlgo(Path.Combine(datos, c)) && !HayAlgo(Path.Combine(nuevos, c)) && !(choca && c != "models")) r.Add(new KeyValuePair<string, string>(Path.Combine(datos, c), Path.Combine(nuevos, c)));
        if (!choca) foreach (string e in estantes.Distinct(StringComparer.OrdinalIgnoreCase)) if (HayAlgo(Path.Combine(arriba, e))) r.Add(new KeyValuePair<string, string>(Path.Combine(arriba, e), Path.Combine(carpeta, e)));
        return r.OrderBy(p => Path.GetFileName(p.Key) == "mangas" ? 1 : 0).ToList();      // el librero al final: si ya está allá, todo lo demás también
    }
    /// ¿Hay un librero que se pasará a esa carpeta?
    public static bool TraeLibrero(Puesta antes, string carpeta) { return PorPasar(antes, carpeta).Any(p => Path.GetFileName(p.Key) == "mangas" || Path.GetFileName(p.Key).StartsWith("Mangas de ")); }

    public static long Pesa(string p) {
        try {
            if (File.Exists(p)) return new FileInfo(p).Length;
            return Directory.Exists(p) ? new DirectoryInfo(p).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) : 0;
        } catch (Exception) { return 0; }
    }
    public static long PesaModelos(string carpeta) { return Pesa(Path.Combine(carpeta, DATOS, "models")); }
    public static long PesaMangas(string carpeta) { return Vacio(carpeta) ? 0 : Pesa(Path.Combine(carpeta, DATOS, "mangas")) + Pesa(Path.Combine(carpeta, MANGAS)); }
    /// Un librero sin estrenar: solo está lo que Nijimiya escribe al abrir, sin mangas ni etiquetas de la persona. Ante la duda, no está vacío.
    static bool Vacio(string carpeta) {
        string d = Path.Combine(carpeta, DATOS, "mangas"), z = Path.Combine(carpeta, MANGAS);
        try {
            if (Directory.Exists(z) && Directory.EnumerateFiles(z, "*", SearchOption.AllDirectories).Any()) return false;
            if (!Directory.Exists(d)) return true;
            foreach (string f in Directory.EnumerateFileSystemEntries(d)) {
                string n = Path.GetFileName(f);
                if (n == "cola" || n == "paginas-al-dia") continue;
                if (n != "etiquetas.json" && n != "etiquetas.copia.json") return false;
                if (!Regex.IsMatch(File.ReadAllText(f), "^\\s*\\{\\s*\"version\":\\s*\\d+,\\s*\"grupos\":\\s*\\[\\],\\s*\"etiquetas\":\\s*\\[\\]\\s*\\}\\s*$")) return false;
            }
            return true;
        } catch (Exception) { return false; }
    }
    public static int CuantosMangas(string carpeta) {
        string d = Path.Combine(carpeta, DATOS, "mangas");
        return Directory.Exists(d) ? Directory.GetDirectories(d).Count(x => Regex.IsMatch(Path.GetFileName(x), "^[0-9a-f]{10}$")) : 0;
    }

    // ---------- elegir la carpeta ----------
    public static string Recomendada { get { return Libre(Path.Combine(Casa, "Nijimiya")); } }
    static string Libre(string c) {
        string r = c;
        for (int i = 2; HayAlgo(r) && !EsNuestra(r); i++) r = c + " " + i;
        return r;
    }
    static bool Dentro(string p, string de) { return !string.IsNullOrEmpty(de) && (p.TrimEnd('\\') + "\\").StartsWith(de.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase); }

    /// Revisa la carpeta escrita o elegida y dice cuál se va a usar: si ahí ya hay otras cosas, Nijimiya hace la suya adentro.
    public static Lugar Revisar(string escrita, Puesta antes) {
        var l = new Lugar { Ruta = (escrita ?? "").Trim().Trim('"').Replace('/', '\\') };
        if (l.Ruta.StartsWith(@"\\")) { l.Mal = "Elige una carpeta de esta computadora, no de la red."; return l; }
        if (!Regex.IsMatch(l.Ruta, @"^[A-Za-z]:(\\|$)")) { l.Mal = "Escribe la carpeta completa, por ejemplo " + Recomendada + "."; return l; }
        if (l.Ruta.Length == 2) l.Ruta += "\\";
        if (l.Ruta.Substring(2).IndexOfAny(new[] { '<', '>', ':', '"', '|', '?', '*' }) >= 0 || l.Ruta.Any(c => c < 32)) { l.Mal = "El nombre de una carpeta no puede llevar  < > : \" | ? *"; return l; }
        try { l.Ruta = Path.GetFullPath(l.Ruta); } catch (Exception) { l.Mal = "Windows no acepta ese nombre de carpeta."; return l; }
        if (l.Ruta.Length > 3) l.Ruta = l.Ruta.TrimEnd('\\');
        if (File.Exists(l.Ruta)) { l.Mal = "Eso es un archivo. Elige una carpeta."; return l; }
        string pedida = l.Ruta;
        try {
            if (l.Ruta.Length == 3 || (HayAlgo(l.Ruta) && !EsNuestra(l.Ruta))) l.Ruta = Libre(Path.Combine(l.Ruta, "Nijimiya"));
            var d = new DriveInfo(l.Ruta.Substring(0, 1));
            if (!d.IsReady) { l.Mal = "No encuentro el disco " + d.Name.Substring(0, 2) + "."; return l; }
            if (d.DriveType == DriveType.Network || d.DriveType == DriveType.CDRom) { l.Mal = "Elige un disco de esta computadora."; return l; }
            if (d.DriveFormat.StartsWith("FAT")) { l.Mal = "El disco " + d.Name.Substring(0, 2) + " no acepta archivos tan grandes como los que usa Nijimiya. Elige otro."; return l; }
            l.Libre = d.AvailableFreeSpace; l.Total = d.TotalSize;
            if (d.DriveType == DriveType.Removable) l.Nota = "Es una memoria que se puede desconectar. Nijimiya solo abrirá cuando esté puesta.";
        } catch (UnauthorizedAccessException) { l.Mal = "Windows no deja entrar a esa carpeta. Elige otra."; return l; }
        catch (IOException) { l.Mal = "No se puede usar ese disco. Elige otro."; return l; }
        if (l.Ruta.Length + PROGRAMA.Length + 2 + Paquete.Largo > 255 || l.Ruta.Length > 110) { l.Mal = "Esa carpeta tiene un nombre demasiado largo para Windows. Elige una más corta."; return l; }
        if (antes != null && !antes.Vieja && !string.Equals(antes.Carpeta, l.Ruta, StringComparison.OrdinalIgnoreCase) && (Dentro(l.Ruta, antes.Carpeta) || Dentro(antes.Carpeta, l.Ruta)) || antes != null && antes.Vieja && Dentro(l.Ruta, antes.Programa)) { l.Mal = "Elige una carpeta que no esté dentro de la que Nijimiya ya usa."; return l; }
        if (Dentro(l.Ruta, Environment.GetFolderPath(Environment.SpecialFolder.Windows)) || Dentro(l.Ruta, Environment.GetEnvironmentVariable("ProgramFiles")) || Dentro(l.Ruta, Environment.GetEnvironmentVariable("ProgramFiles(x86)"))) { l.Mal = "Windows protege esa carpeta y Nijimiya no podría guardar tus mangas ahí. Elige otra."; return l; }

        // lo que cabe: lo que falta por descargar, más lo que se copie desde otro disco
        var pasa = PorPasar(antes, l.Ruta);
        long yaBajado = PesaModelos(l.Ruta) + pasa.Where(p => Path.GetFileName(p.Key) == "models").Sum(p => Pesa(p.Key));
        l.Baja = Math.Max(0, Paquete.Descarga - yaBajado);
        l.Falta = Paquete.Pesa + Math.Max(0, Paquete.Descarga + COPIA - yaBajado) + pasa.Where(p => p.Key[0] != l.Ruta[0]).Sum(p => Pesa(p.Key));
        if (l.Libre < l.Falta + 1000000000) { l.Mal = "Ahí no cabe: hacen falta " + Gb(l.Falta + 1000000000) + " y solo hay " + Gb(l.Libre) + " libres."; return l; }

        if (ConLibrero(l.Ruta) && (antes == null || antes.Vieja)) l.Nota = "Aquí ya está tu librero de antes. Nijimiya lo va a usar.";
        else if (TraeLibrero(antes, l.Ruta) && (antes == null || antes.Vieja)) l.Nota = "Encontré tu librero de antes. Se pasa a esta carpeta, con todos tus mangas.";
        else if (new[] { "OneDrive", "OneDriveConsumer", "OneDriveCommercial" }.Any(v => Dentro(l.Ruta, Environment.GetEnvironmentVariable(v)))) l.Nota = "OneDrive sube a internet lo que hay en esa carpeta, y Nijimiya ocupa varios GB. Conviene elegir otra.";
        else if (l.Nota == null && pedida != l.Ruta) l.Nota = "Queda en su propia carpeta: " + l.Ruta;
        return l;
    }

    /// La última comprobación: escribir de verdad. No deja rastro.
    public static bool SePuedeEscribir(string carpeta) {
        var hechas = new Stack<string>();
        try {
            for (string c = carpeta; !Directory.Exists(c); c = Path.GetDirectoryName(c)) hechas.Push(c);
            Directory.CreateDirectory(carpeta);
            string f = Path.Combine(carpeta, "nijimiya-prueba.tmp");
            File.WriteAllText(f, "a"); File.Delete(f);
            return true;
        } catch (Exception) { return false; }
        finally { foreach (string c in hechas.Reverse()) try { Directory.Delete(c); } catch (Exception) { } }
    }

    // ---------- lo que está abierto ----------
    static List<Process> Abiertos(string programa) {
        var r = new List<Process>();
        foreach (var p in Process.GetProcesses()) {
            var s = new StringBuilder(1024); int n = s.Capacity; IntPtr h = Sistema.OpenProcess(0x1000, false, p.Id);
            if (h == IntPtr.Zero) continue;
            bool sabe = Sistema.QueryFullProcessImageName(h, 0, s, ref n);
            Sistema.CloseHandle(h);
            if (sabe && Dentro(s.ToString(), programa) && !string.Equals(s.ToString(), Yo, StringComparison.OrdinalIgnoreCase)) r.Add(p);
        }
        return r;
    }
    public static bool EstaAbierto(Puesta p) { return p != null && Abiertos(p.Programa).Count > 0; }
    /// Se lo pide a su ventana, como si se pulsara la X. Si está traduciendo, Nijimiya pregunta antes.
    public static bool Cerrar(Puesta p, int segundos) {
        foreach (var x in Abiertos(p.Programa)) try { x.CloseMainWindow(); } catch (Exception) { }
        for (int i = 0; i < segundos * 5; i++) { if (Abiertos(p.Programa).Count == 0) return true; Thread.Sleep(200); }
        return false;
    }

    // ---------- instalar ----------
    /// Si falla y esto es cierto, todo quedó como estaba. Si no, hay que volver a intentarlo para terminar.
    public static bool Intacto;
    /// Quedó algo en la carpeta de antes, porque otro programa lo tiene abierto. Ya está copiado en la nueva.
    public static bool Quedo;
    const string PASANDO = ".pasando";      // lo que se copia de otro disco lleva este nombre hasta que está completo
    public static void Instalar(string carpeta, Puesta antes, bool escritorio, string tema, Action<Avance> avisa, CancellationToken alto) {
        string nuevo = Path.Combine(carpeta, PROGRAMA + ".nuevo"), viejo = Path.Combine(carpeta, PROGRAMA + ".viejo"), programa = Path.Combine(carpeta, PROGRAMA);
        var creadas = new Stack<string>();
        for (string c = carpeta; !Directory.Exists(c); c = Path.GetDirectoryName(c)) creadas.Push(c);
        var pasa = PorPasar(antes, carpeta);
        var copia = pasa.Where(p => char.ToUpper(p.Key[0]) != char.ToUpper(p.Value[0])).ToList();      // de otro disco: se copia, y lo de allá se borra solo al final
        long porCopiar = copia.Sum(p => Pesa(p.Key));
        var hechas = new Stack<KeyValuePair<string, string>>();      // lo que ya se pasó, por si hay que regresarlo
        double tajada = (double)Paquete.Pesa * 3 / (Paquete.Pesa * 3 + porCopiar);      // descomprimir es más lento que copiar
        bool puesto = false; Intacto = true; Quedo = false;
        try {
            long pide = Paquete.Pesa + porCopiar + 200000000, hay = Libres(carpeta);
            if (hay < pide) throw new Problema("No cabe: en el disco " + carpeta.Substring(0, 2) + " hacen falta " + Peso(pide) + " libres y hay " + Peso(hay) + ".");
            foreach (var p in pasa) if (Path.GetFileName(p.Key).StartsWith("Mangas de ") && !copia.Contains(p) && Abierto(p.Key) != null) throw new Problema(EnUso(p.Key));      // mejor saberlo ya que dentro de un minuto
            Directory.CreateDirectory(carpeta);
            Borrar(nuevo); if (Directory.Exists(programa)) Borrar(viejo); else if (Directory.Exists(viejo)) Directory.Move(viejo, programa);
            avisa(new Avance { Parte = 0, Texto = "Acomodando el programa" });
            Sacar(nuevo, n => avisa(new Avance { Parte = n * tajada, Texto = "Acomodando el programa" }), alto);
            if (!File.Exists(Path.Combine(nuevo, "Nijimiya.exe"))) throw new Problema("El instalador está incompleto. Vuelve a descargarlo.");
            using (var de = new FileStream(Yo, FileMode.Open, FileAccess.Read, FileShare.Read)) using (var a = File.Create(Path.Combine(nuevo, QUITAR))) {
                var b = new byte[65536]; long falta = Corte;
                while (falta > 0) { int n = de.Read(b, 0, (int)Math.Min(b.Length, falta)); a.Write(b, 0, n); falta -= n; }
            }
            long va = 0;
            foreach (var p in copia) { Borrar(p.Value + PASANDO); Copiar(p.Key, p.Value + PASANDO, n => { va += n; avisa(new Avance { Parte = tajada + (1 - tajada) * va / Math.Max(1, porCopiar), Texto = "Pasando tus mangas a su nuevo lugar" }); }, alto); }
            alto.ThrowIfCancellationRequested();

            // desde aquí ya no se puede cancelar: son unos segundos
            avisa(new Avance { Parte = 1, Texto = "Últimos detalles" });
            // primero tus cosas: si otro programa tiene algo abierto, se regresa lo que ya pasó y la carpeta de antes sigue sirviendo
            foreach (var p in pasa) { var va1 = copia.Contains(p) ? new KeyValuePair<string, string>(p.Value + PASANDO, p.Value) : p; Pasar(va1.Key, va1.Value); hechas.Push(va1); }
            if (Directory.Exists(programa)) Intentar(() => Directory.Move(programa, viejo));
            try { Intentar(() => Directory.Move(nuevo, programa)); } catch (Exception) { if (Directory.Exists(viejo)) Directory.Move(viejo, programa); throw; }
            puesto = true; Intacto = false;
            Directory.CreateDirectory(Path.Combine(carpeta, DATOS));      // por ella, Nijimiya sabe que todo va junto
            if (antes != null && antes.Vieja) QuitarVieja(antes);
            Anotar(carpeta);      // desde aquí, Windows abre la nueva
            if (tema != null) try { File.WriteAllText(Path.Combine(carpeta, DATOS, "tema.json"), "\"" + tema + "\""); } catch (Exception) { /* se elige otra vez en la pantalla */ }
            Borrar(viejo);
            foreach (var p in copia) if (!Borrar(p.Key)) Quedo = true;
            if (antes != null && !antes.Vieja && !string.Equals(antes.Carpeta, carpeta, StringComparison.OrdinalIgnoreCase)) {
                if (!Borrar(antes.Programa)) Quedo = true;
                Borrar(Path.Combine(antes.Carpeta, "Nijimiya.lnk"));
                SiVacia(Path.Combine(antes.Carpeta, DATOS)); SiVacia(Path.Combine(antes.Carpeta, MANGAS)); SiVacia(antes.Carpeta);
            }
            if (antes == null || antes.Vieja) SiVacia(Path.Combine(Casa, ".traductor-manga"));
            string exe = Path.Combine(programa, "Nijimiya.exe");
            foreach (string l in new[] { Path.Combine(carpeta, "Nijimiya.lnk"), Inicio, Escritorio }) try { if (l != Escritorio || escritorio) Sistema.Acceso(l, exe); else Borrar(l); } catch (Exception) { /* sin un acceso directo, Nijimiya abre igual */ }
            Sistema.Refrescar();
        } catch (Exception) {
            if (!puesto) {      // como si nada hubiera pasado
                while (hechas.Count > 0) {
                    var p = hechas.Pop();
                    try { Intentar(() => Directory.Move(p.Value, p.Key)); } catch (Exception) { Intacto = false; break; }      // lo que falta se queda allá, junto: al reintentar se termina
                }
                Borrar(nuevo);
                foreach (var p in copia) Borrar(p.Value + PASANDO);
                SiVacia(Path.Combine(carpeta, DATOS));
                foreach (string c in creadas.Reverse()) SiVacia(c);
            }
            throw;
        }
    }

    static void Anotar(string carpeta) {
        string programa = Path.Combine(carpeta, PROGRAMA), quitar = "\"" + Path.Combine(programa, QUITAR) + "\"";
        using (var k = Registry.CurrentUser.CreateSubKey(ANOTADO)) {
            foreach (string v in k.GetValueNames()) k.DeleteValue(v);
            k.SetValue("DisplayName", "Nijimiya"); k.SetValue("DisplayVersion", Paquete.Version); k.SetValue("Publisher", "Nijimiya");
            k.SetValue("DisplayIcon", Path.Combine(programa, "Nijimiya.exe") + ",0"); k.SetValue("InstallLocation", carpeta);
            k.SetValue("UninstallString", quitar); k.SetValue("QuietUninstallString", quitar + " /S");
            k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd")); k.SetValue("EstimatedSize", (int)(Paquete.Pesa / 1024), RegistryValueKind.DWord);
            k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    /// Descomprime el paquete que trae este archivo.
    static void Sacar(string donde, Action<double> avisa, CancellationToken alto) {
        string temp = Path.Combine(Path.GetTempPath(), "nijimiya-" + Guid.NewGuid().ToString("N").Substring(0, 8)), siete = Path.Combine(temp, "7za.exe");
        Directory.CreateDirectory(temp);
        try {
            using (var de = new GZipStream(Assembly.GetExecutingAssembly().GetManifestResourceStream("7za.exe.gz"), CompressionMode.Decompress)) using (var a = File.Create(siete)) de.CopyTo(a);
            var p = Process.Start(new ProcessStartInfo(siete, "x \"" + Yo + "\" -t7z -y -bso0 -bse2 -bsp1 -o\"" + donde + "\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = temp });
            using (alto.Register(() => { try { p.Kill(); } catch (Exception) { } })) {
                p.StandardError.ReadToEndAsync();      // en inglés, y a nadie le sirve; pero hay que leerlo para que no se atore
                var s = new StringBuilder(); int c;
                while ((c = p.StandardOutput.Read()) >= 0) {
                    if (c != '%') { if (char.IsDigit((char)c)) s.Append((char)c); else s.Clear(); continue; }
                    int n; if (int.TryParse(s.ToString(), out n)) avisa(Math.Min(1, n / 100.0));
                    s.Clear();
                }
                p.WaitForExit();
                alto.ThrowIfCancellationRequested();
                if (p.ExitCode == 8) throw new Problema("No alcanzó la memoria. Cierra otros programas y vuelve a intentarlo.");
                if (p.ExitCode != 0 && Libres(donde) < Math.Max(Paquete.Pesa - Pesa(donde), 5000000)) throw new Problema("Se llenó el disco. Libera espacio y vuelve a intentarlo.");      // el aviso de Windows cambia con el idioma: mejor medir
                if (p.ExitCode != 0) throw new Problema("No se pudo descomprimir el programa. Puede que el instalador esté dañado o que el antivirus lo haya detenido. Descárgalo otra vez.");
            }
        } finally { Borrar(temp); }
    }

    /// Las versiones de antes traen su propio desinstalador. En silencio, no toca los mangas ni lo descargado.
    static void QuitarVieja(Puesta p) {
        try {
            var x = Process.Start(new ProcessStartInfo(p.Quitador, "/S /KEEP_APP_DATA /currentuser _?=" + p.Programa) { UseShellExecute = false });
            if (!x.WaitForExit(120000)) x.Kill();
        } catch (Exception) { /* no está: se quita a mano */ }
        if (File.Exists(Path.Combine(p.Programa, "resources", "app.asar")) || File.Exists(p.Quitador)) Borrar(p.Programa); else SiVacia(p.Programa);
        Registry.CurrentUser.DeleteSubKeyTree(@"Software\" + GUID, false);
    }

    // ---------- quitar ----------
    /// Devuelve lo que no se pudo borrar porque otro programa lo tiene abierto.
    public static List<string> Quitar(string carpeta, bool modelos, bool mangas, Action<Avance> avisa) {
        string datos = Path.Combine(carpeta, DATOS);
        var fuera = new List<string> { Path.Combine(carpeta, "Nijimiya.lnk"), Path.Combine(carpeta, PROGRAMA), Path.Combine(carpeta, PROGRAMA + ".nuevo"), Path.Combine(carpeta, PROGRAMA + ".viejo") };
        fuera.AddRange(APUNTES.Select(a => Path.Combine(datos, a)));
        if (modelos) fuera.Add(Path.Combine(datos, "models"));
        if (mangas) { fuera.Add(Path.Combine(datos, "mangas")); fuera.Add(Path.Combine(carpeta, MANGAS)); }
        var quedan = new List<string>();
        for (int i = 0; i < fuera.Count; i++) {
            avisa(new Avance { Parte = (double)i / fuera.Count, Texto = "Guardando todo en su caja" });
            if (!Borrar(fuera[i])) quedan.Add(fuera[i]);
        }
        SiVacia(datos); SiVacia(carpeta);
        foreach (string l in new[] { Escritorio, Inicio }) if (Sistema.ApuntaA(l, carpeta)) Borrar(l);
        Registry.CurrentUser.DeleteSubKeyTree(ANOTADO, false);
        // lo que Windows anotó para poder mostrar los avisos
        Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\CLSID\" + AVISOS, false);
        Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\AppUserModelId\" + APP, false);
        Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\" + APP, false);
        Sistema.Refrescar();
        avisa(new Avance { Parte = 1, Texto = "" });
        return quedan;
    }

    // ---------- archivos ----------
    static long Libres(string p) { try { return new DriveInfo(p.Substring(0, 1)).AvailableFreeSpace; } catch (Exception) { return long.MaxValue; /* no se sabe: que lo intente */ } }
    /// Cambia algo de carpeta en el mismo disco. Si no puede, dice qué hay que cerrar.
    static void Pasar(string de, string a) {
        Directory.CreateDirectory(Path.GetDirectoryName(a));
        if (Directory.Exists(a)) Directory.Delete(a);      // vacía: si tuviera algo, no estaría en la lista
        try { Intentar(() => Directory.Move(de, a)); } catch (IOException) { throw new Problema(EnUso(de)); } catch (UnauthorizedAccessException) { throw new Problema(EnUso(de)); }
    }
    static string EnUso(string p) {
        string f = Abierto(p);
        return f != null ? "Otro programa tiene abierto «" + f + "». Ciérralo y vuelve a intentarlo." : "La carpeta «" + Path.GetFileName(p).Replace(PASANDO, "") + "», o algo de adentro, está abierta en otra ventana o en otro programa. Ciérrala y vuelve a intentarlo.";
    }
    /// El primer archivo de esa carpeta que otro programa tiene abierto.
    static string Abierto(string p) {
        try {
            foreach (string f in File.Exists(p) ? new[] { p } : Directory.EnumerateFiles(p, "*", SearchOption.AllDirectories))
                try { using (new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.None)) { } } catch (IOException e) { if ((e.HResult & 0xffff) == 32) return Path.GetFileName(f); } catch (UnauthorizedAccessException) { }
        } catch (Exception) { /* no se puede mirar: se sabrá al pasarla */ }
        return null;
    }
    static void Intentar(Action f) {      // el antivirus puede tener un archivo tomado un momento
        for (int i = 0; ; i++) try { f(); return; } catch (IOException) { if (i > 24) throw; Thread.Sleep(200); } catch (UnauthorizedAccessException) { if (i > 24) throw; Thread.Sleep(200); }
    }
    /// Borra un archivo o una carpeta entera. Si algo está abierto en otro programa, borra lo demás y devuelve false.
    static bool Borrar(string p) {
        for (int i = 0; i < 8; i++) {
            if (!File.Exists(p) && !Directory.Exists(p)) return true;
            if (i > 0) Thread.Sleep(250);
            Vaciar(p);
        }
        return !File.Exists(p) && !Directory.Exists(p);
    }
    static void Vaciar(string p) {
        try {
            if (File.Exists(p)) { File.SetAttributes(p, FileAttributes.Normal); File.Delete(p); return; }
            var d = new DirectoryInfo(p);
            if (!d.Attributes.HasFlag(FileAttributes.ReparsePoint)) foreach (string x in Directory.GetFileSystemEntries(p)) Vaciar(x);      // un enlace a otra carpeta se quita sin entrar en ella
            Directory.Delete(p);
        } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
    static void SiVacia(string p) { try { if (Directory.Exists(p) && !Directory.EnumerateFileSystemEntries(p).Any()) Directory.Delete(p); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
    static void Copiar(string de, string a, Action<long> avisa, CancellationToken alto) {
        alto.ThrowIfCancellationRequested();
        if (Directory.Exists(de)) {
            Directory.CreateDirectory(a);
            foreach (string x in Directory.GetFileSystemEntries(de)) Copiar(x, Path.Combine(a, Path.GetFileName(x)), avisa, alto);
            return;
        }
        Directory.CreateDirectory(Path.GetDirectoryName(a));
        using (var x = new FileStream(de, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var y = File.Create(a)) {
            var b = new byte[1 << 20]; int n;
            while ((n = x.Read(b, 0, b.Length)) > 0) { alto.ThrowIfCancellationRequested(); y.Write(b, 0, n); avisa(n); }
        }
        File.SetLastWriteTimeUtc(a, File.GetLastWriteTimeUtc(de));
    }
    public static string Gb(long b) { return (b / 1e9).ToString(b < 1e10 ? "0.0" : "0", System.Globalization.CultureInfo.InvariantCulture).Replace(".", ",") + " GB"; }
    public static string Peso(long b) { return b >= 1e9 ? Gb(b) : b < 1e6 ? "menos de 1 MB" : Math.Round(b / 1e6) + " MB"; }
}
