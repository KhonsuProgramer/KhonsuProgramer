using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace KhonsuPad.Receiver.Windows;

/// <summary>Detecta el ejecutable de la ventana activa (para cambiar de perfil automáticamente).</summary>
internal static class ForegroundApp
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    public static string? CurrentExe()
    {
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return null;
        GetWindowThreadProcessId(hwnd, out uint pid);
        if (pid == 0 || pid == Environment.ProcessId) return null;
        try
        {
            using var p = Process.GetProcessById((int)pid);
            return p.ProcessName + ".exe";
        }
        catch (Exception) { return null; }
    }
}

/// <summary>Configura "adb reverse" para el modo USB con depuración (opcional).</summary>
internal static class AdbBridge
{
    public static string? FindAdb()
    {
        var candidates = new List<string>
        {
            Path.Combine(AppContext.BaseDirectory, "platform-tools", "adb.exe"),
            Path.Combine(AppContext.BaseDirectory, "adb.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Android", "Sdk", "platform-tools", "adb.exe"),
        };
        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
            if (!string.IsNullOrWhiteSpace(dir)) candidates.Add(Path.Combine(dir.Trim(), "adb.exe"));
        return candidates.FirstOrDefault(File.Exists);
    }

    /// <summary>Devuelve (ok, salida). Requiere un móvil con depuración USB autorizada.</summary>
    public static async Task<(bool ok, string output)> ReverseAsync(int tcpPort)
    {
        var adb = FindAdb();
        if (adb is null) return (false, "No se encontró adb.exe (copia platform-tools junto a KhonsuPad.exe).");
        try
        {
            var psi = new ProcessStartInfo(adb, $"reverse tcp:{tcpPort} tcp:{tcpPort}")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            using var p = Process.Start(psi)!;
            var stdout = p.StandardOutput.ReadToEndAsync();
            var stderr = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(5000)) { try { p.Kill(); } catch { } return (false, "adb no respondió."); }
            var text = ((await stdout) + (await stderr)).Trim();
            return (p.ExitCode == 0, text);
        }
        catch (Exception ex) { return (false, ex.Message); }
    }
}

internal static class Firewall
{
    /// <summary>Crea una regla de entrada para este ejecutable (pide permisos de administrador).</summary>
    public static bool AllowThisApp()
    {
        var exe = Environment.ProcessPath ?? Application.ExecutablePath;
        var args = $"/c netsh advfirewall firewall delete rule name=\"KhonsuPad\" >nul 2>&1 & " +
                   $"netsh advfirewall firewall add rule name=\"KhonsuPad\" dir=in action=allow program=\"{exe}\" enable=yes profile=any";
        try
        {
            using var p = Process.Start(new ProcessStartInfo("cmd.exe", args)
            {
                Verb = "runas",
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            p?.WaitForExit(15000);
            return p?.ExitCode == 0;
        }
        catch (Win32Exception) { return false; } // el usuario canceló el UAC
    }

    public static void OpenUrl(string url) =>
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
}
