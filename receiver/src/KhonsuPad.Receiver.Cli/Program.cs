using KhonsuPad.Core.Hosting;
using KhonsuPad.Core.Protocol;
using KhonsuPad.Core.Security;
using KhonsuPad.Core.Session;

// Receptor de consola: no inyecta entrada, solo muestra lo que recibe.
// Sirve para probar la app en cualquier sistema operativo y para las pruebas de integración.
//   khonsupad-cli [--key BASE32] [--udp 47800] [--tcp 47801] [--config ruta]

string? keyArg = null, configPath = null;
int udp = 47800, tcp = 47801;
for (int i = 0; i < args.Length; i++)
{
    switch (args[i])
    {
        case "--key": keyArg = args[++i]; break;
        case "--udp": udp = int.Parse(args[++i]); break;
        case "--tcp": tcp = int.Parse(args[++i]); break;
        case "--config": configPath = args[++i]; break;
    }
}

ReceiverConfig cfg;
if (keyArg is not null)
    cfg = new ReceiverConfig { PairingKey = keyArg.Replace("-", ""), UdpPort = udp, TcpPort = tcp, PcName = Environment.MachineName + " (CLI)" };
else
{
    cfg = ReceiverConfig.LoadOrCreate(configPath ?? ReceiverConfig.DefaultPath());
    cfg.UdpPort = udp; cfg.TcpPort = tcp;
}

var sink = new ConsoleSink();
using var host = new ReceiverHost(cfg, sink);
host.Log += m => Console.WriteLine($"[info] {m}");
host.Start();

Console.WriteLine($"Clave de emparejamiento: {Base32.Grouped(cfg.PairingKey)}");
Console.WriteLine($"URI del QR: {cfg.PairingUri()}");
Console.WriteLine("Ctrl+C para salir.");

var done = new ManualResetEventSlim();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; done.Set(); };
AppDomain.CurrentDomain.ProcessExit += (_, _) => done.Set();
done.Wait();

internal sealed class ConsoleSink : IInputSink
{
    public bool GamepadAvailable => true;
    public event Action<byte, byte>? RumbleRequested;

    public void KeyDown(byte vk) => Console.WriteLine($"[key] down {vk}");
    public void KeyUp(byte vk) => Console.WriteLine($"[key] up {vk}");
    public void MouseMove(int dx, int dy) => Console.WriteLine($"[mouse] move {dx} {dy}");
    public void MouseButton(MouseButtons b, bool down) => Console.WriteLine($"[mouse] {b} {(down ? "down" : "up")}");
    public void MouseWheel(int delta) => Console.WriteLine($"[mouse] wheel {delta}");
    public void GamepadConnect() { Console.WriteLine("[pad] connect"); RumbleRequested?.Invoke(0, 0); }
    public void GamepadUpdate(ControllerState s) =>
        Console.WriteLine($"[pad] buttons={(ushort)s.Buttons:X4} L=({s.LX},{s.LY}) R=({s.RX},{s.RY}) LT={s.LT} RT={s.RT}");
    public void GamepadDisconnect() => Console.WriteLine("[pad] disconnect");
}
