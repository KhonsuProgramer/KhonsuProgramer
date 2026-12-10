using KhonsuPad.Core.Protocol;
using KhonsuPad.Core.Security;
using KhonsuPad.Core.Session;
using Xunit;

namespace KhonsuPad.Core.Tests;

internal sealed class RecordingSink : IInputSink
{
    public readonly List<string> Events = new();
    public bool GamepadAvailable { get; set; } = true;
    public event Action<byte, byte>? RumbleRequested;
    public void FireRumble(byte l, byte s) => RumbleRequested?.Invoke(l, s);

    public void KeyDown(byte vk) => Events.Add($"down {vk}");
    public void KeyUp(byte vk) => Events.Add($"up {vk}");
    public void MouseMove(int dx, int dy) => Events.Add($"move {dx} {dy}");
    public void MouseButton(MouseButtons b, bool down) => Events.Add($"mouse {b} {down}");
    public void MouseWheel(int d) => Events.Add($"wheel {d}");
    public void GamepadConnect() => Events.Add("pad connect");
    public void GamepadUpdate(ControllerState s) => Events.Add($"pad {(ushort)s.Buttons:X4} {s.LX}");
    public void GamepadDisconnect() => Events.Add("pad disconnect");
}

internal sealed class FakeChannel : IClientChannel
{
    public readonly List<byte[]> Sent = new();
    public string Description => "fake";
    public bool IsTcp => false;
    public void Send(byte[] packet) => Sent.Add(packet);
    public bool SameEndpoint(IClientChannel other) => ReferenceEquals(this, other);
}

/// <summary>Cliente mínimo de pruebas que habla el protocolo como lo haría el móvil.</summary>
internal sealed class TestClient
{
    private readonly byte[] _key;
    private readonly ReceiverSession _session;
    public readonly FakeChannel Channel = new();
    public byte[]? SessionKey;
    private uint _seq;

    public TestClient(byte[] key, ReceiverSession session) { _key = key; _session = session; }

    public bool Connect()
    {
        var nonce = KeyMaterial.NewNonce();
        _session.HandlePacket(PacketCodec.Encode(PacketType.Hello, ++_seq, new Hello(nonce, 0, "Test").Write(), _key), Channel);
        var raw = Channel.Sent.Select(b => PacketCodec.Parse(b)).LastOrDefault(p => p?.Type == PacketType.Welcome);
        if (raw is null || !raw.Verify(_key)) return false;
        var w = Welcome.Read(raw.Payload);
        Assert.Equal(nonce, w.ClientNonce);
        SessionKey = KeyMaterial.SessionKey(_key, nonce, w.ServerNonce);
        return true;
    }

    public void Send(ControllerState s, uint? seq = null) =>
        _session.HandlePacket(PacketCodec.Encode(PacketType.State, seq ?? ++_seq, s.Write(), SessionKey!), Channel);
}

public class SessionTests
{
    private static (ReceiverSession, RecordingSink, byte[], Func<long>, Action<long>) Make()
    {
        long now = 1000;
        var key = KeyMaterial.NewPairingKey();
        var sink = new RecordingSink();
        var session = new ReceiverSession(key, sink, "PC", 47800, 47801, () => now);
        return (session, sink, key, () => now, v => now = v);
    }

    [Fact]
    public void DiscoverRepliesWithPcIdAndName()
    {
        var (session, _, key, _, _) = Make();
        var ch = new FakeChannel();
        session.HandlePacket(PacketCodec.Encode(PacketType.Discover, 0, ReadOnlySpan<byte>.Empty, null), ch);
        var raw = PacketCodec.Parse(Assert.Single(ch.Sent))!;
        Assert.Equal(PacketType.DiscoverReply, raw.Type);
        var reply = DiscoverReply.Read(raw.Payload);
        Assert.Equal(KeyMaterial.PcId(key), reply.PcId);
        Assert.Equal("PC", reply.Name);
        Assert.Equal(47801, reply.TcpPort);
    }

    [Fact]
    public void WrongKeyIsIgnoredSilently()
    {
        var (session, sink, _, _, _) = Make();
        var client = new TestClient(KeyMaterial.NewPairingKey(), session);
        Assert.False(client.Connect());
        Assert.Empty(client.Channel.Sent);
        Assert.False(session.Snapshot().Connected);
        Assert.Empty(sink.Events);
    }

