using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using KhonsuPad.Core.Security;

namespace KhonsuPad.Core.Hosting;

public sealed class ReceiverConfig
{
    public string PairingKey { get; set; } = "";
    public string PcName { get; set; } = Environment.MachineName;
    public int UdpPort { get; set; } = 47800;
    public int TcpPort { get; set; } = 47801;
    public bool AutoAdb { get; set; } = true;
    public bool StartMinimized { get; set; }

    public byte[] KeyBytes() => Base32.Decode(PairingKey);

    public static string DefaultPath()
    {
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "KhonsuPad");
        return Path.Combine(dir, "config.json");
    }

    /// <summary>Carga la configuración; si no existe o la clave no es válida, crea una nueva y la guarda.</summary>
    public static ReceiverConfig LoadOrCreate(string path)
    {
        ReceiverConfig? cfg = null;
        try
        {
            if (File.Exists(path)) cfg = JsonSerializer.Deserialize<ReceiverConfig>(File.ReadAllText(path));
        }
        catch (Exception) { cfg = null; }
        cfg ??= new ReceiverConfig();

        bool valid;
        try { valid = cfg.KeyBytes().Length == KeyMaterial.PairingKeySize; }
        catch (FormatException) { valid = false; }
        if (!valid)
        {
            cfg.PairingKey = Base32.Encode(KeyMaterial.NewPairingKey());
            cfg.Save(path);
        }
        return cfg;
    }

    public void RegenerateKey() => PairingKey = Base32.Encode(KeyMaterial.NewPairingKey());

    public void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
    }

    /// <summary>URI que codifica el QR de emparejamiento.</summary>
    public string PairingUri()
    {
        var hosts = string.Join(",", LocalIPv4Addresses());
        return $"khonsupad://pair?k={PairingKey}&n={Uri.EscapeDataString(PcName)}&h={hosts}&u={UdpPort}&t={TcpPort}";
    }

    /// <summary>IPv4 de las interfaces activas (WiFi, Ethernet, anclaje USB), sin loopback.</summary>
    public static IReadOnlyList<string> LocalIPv4Addresses()
    {
        var result = new List<string>();
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    if (IPAddress.IsLoopback(ua.Address)) continue;
                    var s = ua.Address.ToString();
                    if (s.StartsWith("169.254.")) continue;
                    result.Add(s);
                }
            }
        }
        catch (NetworkInformationException) { }
        return result;
    }
}
