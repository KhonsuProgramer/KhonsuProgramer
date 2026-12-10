using KhonsuPad.Core.Protocol;
using KhonsuPad.Core.Security;

namespace KhonsuPad.Core.Session;

public sealed record SessionSnapshot(
    bool Connected,
    string DeviceName,
    string Channel,
    int RttMs,
    double PacketsPerSecond,
    long MsSinceLastPacket,
    bool GamepadConnected,
    string Foreground);

/// <summary>
/// Lógica del receptor independiente del transporte: emparejamiento, sesión, aplicación de estados
/// y seguro anti-teclas-pegadas. Thread-safe (un único lock).
/// </summary>
public sealed class ReceiverSession
{
    public const int ReleaseAfterMs = 500;
    public const int ExpireAfterMs = 10_000;

    private readonly object _lock = new();
    private readonly IInputSink _sink;
    private readonly Func<long> _clockMs;
    private readonly InputApplier _applier;
    private byte[] _pairingKey;
    private byte[] _pcId;

    private Active? _active;
    private string _foreground = "";

    public string PcName { get; set; }
    public int UdpPort { get; set; }
    public int TcpPort { get; set; }

    public event Action<string>? Log;

    private sealed class Active
    {
        public required IClientChannel Channel;
        public required byte[] SessionKey;
        public required string DeviceName;
        public uint LastSeqIn;
        public uint SeqOut;
        public long LastPacketMs;
        public bool Released;
        public int RttMs;
        public int PacketsWindow;
        public long WindowStartMs;
        public double Pps;
    }

    public ReceiverSession(byte[] pairingKey, IInputSink sink, string pcName, int udpPort, int tcpPort,
        Func<long>? clockMs = null)
    {
        _pairingKey = pairingKey;
        _pcId = KeyMaterial.PcId(pairingKey);
        _sink = sink;
        _clockMs = clockMs ?? (() => Environment.TickCount64);
        _applier = new InputApplier(sink);
        PcName = pcName;
        UdpPort = udpPort;
        TcpPort = tcpPort;
        _sink.RumbleRequested += OnRumble;
    }

    /// <summary>Cambia la clave (p. ej. al regenerarla): cierra la sesión actual.</summary>
    public void SetPairingKey(byte[] key)
    {
        lock (_lock)
        {
            EndSession("clave cambiada", sendBye: true);
            _pairingKey = key;
            _pcId = KeyMaterial.PcId(key);
        }
    }

    public void HandlePacket(ReadOnlySpan<byte> data, IClientChannel channel)
    {
        var pkt = PacketCodec.Parse(data);
        if (pkt is null) return;
        try
        {
            lock (_lock) Dispatch(pkt, channel);
        }
        catch (FormatException)
        {
            // Payload malformado con firma válida: ignorar.
        }
    }

    private void Dispatch(RawPacket pkt, IClientChannel ch)
    {
        long now = _clockMs();
        switch (pkt.Type)
        {
            case PacketType.Discover:
                var reply = new DiscoverReply(_pcId, UdpPort, TcpPort, PcName).Write();
                ch.Send(PacketCodec.Encode(PacketType.DiscoverReply, 0, reply, null));
                return;

            case PacketType.Hello:
                if (!pkt.Verify(_pairingKey)) { Log?.Invoke($"HELLO con clave incorrecta desde {ch.Description}"); return; }
                HandleHello(Hello.Read(pkt.Payload), ch, now);
                return;
        }

        // A partir de aquí: solo paquetes de la sesión activa, firmados con la clave de sesión.
        var a = _active;
        if (a is null || !a.Channel.SameEndpoint(ch)) return;
        if (!pkt.Verify(a.SessionKey)) return;
        if (pkt.Seq <= a.LastSeqIn) return; // repetido o desordenado
        a.LastSeqIn = pkt.Seq;
        a.LastPacketMs = now;
        CountPacket(a, now);

        switch (pkt.Type)
        {
            case PacketType.State:
                a.Released = false;
                _applier.Apply(ControllerState.Read(pkt.Payload));
                break;
            case PacketType.Ping:
                var ping = Ping.Read(pkt.Payload);
                a.RttMs = ping.LastRttMs;
                SendLocked(a, PacketType.Pong, SimpleMessages.Pong(ping.TimeMs));
                break;
            case PacketType.Bye:
                EndSession("el móvil se desconectó", sendBye: false);
                break;
        }
    }