    [Fact]
    public void KeysAndMouseAreDiffed()
    {
        var (session, sink, key, _, _) = Make();
        var c = new TestClient(key, session);
        Assert.True(c.Connect());
        c.Send(new ControllerState { Keys = new byte[] { 0x57 }, MouseX = 100, MouseY = 50 });
        c.Send(new ControllerState { Keys = new byte[] { 0x57, 0x10 }, MouseX = 110, MouseY = 45, Mouse = MouseButtons.Left });
        c.Send(new ControllerState { Keys = new byte[] { 0x10 }, MouseX = 110, MouseY = 45 });
        Assert.Equal(new[]
        {
            "down 87",
            "down 16", "mouse Left True", "move 10 -5",
            "up 87", "mouse Left False",
        }, sink.Events);
    }

    [Fact]
    public void MouseCounterWrapAroundIsHandled()
    {
        var (session, sink, key, _, _) = Make();
        var c = new TestClient(key, session);
        c.Connect();
        c.Send(new ControllerState { MouseX = int.MaxValue - 2 });
        c.Send(new ControllerState { MouseX = unchecked(int.MaxValue + 3) });
        Assert.Equal(new[] { "move 5 0" }, sink.Events);
    }

    [Fact]
    public void OldOrReplayedSequenceIsDropped()
    {
        var (session, sink, key, _, _) = Make();
        var c = new TestClient(key, session);
        c.Connect();
        c.Send(new ControllerState { Keys = new byte[] { 1 } }, seq: 10);
        c.Send(new ControllerState(), seq: 9);
        c.Send(new ControllerState(), seq: 10);
        Assert.Equal(new[] { "down 1" }, sink.Events);
    }

    [Fact]
    public void FailsafeReleasesAfterSilenceAndExpires()
    {
        var (session, sink, key, clock, setClock) = Make();
        var c = new TestClient(key, session);
        c.Connect();
        c.Send(new ControllerState { Keys = new byte[] { 0x41 }, Mouse = MouseButtons.Right, Flags = ControllerState.FlagGamepad, Buttons = PadButtons.A });
        setClock(clock() + 400); session.Tick();
        Assert.DoesNotContain("up 65", sink.Events);
        setClock(clock() + 200); session.Tick();
        Assert.Contains("up 65", sink.Events);
        Assert.Contains("mouse Right False", sink.Events);
        Assert.Equal("pad 0000 0", sink.Events.Last());
        Assert.True(session.Snapshot().Connected);
        setClock(clock() + 11_000); session.Tick();
        Assert.False(session.Snapshot().Connected);
        Assert.Equal("pad disconnect", sink.Events.Last());
    }

    [Fact]
    public void GamepadConnectsOnlyWhenRequestedAndAvailable()
    {
        var (session, sink, key, _, _) = Make();
        var c = new TestClient(key, session);
        c.Connect();
        c.Send(new ControllerState { Buttons = PadButtons.A });
        Assert.Empty(sink.Events);
        c.Send(new ControllerState { Buttons = PadButtons.A, LX = 123, Flags = ControllerState.FlagGamepad });
        Assert.Equal(new[] { "pad connect", "pad 1000 123" }, sink.Events);
    }

    [Fact]
    public void RumbleAndForegroundAreSentToPhone()
    {
        var (session, sink, key, _, _) = Make();
        var c = new TestClient(key, session);
        c.Connect();
        sink.FireRumble(200, 50);
        session.SetForeground("game.exe");
        var types = c.Channel.Sent.Select(b => PacketCodec.Parse(b)!).Where(p => p.Verify(c.SessionKey!)).ToList();
        Assert.Contains(types, p => p.Type == PacketType.Rumble && p.Payload.SequenceEqual(new byte[] { 200, 50 }));
        Assert.Contains(types, p => p.Type == PacketType.Foreground && new ByteReader(p.Payload).Str() == "game.exe");
    }

    [Fact]
    public void ForgedStateWithPairingKeyIsRejected()
    {
        var (session, sink, key, _, _) = Make();
        var c = new TestClient(key, session);
        c.Connect();
        // Firmado con la clave de emparejamiento en vez de la de sesión: inválido.
        session.HandlePacket(PacketCodec.Encode(PacketType.State, 99, new ControllerState { Keys = new byte[] { 5 } }.Write(), key), c.Channel);
        Assert.Empty(sink.Events);
    }
}
