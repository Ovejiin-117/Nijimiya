// Lo que se le pide directamente a Windows: accesos directos, la ventana para elegir carpeta y las esquinas redondas.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

static class Sistema {
    [DllImport("kernel32")] public static extern IntPtr OpenProcess(int que, bool hereda, int id);
    [DllImport("kernel32")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr h, int como, StringBuilder s, ref int n);
    [DllImport("dwmapi")] static extern int DwmSetWindowAttribute(IntPtr h, int cual, ref int valor, int mide);
    [DllImport("shell32")] static extern void SHChangeNotify(int que, int como, IntPtr a, IntPtr b);
    [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int como);
    [DllImport("shell32", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string ruta, IntPtr ctx, [MarshalAs(UnmanagedType.LPStruct)] Guid id, [MarshalAs(UnmanagedType.Interface)] out IShellItem item);
    [DllImport("ole32")] static extern int PropVariantClear(ref Valor v);

    public static void Redondear(IntPtr h) { int si = 2; try { DwmSetWindowAttribute(h, 33, ref si, 4); } catch (Exception) { /* Windows 10: esquinas rectas */ } }
    public static void Refrescar() { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class Enlace { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLink {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, IntPtr datos, int como);
        void GetIDList(out IntPtr l); void SetIDList(IntPtr l);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetHotkey(out short k); void SetHotkey(short k); void GetShowCmd(out int c); void SetShowCmd(int c);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, int r); void Resolve(IntPtr h, int como); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
    }
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Clave { public Guid Familia; public int Id; public Clave(int id) { Familia = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); Id = id; } }
    [StructLayout(LayoutKind.Explicit, Size = 24)] struct Valor { [FieldOffset(0)] public short Tipo; [FieldOffset(8)] public IntPtr P; }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    interface IPropertyStore { void GetCount(out int n); void GetAt(int i, out Clave k); void GetValue(ref Clave k, out Valor v); void SetValue(ref Clave k, ref Valor v); void Commit(); }

    /// Un acceso directo. Lleva la marca de Nijimiya: sin ella, Windows no muestra sus avisos.
    public static void Acceso(string donde, string exe) {
        Directory.CreateDirectory(Path.GetDirectoryName(donde));
        var l = (IShellLink)new Enlace();
        l.SetPath(exe); l.SetWorkingDirectory(Path.GetDirectoryName(exe)); l.SetIconLocation(exe, 0); l.SetDescription("Traduce manga al español en tu computadora");
        var p = (IPropertyStore)l;
        var nombre = new Clave(5); var v = new Valor { Tipo = 31, P = Marshal.StringToCoTaskMemUni(Nijimiya.APP) };
        p.SetValue(ref nombre, ref v); PropVariantClear(ref v);
        var avisos = new Clave(26); IntPtr id = Marshal.AllocCoTaskMem(16); Marshal.Copy(new Guid(Nijimiya.AVISOS).ToByteArray(), 0, id, 16);
        v = new Valor { Tipo = 72, P = id };
        p.SetValue(ref avisos, ref v); PropVariantClear(ref v);
        p.Commit();
        ((IPersistFile)l).Save(donde, true);
    }
    /// ¿Ese acceso directo abre algo de esa carpeta?
    public static bool ApuntaA(string acceso, string carpeta) {
        if (!File.Exists(acceso)) return false;
        try {
            var l = (IShellLink)new Enlace(); var s = new StringBuilder(1024);
            ((IPersistFile)l).Load(acceso, 0); l.GetPath(s, s.Capacity, IntPtr.Zero, 4);
            return s.ToString().StartsWith(carpeta.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
        } catch (Exception) { return false; }
    }

    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class Elegidor { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
    interface IShellItem { void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d); void GetParent(out IShellItem p); void GetDisplayName(uint como, out IntPtr s); void GetAttributes(uint m, out uint a); void Compare(IShellItem o, uint c, out int r); }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
    interface IFileDialog {
        [PreserveSig] int Show(IntPtr h); void SetFileTypes(uint n, IntPtr t); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i); void Advise(IntPtr e, out uint c); void Unadvise(uint c);
        void SetOptions(uint o); void GetOptions(out uint o); void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i); void GetFolder(out IShellItem i); void GetCurrentSelection(out IShellItem i);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string s); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string s); void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetResult(out IShellItem i);
    }
    /// La ventana de Windows para elegir carpeta, la moderna. null: se cerró sin elegir.
    public static string ElegirCarpeta(IntPtr dueno, string desde) {
        var d = (IFileDialog)new Elegidor(); uint o;
        d.GetOptions(out o); d.SetOptions(o | 0x20 | 0x40); d.SetTitle("¿Dónde guardo Nijimiya?"); d.SetOkButtonLabel("Usar esta carpeta");
        while (desde != null && !Directory.Exists(desde)) desde = Path.GetDirectoryName(desde);
        if (desde != null) try { IShellItem i; SHCreateItemFromParsingName(desde, IntPtr.Zero, typeof(IShellItem).GUID, out i); d.SetFolder(i); } catch (Exception) { }
        if (d.Show(dueno) != 0) return null;
        IShellItem r; IntPtr s; d.GetResult(out r); r.GetDisplayName(0x80058000, out s);
        string ruta = Marshal.PtrToStringUni(s); Marshal.FreeCoTaskMem(s);
        return ruta;
    }
}
