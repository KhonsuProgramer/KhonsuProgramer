using System.Text.Json;
using KhonsuPad.Core.Protocol;
using KhonsuPad.Core.Security;
using Xunit;

namespace KhonsuPad.Core.Tests;

public class ProtocolTests
{
    [Fact]
    public void Base32RoundTripAndTypos()
    {
        var key = Enumerable.Range(0, 16).Select(i => (byte)(i * 17)).ToArray();
        var enc = Base32.Encode(key);
        Assert.Equal(26, enc.Length);
        Assert.Equal(key, Base32.Decode(enc));
        Assert.Equal(key, Base32.Decode(Base32.Grouped(enc).ToLowerInvariant()));
        Assert.Equal(Base32.Decode("OIB"), Base32.Decode("018"));
        Assert.Throws<FormatException>(() => Base32.Decode("AB!C"));
    }

    [Fact]
    public void StateRoundTrip()
    {
        var s = new ControllerState
        {
            TimeMs = 123456, Buttons = PadButtons.A | PadButtons.DPadLeft,
            LX = -32768, LY = 32767, RX = 5, RY = -5, LT = 255, RT = 1,
            Mouse = MouseButtons.Left | MouseButtons.X2, MouseX = -7, MouseY = int.MaxValue, Wheel = 240,
            Flags = 1, Keys = new byte[] { 0x57, 0x41 },
        };
        var back = ControllerState.Read(s.Write());
        Assert.Equal(s.Write(), back.Write());
        Assert.Equal(s.Keys, back.Keys);
    }

    [Fact]
    public void TamperedPacketFailsVerification()
    {
        var key = KeyMaterial.NewPairingKey();
        var pkt = PacketCodec.Encode(PacketType.Ping, 3, new Ping(1, 2).Write(), key);
        Assert.True(PacketCodec.Parse(pkt)!.Verify(key));
        pkt[9] ^= 1;
        Assert.False(PacketCodec.Parse(pkt)!.Verify(key));
    }

    [Fact]
    public void RejectsGarbage()
    {
        Assert.Null(PacketCodec.Parse(new byte[] { 1, 2, 3 }));
        Assert.Null(PacketCodec.Parse(new byte[] { 0x4B, 0x50, 9, 0x20, 0, 0, 0, 0 }));
        Assert.Null(PacketCodec.Parse(new byte[] { 0x4B, 0x50, 1, 0x77, 0, 0, 0, 0 }));
    }

    /// <summary>Los mismos vectores se comprueban en el núcleo Kotlin de la app.</summary>
    [Fact]
    public void MatchesSharedTestVectors()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "test-vectors.json")));
        var root = doc.RootElement;
        var key = Convert.FromHexString(root.GetProperty("pairingKeyHex").GetString()!);
        Assert.Equal(root.GetProperty("pairingKeyBase32").GetString(), Base32.Encode(key));
        Assert.Equal(root.GetProperty("pcIdHex").GetString(), Convert.ToHexString(KeyMaterial.PcId(key)).ToLowerInvariant());

        var cn = Convert.FromHexString(root.GetProperty("clientNonceHex").GetString()!);
        var sn = Convert.FromHexString(root.GetProperty("serverNonceHex").GetString()!);
        var sk = KeyMaterial.SessionKey(key, cn, sn);
        Assert.Equal(root.GetProperty("sessionKeyHex").GetString(), Convert.ToHexString(sk).ToLowerInvariant());

        var hello = PacketCodec.Encode(PacketType.Hello, 1, new Hello(cn, 0, "Pixel").Write(), key);
        Assert.Equal(root.GetProperty("helloPacketHex").GetString(), Convert.ToHexString(hello).ToLowerInvariant());

        var state = new ControllerState
        {
            TimeMs = 1000, Buttons = PadButtons.A | PadButtons.RightShoulder, LX = 16384, LY = -16384, RX = 0, RY = 32767,
            LT = 0, RT = 255, Mouse = MouseButtons.Left, MouseX = 120, MouseY = -40, Wheel = 120, Flags = 1,
            Keys = new byte[] { 0x57, 0x10 },
        };
        var statePkt = PacketCodec.Encode(PacketType.State, 2, state.Write(), sk);
        Assert.Equal(root.GetProperty("statePacketHex").GetString(), Convert.ToHexString(statePkt).ToLowerInvariant());
    }
}
