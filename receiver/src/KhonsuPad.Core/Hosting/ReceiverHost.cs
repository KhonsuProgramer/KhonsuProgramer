using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using KhonsuPad.Core.Session;

namespace KhonsuPad.Core.Hosting;

/// <summary>Escucha UDP (WiFi / anclaje USB) y TCP (ADB) y entrega los paquetes a la sesión.</summary>
public sealed class ReceiverHost : IDisposable
{
    private readonly CancellationTokenSource _cts = new();
    private UdpClient? _udp;
    private TcpListener? _tcp;
    private Timer? _ticker;

    public ReceiverSession Session { get; }
    public event Action<string>? Log;

    public ReceiverHost(ReceiverConfig config, IInputSink sink)
    {
        Session = new ReceiverSession(config.KeyBytes(), sink, config.PcName, config.UdpPort, config.TcpPort);
        Session.Log += m => Log?.Invoke(m);
    }

    public void Start()
    {
        _udp = new UdpClient(AddressFamily.InterNetwork);
        _udp.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
        if (OperatingSystem.IsWindows())
        {
            // Evita que un ICMP "port unreachable" rompa ReceiveAsync (WSAECONNRESET) en Windows.
            const int SIO_UDP_CONNRESET = -1744830452;
            try { _udp.Client.IOControl(SIO_UDP_CONNRESET, new byte[] { 0, 0, 0, 0 }, null); } catch { }
        }
        _udp.Client.Bind(new IPEndPoint(IPAddress.Any, Session.UdpPort));
        _ = Task.Run(UdpLoop);

        _tcp = new TcpListener(IPAddress.Any, Session.TcpPort);
        _tcp.Start();
        _ = Task.Run(TcpAcceptLoop);

        _ticker = new Timer(_ => Session.Tick(), null, 50, 50);
        Log?.Invoke($"Escuchando UDP {Session.UdpPort} y TCP {Session.TcpPort}");
    }

    private async Task UdpLoop()
    {
        var ct = _cts.Token;
        while (!ct.IsCancellationRequested)
        {
            UdpReceiveResult r;
            try { r = await _udp!.ReceiveAsync(ct); }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException) { continue; }
            Session.HandlePacket(r.Buffer, new UdpChannel(_udp!, r.RemoteEndPoint));
        }
    }

    private async Task TcpAcceptLoop()
    {
        var ct = _cts.Token;
        while (!ct.IsCancellationRequested)
        {
            TcpClient client;
            try { client = await _tcp!.AcceptTcpClientAsync(ct); }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException) { continue; }
            _ = Task.Run(() => TcpClientLoop(client, ct));
        }
    }

    private async Task TcpClientLoop(TcpClient client, CancellationToken ct)
    {
        client.NoDelay = true;
        var channel = new TcpChannel(client);
        var stream = client.GetStream();
        var lenBuf = new byte[2];
        var buf = new byte[2048];
        try
        {
            while (!ct.IsCancellationRequested)
            {
                await stream.ReadExactlyAsync(lenBuf, ct);
                int len = BinaryPrimitives.ReadUInt16LittleEndian(lenBuf);
                if (len == 0 || len > buf.Length) break;
                await stream.ReadExactlyAsync(buf.AsMemory(0, len), ct);
                Session.HandlePacket(buf.AsSpan(0, len), channel);
            }
        }
        catch (Exception) { /* conexión cerrada */ }
        finally
        {
            Session.ChannelClosed(channel);
            client.Dispose();
        }
    }

    public void Dispose()
    {
        try { Session.Disconnect(); } catch { }
        _cts.Cancel();
        _ticker?.Dispose();
        _udp?.Dispose();
        _tcp?.Stop();
    }
}

internal sealed class UdpChannel : IClientChannel
{
    private readonly UdpClient _udp;
    public IPEndPoint Endpoint { get; }

    public UdpChannel(UdpClient udp, IPEndPoint ep) { _udp = udp; Endpoint = ep; }

    public string Description => $"WiFi/USB {Endpoint.Address}";
    public bool IsTcp => false;
    public void Send(byte[] packet) => _udp.Send(packet, packet.Length, Endpoint);
    public bool SameEndpoint(IClientChannel other) => other is UdpChannel u && u.Endpoint.Equals(Endpoint);
}

internal sealed class TcpChannel : IClientChannel
{
    private readonly TcpClient _client;
    private readonly object _writeLock = new();

    public TcpChannel(TcpClient client) => _client = client;

    public string Description => "USB (ADB)";
    public bool IsTcp => true;

    public void Send(byte[] packet)
    {
        var frame = new byte[packet.Length + 2];
        BinaryPrimitives.WriteUInt16LittleEndian(frame, (ushort)packet.Length);
        packet.CopyTo(frame, 2);
        lock (_writeLock) _client.GetStream().Write(frame);
    }

    public bool SameEndpoint(IClientChannel other) => ReferenceEquals(other, this);
}
