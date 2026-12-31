// La ventana del instalador, y también la de quitar Nijimiya: es el mismo programa, sin el paquete.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using System.Windows.Shell;
using System.Windows.Threading;
using Microsoft.Win32;
using Path = System.IO.Path;

[assembly: AssemblyTitle("Instalar Nijimiya")]
[assembly: AssemblyProduct("Nijimiya")]
[assembly: AssemblyCompany("Nijimiya")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8", FrameworkDisplayName = ".NET Framework 4.8")]

static class Entrada {
    static string Dato(string[] a, string nombre) { int i = Array.IndexOf(a, nombre); return i >= 0 && i + 1 < a.Length ? a[i + 1] : null; }

    [STAThread]
    static int Main(string[] a) {
        bool quitar = Nijimiya.Corte == 0;
        string carpeta = Dato(a, "--carpeta");
        if (quitar && carpeta == null) {      // está dentro de lo que va a borrar: sigue desde una copia
            carpeta = Path.GetDirectoryName(Path.GetDirectoryName(Nijimiya.Yo));
            string temp = Path.Combine(Path.GetTempPath(), "nijimiya-" + Guid.NewGuid().ToString("N").Substring(0, 8)), copia = Path.Combine(temp, "Quitar Nijimiya.exe");
            Directory.CreateDirectory(temp); File.Copy(Nijimiya.Yo, copia);
            Process.Start(new ProcessStartInfo(copia, "--carpeta \"" + carpeta + "\"" + (a.Contains("/S") ? " /S" : "")) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
            return 0;      // sin esperarla: mientras este siga abierto, no se puede borrar
        }
        try {
            if (quitar && a.Contains("/S")) {      // si lo quita otro programa no hay a quién preguntarle: los mangas y lo descargado se quedan
                var p = Nijimiya.EnCarpeta(carpeta);
                if (Nijimiya.EstaAbierto(p) && !Nijimiya.Cerrar(p, 15)) return 2;
                return Nijimiya.Quitar(carpeta, false, false, x => { }).Count == 0 ? 0 : 1;
            }
            bool primero;
            using (new Mutex(true, "Nijimiya-instalador", out primero)) {
                if (!primero) {      // ya está abierto: se muestra ese
                    foreach (var x in Process.GetProcesses()) if (x.MainWindowTitle == "Instalar Nijimiya" || x.MainWindowTitle == "Quitar Nijimiya") { Sistema.ShowWindow(x.MainWindowHandle, 9); Sistema.SetForegroundWindow(x.MainWindowHandle); }
                    return 0;
                }
                var app = new Application();
                app.DispatcherUnhandledException += (s, e) => { e.Handled = true; MessageBox.Show("Algo no salió bien:\n\n" + e.Exception.Message, "Nijimiya", MessageBoxButton.OK, MessageBoxImage.Warning); };
                SynchronizationContext.SetSynchronizationContext(new DispatcherSynchronizationContext());      // la ventana empieza a trabajar antes de mostrarse
                return app.Run(new Ventana(quitar ? carpeta : null));
            }
        } finally {
            if (quitar) Process.Start(new ProcessStartInfo("cmd.exe", "/d /c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + Path.GetDirectoryName(Nijimiya.Yo) + "\"") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath() });
        }
    }
}

class Ventana : Window {
    static readonly string[,] COLORES = {      // claro, oscuro: los mismos que app/src/estilo.css
        { "Pared", "#ffffff", "#1b191d" }, { "Lado", "#f7f6f8", "#141215" }, { "Papel", "#ffffff", "#242126" }, { "Entrada", "#ffffff", "#161417" }, { "Campo", "#f1eff2", "#2a272c" }, { "Campo2", "#e6e3e8", "#37333a" },
        { "Linea", "#e2dfe4", "#38343b" }, { "Raya", "#98929c", "#77707b" }, { "Borde", "#8f8993", "#7d7681" }, { "Madera", "#e9e6eb", "#37333a" }, { "Tinta", "#1f1c21", "#f5f3f6" }, { "Tinta2", "#625c66", "#b9b3bd" },
        { "Repisa", "#ff7aac", "#ff7aac" }, { "Foco", "#0b6fa4", "#8fd8ff" } };
    static readonly string[] LOMOS = { "#3a2c93", "#4b3c9c", "#ffa0c6", "#2d2175", "#dcd8e0", "#7b2a8e", "#3a2c93", "#c3d6fb", "#4b3c9c", "#ffa0c6", "#2d2175", "#c6f5cf", "#5a3fb0", "#f7b0cd" };

    readonly Grid raiz; readonly string porQuitar; readonly Puesta antes;
    readonly string[] pasos; readonly List<FrameworkElement> hojas = new List<FrameworkElement>();
    readonly List<Border> libros = new List<Border>(); int puestos = -1;
    string carpeta, tema; Lugar lugar; int cuenta; bool trabajando;
    CancellationTokenSource alto; TaskCompletionSource<bool> respuesta;
    Action atras, otro, seguir;

    T El<T>(string n) where T : class { return raiz.FindName(n) as T; }
    TextBlock Texto(string n) { return El<TextBlock>(n); }
    Button Boton(string n) { return El<Button>(n); }

    public Ventana(string quitar) {
        porQuitar = quitar;
        antes = quitar != null ? Nijimiya.EnCarpeta(quitar) : Nijimiya.Actual();
        pasos = quitar != null ? new[] { "Quitar", "Adiós" } : antes != null && !antes.Vieja ? new[] { "Cambios", "Listo" } : new[] { "Hola", "Carpeta", "Detalles", "Listo" };
        Title = quitar != null ? "Quitar Nijimiya" : "Instalar Nijimiya";
        Width = 640; Height = 440; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.CanMinimize; WindowStartupLocation = WindowStartupLocation.CenterScreen;
        WindowChrome.SetWindowChrome(this, new WindowChrome { CaptionHeight = 38, ResizeBorderThickness = new Thickness(0), GlassFrameThickness = new Thickness(0, 0, 0, 1), CornerRadius = new CornerRadius(0), UseAeroCaptionButtons = false });
        TaskbarItemInfo = new TaskbarItemInfo();
        var letras = new Uri("pack://application:,,,/");
        Resources["Titulo"] = new FontFamily(letras, "./letras/#Dela Gothic One, Arial Black"); Resources["Texto"] = new FontFamily(letras, "./letras/#Zen Kaku Gothic New, Segoe UI");
        bool oscuro = antes != null && antes.Oscuro;      // siempre empieza en claro, menos si ya tenía Nijimiya en oscuro
        tema = oscuro ? "oscuro" : "claro";
        Pintar(oscuro);
        using (var x = Assembly.GetExecutingAssembly().GetManifestResourceStream("Ventana.xaml")) raiz = (Grid)XamlReader.Load(x);
        Content = raiz;
        double cabe = Math.Min(1, Math.Min(SystemParameters.WorkArea.Width / Width, SystemParameters.WorkArea.Height / Height));      // en una pantalla chica se ve entera, más pequeña
        if (cabe < 1) { raiz.LayoutTransform = new ScaleTransform(cabe, cabe); Width *= cabe; Height *= cabe; }
        SourceInitialized += (s, e) => { Sistema.Redondear(new WindowInteropHelper(this).Handle); if (Environment.OSVersion.Version.Build < 22000) El<Border>("orilla").Visibility = Visibility.Visible; };
        foreach (string n in new[] { "bChica", "bCerrar" }) WindowChrome.SetIsHitTestVisibleInChrome(Boton(n), true);
        foreach (FrameworkElement h in El<Grid>("hojas").Children) hojas.Add(h);
        Texto("version").Text = quitar != null ? "" : "Versión " + Paquete.Version;
        El<RadioButton>(oscuro ? "rOscuro" : "rClaro").IsChecked = true;
        if (antes != null) El<CheckBox>("cEscritorio").IsChecked = Nijimiya.HayEscritorio;
        PonerPasos(); PonerLibros();

        Boton("bChica").Click += (s, e) => WindowState = WindowState.Minimized;
        Boton("bCerrar").Click += (s, e) => Close();
        Boton("bAtras").Click += (s, e) => atras(); Boton("bOtro").Click += (s, e) => otro(); Boton("bSeguir").Click += (s, e) => seguir();
        Boton("cuadroSi").Click += (s, e) => Responder(true); Boton("cuadroNo").Click += (s, e) => Responder(false);
        El<RadioButton>("rClaro").Checked += (s, e) => { tema = "claro"; Pintar(false); }; El<RadioButton>("rOscuro").Checked += (s, e) => { tema = "oscuro"; Pintar(true); };
        Boton("bElegir").Click += (s, e) => { string r = Sistema.ElegirCarpeta(new WindowInteropHelper(this).Handle, El<TextBox>("ruta").Text); if (r != null) El<TextBox>("ruta").Text = Nijimiya.Revisar(r, antes).Ruta; };
        var espera = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
        espera.Tick += (s, e) => { espera.Stop(); Revisar(); };
        El<TextBox>("ruta").TextChanged += (s, e) => { cuenta++; lugar = null; Boton("bSeguir").IsEnabled = false; espera.Stop(); espera.Start(); };
        Boton("tienesOtra").Click += (s, e) => { carpeta = antes.Carpeta; Instalar(); };
        Boton("tienesMover").Click += (s, e) => PedirCarpeta();
        Boton("tienesQuitar").Click += (s, e) => { Process.Start(new ProcessStartInfo(antes.Quitador) { UseShellExecute = false }); Close(); };
        El<CheckBox>("cMangas").Checked += (s, e) => El<Border>("quitarMal").Visibility = Visibility.Visible; El<CheckBox>("cMangas").Unchecked += (s, e) => El<Border>("quitarMal").Visibility = Visibility.Collapsed;
        PreviewKeyDown += (s, e) => { if (e.Key == System.Windows.Input.Key.Escape && El<Grid>("cuadro").Visibility != Visibility.Visible) { e.Handled = true; Close(); } };
        Closing += (s, e) => { if (trabajando) { e.Cancel = true; Cancelar(); } };

        if (quitar != null) PedirQuitar(); else if (antes != null && !antes.Vieja) YaTienes(); else Hola();
    }

    void Pintar(bool oscuro) {
        for (int i = 0; i < COLORES.GetLength(0); i++) Resources[COLORES[i, 0]] = new SolidColorBrush(Tono(COLORES[i, oscuro ? 2 : 1]));
        Background = (Brush)Resources["Pared"];
    }
    static Color Tono(string s) { return (Color)ColorConverter.ConvertFromString(s); }

    // ---------- los dibujos ----------
    static Border Lomo(double ancho, double alto, string color) {
        var g = new Grid();
        g.Children.Add(new Border { Width = 4, HorizontalAlignment = HorizontalAlignment.Left, Background = new SolidColorBrush(Color.FromArgb(56, 255, 255, 255)), CornerRadius = new CornerRadius(4, 0, 0, 0) });
        g.Children.Add(new Border { Width = 4, HorizontalAlignment = HorizontalAlignment.Right, Background = new SolidColorBrush(Color.FromArgb(41, 0, 0, 0)), CornerRadius = new CornerRadius(0, 4, 0, 0) });
        return new Border { Width = ancho, Height = alto, VerticalAlignment = VerticalAlignment.Bottom, CornerRadius = new CornerRadius(4, 4, 0, 0), Background = new SolidColorBrush(Tono(color)), Child = g, RenderTransformOrigin = new Point(.5, 1) };
    }
    static Rectangle Hueco(double ancho, double alto) {
        var r = new Rectangle { Width = ancho, Height = alto, VerticalAlignment = VerticalAlignment.Bottom, RadiusX = 3, RadiusY = 3, StrokeThickness = 2, StrokeDashArray = new DoubleCollection { 3, 2.5 } };
        r.SetResourceReference(Shape.StrokeProperty, "Raya");
        return r;
    }
    void PonerPasos() {
        var donde = El<StackPanel>("pasos"); string[] c = { "#3a2c93", "#4b3c9c", "#2d2175", "#5a3fb0" }; double[] altos = { 146, 156, 150, 142 };
        for (int i = 0; i < pasos.Length; i++) {
            var g = new Grid { Margin = new Thickness(2, 0, 2, 0), Tag = c[i], Height = 180, Width = 31 };
            g.Children.Add(Hueco(31, altos[i])); g.Children.Add(Lomo(31, altos[i], c[i]));
            var t = new TextBlock { Text = pasos[i], FontSize = 14, LineHeight = 20, FontWeight = FontWeights.Normal, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(0, 0, 0, 12), LayoutTransform = new RotateTransform(90), TextWrapping = TextWrapping.NoWrap };
            t.SetResourceReference(TextBlock.FontFamilyProperty, "Titulo"); g.Children.Add(t);
            g.RenderTransform = new TranslateTransform();
            donde.Children.Add(g);
        }
    }
    /// Los pasos hechos tienen su libro; el de ahora es rosa y sobresale; los que faltan son huecos.
    void Paso(int cual) {
        var todos = El<StackPanel>("pasos").Children;
        for (int i = 0; i < todos.Count; i++) {
            var g = (Grid)todos[i]; var lomo = (Border)g.Children[1]; var t = (TextBlock)g.Children[2]; bool ahora = i == cual;
            g.Children[0].Visibility = i > cual ? Visibility.Visible : Visibility.Hidden; lomo.Visibility = i > cual ? Visibility.Hidden : Visibility.Visible;
            if (ahora) lomo.SetResourceReference(Border.BackgroundProperty, "Repisa"); else lomo.Background = new SolidColorBrush(Tono((string)g.Tag));
            if (i > cual) t.SetResourceReference(TextBlock.ForegroundProperty, "Tinta2"); else t.Foreground = ahora ? new SolidColorBrush(Tono("#19171b")) : Brushes.White;
            lomo.Height = ((Rectangle)g.Children[0]).Height + (ahora ? 18 : 0);
        }
    }
    void PonerLibros() {
        var c = El<Canvas>("libros"); var azar = new Random(7); double x = 2; int i = 0;
        while (true) {
            double w = 17 + azar.Next(5) * 3, h = 86 + azar.Next(9) * 5;
            if (x + w > 410) break;
            var hueco = Hueco(w - 1, h); var lomo = Lomo(w, h, LOMOS[i % LOMOS.Length]);
            var g = (Grid)lomo.Child; bool claro = "#ffa0c6 #f7b0cd #c3d6fb #c6f5cf #dcd8e0".Contains(LOMOS[i % LOMOS.Length]);
            var raya = new SolidColorBrush(Tono(claro ? "#662d2175" : "#80ffffff"));
            if (i % 3 != 1) { g.Children.Add(new Rectangle { Height = 2, Margin = new Thickness(5, 10, 5, 0), VerticalAlignment = VerticalAlignment.Top, Fill = raya }); g.Children.Add(new Rectangle { Height = 2, Margin = new Thickness(5, 0, 5, 10), VerticalAlignment = VerticalAlignment.Bottom, Fill = raya }); }
            if (i % 4 == 1) g.Children.Add(new Ellipse { Width = 7, Height = 7, Margin = new Thickness(0, 16, 0, 0), VerticalAlignment = VerticalAlignment.Top, Fill = raya });
            lomo.RenderTransform = new ScaleTransform(1, 1);
            foreach (FrameworkElement e in new FrameworkElement[] { hueco, lomo }) { Canvas.SetLeft(e, x); Canvas.SetBottom(e, 0); c.Children.Add(e); }
            lomo.Tag = hueco; libros.Add(lomo); x += w + (azar.Next(6) == 0 ? 7 : 1); i++;
        }
    }
    /// Cuántos libros hay ya en la repisa, de 0 a 1.
    void Llenar(double parte) {
        int n = (int)Math.Floor(parte * libros.Count + .001);
        if (n == puestos) return;
        for (int i = 0; i < libros.Count; i++) {
            bool esta = i < n, estaba = i < puestos;
            if (esta == estaba && puestos >= 0) continue;
            var l = libros[i]; l.Visibility = esta ? Visibility.Visible : Visibility.Hidden; ((Rectangle)l.Tag).Visibility = esta ? Visibility.Hidden : Visibility.Visible;
            if (esta && puestos >= 0 && SystemParameters.ClientAreaAnimation) ((ScaleTransform)l.RenderTransform).BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(.15, 1, TimeSpan.FromMilliseconds(320)) { EasingFunction = new BackEase { Amplitude = .35, EasingMode = EasingMode.EaseOut } });
        }
        puestos = n;
    }

    // ---------- pasar de una hoja a otra ----------
    void Hoja(string cual, int paso, double lleno, string tAtras, Action a, string tOtro, Action o, string tSeguir, Action s, string estilo = "Vivo") {
        foreach (var h in hojas) h.Visibility = h.Name == cual ? Visibility.Visible : Visibility.Collapsed;
        var va = hojas.First(h => h.Name == cual);
        if (IsLoaded && SystemParameters.ClientAreaAnimation) {
            va.RenderTransform = new TranslateTransform();
            va.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(200)));
            va.RenderTransform.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(18, 0, TimeSpan.FromMilliseconds(240)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
        }
        Paso(paso);
        El<StackPanel>("librero").Visibility = lleno < 0 ? Visibility.Collapsed : Visibility.Visible;
        if (lleno >= 0) Llenar(lleno);
        atras = a; otro = o; seguir = s;
        Poner("bAtras", tAtras); Poner("bOtro", tOtro); Poner("bSeguir", tSeguir);
        Boton("bSeguir").Style = (Style)raiz.Resources[estilo];
        Boton("bSeguir").IsEnabled = true; Boton("bAtras").IsEnabled = true;
        if (tSeguir != null) Dispatcher.BeginInvoke(new Action(() => Boton("bSeguir").Focus()), DispatcherPriority.Input);
    }
    void Poner(string n, string texto) { Boton(n).Content = texto; Boton(n).Visibility = texto == null ? Visibility.Collapsed : Visibility.Visible; }

    async Task<bool> Preguntar(string titulo, string texto, string no, string si) {
        Texto("cuadroTitulo").Text = titulo; Texto("cuadroTexto").Text = texto; Boton("cuadroNo").Content = no; Boton("cuadroSi").Content = si;
        El<Grid>("cuadro").Visibility = Visibility.Visible; Boton("bSeguir").IsDefault = false; Boton("cuadroNo").Focus();
        respuesta = new TaskCompletionSource<bool>();
        return await respuesta.Task;
    }
    void Responder(bool si) {
        El<Grid>("cuadro").Visibility = Visibility.Collapsed; Boton("bSeguir").IsDefault = true;
        var r = respuesta; respuesta = null; if (r != null) r.TrySetResult(si);
    }

    // ---------- instalar ----------
    void Hola() {
        Texto("holaTexto").Text = antes != null ? "Encontré la versión " + antes.Version + ". Esta la reemplaza, y tus mangas se conservan." : "Traduce tus mangas al español, en tu computadora. Solo usa internet una vez, para descargar lo que lee y traduce.";
        bool puede = Environment.Is64BitOperatingSystem && Environment.OSVersion.Version.Major >= 10;
        if (!puede) { El<Border>("holaMal").Visibility = Visibility.Visible; Texto("holaMalTexto").Text = "Nijimiya necesita Windows 10 u 11 de 64 bits."; }
        Hoja("pHola", 0, 1, null, null, puede ? "Instalar con lo recomendado" : null, async () => {
            Boton("bOtro").IsEnabled = false;
            var l = await Task.Run(() => Nijimiya.Revisar(Nijimiya.Recomendada, antes));
            Boton("bOtro").IsEnabled = true;
            if (l.Mal != null) { PedirCarpeta(); return; }
            carpeta = l.Ruta; Instalar();
        }, puede ? "Empezar" : "Cerrar", () => { if (puede) PedirCarpeta(); else Close(); });
    }
    void YaTienes() {
        int c = Comparar(antes.Version, Paquete.Version);
        Texto("tienesTexto").Text = "Versión " + antes.Version + ", en " + antes.Carpeta;
        Texto("tienesOtraTitulo").Text = c < 0 ? "Actualizarlo a la " + Paquete.Version : c > 0 ? "Regresar a la " + Paquete.Version : "Instalarlo otra vez";
        Texto("tienesOtraTexto").Text = c == 0 ? "Por si algo dejó de funcionar. Tus mangas no se tocan." : "Tus mangas no se tocan.";
        Hoja("pTienes", 0, -1, null, null, null, null, null, null);
        Boton("tienesOtra").Focus();
    }
    static int Comparar(string a, string b) { Version x, y; return Version.TryParse(a, out x) && Version.TryParse(b, out y) ? x.CompareTo(y) : 0; }

    void PedirCarpeta() {
        bool cambia = antes != null && !antes.Vieja;
        Hoja("pCarpeta", cambia ? 0 : 1, -1, "Atrás", () => { if (cambia) YaTienes(); else Hola(); }, null, null, cambia ? "Cambiar de carpeta" : "Siguiente", async () => {
            var l = lugar;
            if (l == null) return;
            Boton("bSeguir").IsEnabled = false;
            bool puede = await Task.Run(() => Nijimiya.SePuedeEscribir(l.Ruta));
            if (l != lugar) return;
            if (!puede) { Avisar("Windows no deja guardar en esa carpeta. Elige otra.", true); return; }
            Boton("bSeguir").IsEnabled = true;
            carpeta = l.Ruta;
            if (cambia) Instalar(); else PedirDetalles();
        });
        PonerDiscos();
        var r = El<TextBox>("ruta");
        if (r.Text == "") r.Text = cambia ? antes.Carpeta : Nijimiya.Recomendada; else Revisar();
        r.CaretIndex = r.Text.Length;
    }
    void PonerDiscos() {      // con un solo disco no hay nada que elegir
        var p = El<WrapPanel>("discos"); p.Children.Clear();
        var hay = new List<DriveInfo>();
        foreach (var d in DriveInfo.GetDrives()) try { if (d.IsReady && d.DriveType == DriveType.Fixed && !d.DriveFormat.StartsWith("FAT")) hay.Add(d); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        if (hay.Count < 2) return;
        foreach (var d in hay) {
            string letra = d.Name.Substring(0, 2);
            var b = new Button { Style = (Style)raiz.Resources["Boton"], MinHeight = 32, Padding = new Thickness(12, 0, 12, 0), FontSize = 12.5, Margin = new Thickness(0, 0, 8, 0), Content = "Disco " + letra + "  " + Nijimiya.Gb(d.AvailableFreeSpace) + " libres" };
            b.Click += (s, e) => El<TextBox>("ruta").Text = Nijimiya.Recomendada.StartsWith(letra, StringComparison.OrdinalIgnoreCase) ? Nijimiya.Recomendada : letra + "\\Nijimiya";
            p.Children.Add(b);
        }
    }
    async void Revisar() {
        int esta = ++cuenta; string escrita = El<TextBox>("ruta").Text;
        var l = await Task.Run(() => Nijimiya.Revisar(escrita, antes));
        if (esta != cuenta) return;      // siguió escribiendo
        bool misma = antes != null && !antes.Vieja && string.Equals(l.Ruta, antes.Carpeta, StringComparison.OrdinalIgnoreCase);
        lugar = l.Mal == null && !misma ? l : null; Boton("bSeguir").IsEnabled = lugar != null;
        Avisar(misma ? "Esta es la carpeta de ahora. Elige la nueva." : l.Mal ?? l.Nota, l.Mal != null);
        double usado = l.Total > 0 ? (double)(l.Total - l.Libre) / l.Total : 0, pide = l.Total > 0 ? Math.Min(1 - usado, Math.Max(.006, (double)l.Falta / l.Total)) : 0;
        var c = El<Grid>("disco").ColumnDefinitions;
        c[0].Width = new GridLength(usado, GridUnitType.Star); c[1].Width = new GridLength(pide, GridUnitType.Star); c[2].Width = new GridLength(Math.Max(0, 1 - usado - pide), GridUnitType.Star);
        Texto("discoTexto").Text = l.Falta > 0 ? "Se usarán hasta " + Nijimiya.Gb(l.Falta) + ", más lo que pesen tus mangas. En el disco " + l.Ruta.Substring(0, 2) + " tienes " + Nijimiya.Gb(l.Libre) + " libres." : "";
    }
    void Avisar(string texto, bool mal) {
        var b = El<Border>("aviso"); b.Visibility = texto == null ? Visibility.Collapsed : Visibility.Visible; Texto("avisoTexto").Text = texto ?? "";
        if (mal) { b.Background = new SolidColorBrush(Tono("#b3202c")); Texto("avisoTexto").Foreground = Brushes.White; } else { b.SetResourceReference(Border.BackgroundProperty, "Campo"); Texto("avisoTexto").SetResourceReference(TextBlock.ForegroundProperty, "Tinta"); }
    }

    void PedirDetalles() {
        bool yaBajo = lugar != null && lugar.Baja < 100000000;
        El<CheckBox>("cBajar").Visibility = yaBajo ? Visibility.Collapsed : Visibility.Visible;
        Texto("bajarTexto").Text = Nijimiya.Gb(Paquete.Descarga) + ", una sola vez. Si lo quitas, te lo pide al abrir.";
        Hoja("pDetalles", 2, -1, "Atrás", PedirCarpeta, null, null, "Instalar", Instalar);
    }

    async void Instalar() {
        bool nuevo = antes == null || antes.Vieja, mueve = !nuevo && !string.Equals(carpeta, antes.Carpeta, StringComparison.OrdinalIgnoreCase);
        if (!await DejarCerrar()) return;
        bool escritorio = nuevo ? El<CheckBox>("cEscritorio").IsChecked == true : Nijimiya.HayEscritorio;
        Texto("vaTitulo").Text = mueve ? "Cambiando de carpeta" : "Armando tu librero"; Texto("vaTexto").Text = "Preparando…";
        trabajando = true; alto = new CancellationTokenSource();
        Hoja("pInstalando", nuevo ? 2 : 0, 0, null, null, null, null, "Cancelar", Cancelar, "Boton");
        TaskbarItemInfo.ProgressState = TaskbarItemProgressState.Normal;
        IProgress<Avance> avisa = new Progress<Avance>(a => {
            if (!trabajando) return;
            Texto("vaTexto").Text = a.Texto + (a.Parte < 1 ? "  ·  " + (int)(a.Parte * 100) + " %" : ""); Llenar(a.Parte); TaskbarItemInfo.ProgressValue = a.Parte;
            if (a.Parte >= 1) Boton("bSeguir").IsEnabled = false;
        });
        Exception mal = null;
        try { await Task.Run(() => Nijimiya.Instalar(carpeta, antes, escritorio, tema, avisa.Report, alto.Token)); } catch (Exception e) { mal = e; }
        trabajando = false; TaskbarItemInfo.ProgressState = TaskbarItemProgressState.None;
        if (respuesta != null) Responder(false);
        if (mal is OperationCanceledException) { Close(); return; }
        if (mal != null) { Fallo(mueve ? "No se pudo cambiar de carpeta" : "No se pudo instalar", mal, Nijimiya.Intacto ? "Todo quedó como estaba." : "Vuelve a intentarlo para terminar. Tus mangas no se borraron.", Instalar); return; }
        bool baja = nuevo && El<CheckBox>("cBajar").IsChecked == true;
        long falta = await Task.Run(() => Math.Max(0, Paquete.Descarga - Nijimiya.PesaModelos(carpeta)));
        Texto("listoTitulo").Text = nuevo ? "Tu librero está armado" : mueve ? "Ya está en su carpeta nueva" : "Nijimiya quedó como nuevo";
        Texto("listoTexto").Text = "Todo está en " + carpeta + "." + (Nijimiya.Quedo ? " En la carpeta de antes quedaron copias que otro programa tenía abiertas: ciérralo y puedes borrarla." : "");
        if (falta > 100000000) { El<Border>("listoNota").Visibility = Visibility.Visible; Texto("listoNotaTexto").Text = baja ? "Al abrirlo empieza a descargar lo que lee y traduce: " + Nijimiya.Gb(falta) + ". Mientras, puedes usar tu computadora." : "La primera vez que lo abras te pedirá descargar " + Nijimiya.Gb(falta) + "."; }
        Hoja("pListo", pasos.Length - 1, 1, null, null, "Abrir la carpeta", () => Process.Start("explorer.exe", "\"" + carpeta + "\""), "Abrir Nijimiya", () => {
            string programa = Path.Combine(carpeta, "Programa");
            Process.Start(new ProcessStartInfo(Path.Combine(programa, "Nijimiya.exe"), baja ? "--descargar" : "") { UseShellExecute = false, WorkingDirectory = programa });
            Close();
        });
    }
    async void Cancelar() {
        if (respuesta != null || !Boton("bSeguir").IsEnabled) return;      // ya se preguntó, o ya está terminando
        if (await Preguntar("¿Dejar de instalar?", "Se quita lo que se haya copiado y tu computadora queda como estaba.", "Seguir instalando", "Dejar de instalar") && trabajando) { Texto("vaTexto").Text = "Quitando lo que se copió…"; alto.Cancel(); }
    }
    /// Si Nijimiya está abierto, pide permiso para cerrarlo.
    async Task<bool> DejarCerrar() {
        string aviso = "Hay que cerrarlo para seguir. Si está traduciendo, después continúa donde iba.";
        while (await Task.Run(() => Nijimiya.EstaAbierto(antes))) {
            if (!await Preguntar("Nijimiya está abierto", aviso, "Ahora no", "Cerrarlo")) return false;
            if (!await Task.Run(() => Nijimiya.Cerrar(antes, 12))) aviso = "Todavía no se cierra. Mira si te está preguntando algo en su ventana y vuelve a intentarlo.";
        }
        return true;
    }
    void Fallo(string titulo, Exception e, string nota, Action otraVez) {
        Texto("malTitulo").Text = titulo; Texto("malNota").Text = nota;
        Texto("malTexto").Text = e is Problema ? e.Message : e is UnauthorizedAccessException ? "Windows no dejó escribir en la carpeta. Prueba con otra." : e is IOException && (e.HResult & 0xffff) == 112 ? "Se llenó el disco. Libera espacio y vuelve a intentarlo." : e.Message;
        Hoja("pMal", 0, -1, null, null, "Cerrar", () => Close(), "Volver a intentarlo", otraVez);
    }

    // ---------- quitar ----------
    async void PedirQuitar() {
        Texto("quitarTexto").Text = "Está en " + porQuitar + ".";
        Hoja("pQuitar", 0, -1, null, null, "Mejor no", () => Close(), "Quitar Nijimiya", Quitar, "Peligro");
        Boton("bOtro").Focus();
        long[] pesa = await Task.Run(() => new[] { Nijimiya.PesaModelos(porQuitar), Nijimiya.PesaMangas(porQuitar), Nijimiya.CuantosMangas(porQuitar) });
        if (pesa[0] > 0) Texto("modelosTitulo").Text += "  ·  " + Nijimiya.Peso(pesa[0]); else El<CheckBox>("cModelos").Visibility = Visibility.Collapsed;
        if (pesa[1] > 0) Texto("mangasTitulo").Text += "  ·  " + (pesa[2] == 1 ? "1 manga, " : pesa[2] > 0 ? pesa[2] + " mangas, " : "") + Nijimiya.Peso(pesa[1]); else El<CheckBox>("cMangas").Visibility = Visibility.Collapsed;
    }
    async void Quitar() {
        bool modelos = El<CheckBox>("cModelos").IsChecked == true, mangas = El<CheckBox>("cMangas").IsChecked == true, tiene = El<CheckBox>("cMangas").Visibility == Visibility.Visible;
        if (mangas && tiene && !await Preguntar("¿Borrar tus mangas?", "Se borran para siempre, con tus autores, historias y etiquetas.", "No, espera", "Sí, borrarlos")) return;
        if (!await DejarCerrar()) return;
        Texto("vaTitulo").Text = "Quitando Nijimiya"; Texto("vaTexto").Text = "Un momento…";
        trabajando = true; Hoja("pInstalando", 0, 1, null, null, null, null, null, null);
        IProgress<Avance> avisa = new Progress<Avance>(a => { if (trabajando) Llenar(1 - a.Parte); });
        List<string> quedan = null; Exception mal = null;
        try { quedan = await Task.Run(() => Nijimiya.Quitar(porQuitar, modelos, mangas || !tiene, avisa.Report)); } catch (Exception e) { mal = e; }
        trabajando = false;
        if (mal != null) { Fallo("No se pudo quitar todo", mal, "Está en " + porQuitar + ".", Quitar); return; }
        bool limpio = !Directory.Exists(porQuitar);
        Texto("listoTitulo").Text = "Nijimiya ya no está";
        Texto("listoTexto").Text = limpio ? "No dejó ningún archivo en tu computadora." : quedan.Count > 0 ? "Algunos archivos no se pudieron borrar, porque otro programa los tiene abiertos. Ciérralo y borra tú esta carpeta: " + porQuitar : !mangas && tiene ? "Tus mangas siguen en " + porQuitar + ". Si lo vuelves a instalar, elige esa misma carpeta y los encuentra." : "En " + porQuitar + " solo queda lo que decidiste conservar y lo que hayas guardado tú.";
        Hoja("pListo", 1, 0, null, null, limpio ? null : "Abrir la carpeta", () => Process.Start("explorer.exe", "\"" + porQuitar + "\""), "Cerrar", () => Close());
    }
}