    private void HandleHello(Hello hello, IClientChannel ch, long now)
    {
        if (_active is not null) EndSession("nueva conexión", sendBye: !_active.Channel.SameEndpoint(ch));
        var serverNonce = KeyMaterial.NewNonce();
        _active = new Active
        {
            Channel = ch,
            SessionKey = KeyMaterial.SessionKey(_pairingKey, hello.ClientNonce, serverNonce),
            DeviceName = string.IsNullOrWhiteSpace(hello.DeviceName) ? "Móvil" : hello.DeviceName,
            LastPacketMs = now,
            WindowStartMs = now,
            Released = true,
        };
        byte caps = _sink.GamepadAvailable ? Welcome.CapXbox : (byte)0;
        var welcome = new Welcome(hello.ClientNonce, serverNonce, caps, _foreground).Write();
        ch.Send(PacketCodec.Encode(PacketType.Welcome, ++_active.SeqOut, welcome, _pairingKey));
        Log?.Invoke($"Conectado: {_active.DeviceName} ({ch.Description})");
    }

    private static void CountPacket(Active a, long now)
    {
        a.PacketsWindow++;
        long elapsed = now - a.WindowStartMs;
        if (elapsed >= 1000)
        {
            a.Pps = a.PacketsWindow * 1000.0 / elapsed;
            a.PacketsWindow = 0;
            a.WindowStartMs = now;
        }
    }

    /// <summary>Llamar periódicamente (cada ~50 ms): aplica el seguro y la caducidad de sesión.</summary>
    public void Tick()
    {
        lock (_lock)
        {
            var a = _active;
            if (a is null) return;
            long idle = _clockMs() - a.LastPacketMs;
            if (idle > ExpireAfterMs)
            {
                EndSession("sin señal", sendBye: false);
            }
            else if (idle > ReleaseAfterMs && !a.Released)
            {
                _applier.ReleaseAll();
                a.Released = true;
                Log?.Invoke("Señal perdida: entradas soltadas por seguridad");
            }
        }
    }

    public void SetForeground(string exe)
    {
        lock (_lock)
        {
            if (exe == _foreground) return;
            _foreground = exe;
            if (_active is not null) SendLocked(_active, PacketType.Foreground, SimpleMessages.Foreground(exe));
        }
    }

    private void OnRumble(byte large, byte small)
    {
        lock (_lock)
        {
            if (_active is not null) SendLocked(_active, PacketType.Rumble, SimpleMessages.Rumble(large, small));
        }
    }

    public void Disconnect()
    {
        lock (_lock) EndSession("desconectado desde el PC", sendBye: true);
    }

    private void EndSession(string reason, bool sendBye)
    {
        var a = _active;
        if (a is null) return;
        if (sendBye)
        {
            try { SendLocked(a, PacketType.Bye, ReadOnlySpan<byte>.Empty); } catch { /* el canal puede estar cerrado */ }
        }
        _applier.Reset();
        _active = null;
        Log?.Invoke($"Sesión cerrada: {reason}");
    }

    private static void SendLocked(Active a, PacketType type, ReadOnlySpan<byte> payload)
    {
        try { a.Channel.Send(PacketCodec.Encode(type, ++a.SeqOut, payload, a.SessionKey)); }
        catch (Exception) { /* errores de red transitorios: el latido lo resolverá */ }
    }

    /// <summary>Notifica que un canal TCP se cerró.</summary>
    public void ChannelClosed(IClientChannel ch)
    {
        lock (_lock)
        {
            if (_active is not null && _active.Channel.SameEndpoint(ch)) EndSession("conexión USB cerrada", sendBye: false);
        }
    }

    public SessionSnapshot Snapshot()
    {
        lock (_lock)
        {
            var a = _active;
            if (a is null)
                return new SessionSnapshot(false, "", "", 0, 0, 0, false, _foreground);
            return new SessionSnapshot(true, a.DeviceName, a.Channel.Description, a.RttMs, a.Pps,
                _clockMs() - a.LastPacketMs, _applier.GamepadConnected, _foreground);
        }
    }
}
