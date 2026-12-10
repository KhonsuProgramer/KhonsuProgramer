using System.Buffers.Binary;
using System.Security.Cryptography;

namespace KhonsuPad.Core.Protocol;

public enum PacketType : byte
{
    Discover = 0x01,
    DiscoverReply = 0x02,
    Hello = 0x10,
    Welcome = 0x11,
    State = 0x20,
    Ping = 0x30,
    Pong = 0x31,
    Rumble = 0x40,
    Foreground = 0x41,
    Bye = 0x50,
}

/// <summary>Paquete recibido y validado a nivel de cabecera (la firma se comprueba aparte).</summary>
public sealed class RawPacket
{
    public required PacketType Type { get; init; }
    public required uint Seq { get; init; }
    public required byte[] Payload { get; init; }
    internal byte[]? Signed { get; init; }
    internal byte[]? Tag { get; init; }

    public bool Verify(byte[] key)
    {
        if (Signed is null || Tag is null) return false;
        var expected = PacketCodec.ComputeTag(key, Signed);
        return CryptographicOperations.FixedTimeEquals(expected, Tag);
    }
}

public static class PacketCodec
{
    public const byte Magic0 = 0x4B; // 'K'
    public const byte Magic1 = 0x50; // 'P'
    public const byte Version = 1;
    public const int HeaderSize = 8;
    public const int TagSize = 8;
    public const int MaxPacketSize = 1200;

    public static bool IsAuthenticated(PacketType t) =>
        t != PacketType.Discover && t != PacketType.DiscoverReply;

    public static byte[] ComputeTag(byte[] key, ReadOnlySpan<byte> data)
    {
        Span<byte> mac = stackalloc byte[32];
        HMACSHA256.HashData(key, data, mac);
        return mac[..TagSize].ToArray();
    }

    /// <summary>Codifica un paquete. <paramref name="key"/> es obligatorio para tipos autenticados.</summary>
    public static byte[] Encode(PacketType type, uint seq, ReadOnlySpan<byte> payload, byte[]? key)
    {
        bool auth = IsAuthenticated(type);
        if (auth && key is null) throw new ArgumentNullException(nameof(key), $"{type} necesita clave");
        int len = HeaderSize + payload.Length + (auth ? TagSize : 0);
        var buf = new byte[len];
        buf[0] = Magic0; buf[1] = Magic1; buf[2] = Version; buf[3] = (byte)type;
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(4), seq);
        payload.CopyTo(buf.AsSpan(HeaderSize));
        if (auth)
        {
            var tag = ComputeTag(key!, buf.AsSpan(0, HeaderSize + payload.Length));
            tag.CopyTo(buf.AsSpan(HeaderSize + payload.Length));
        }
        return buf;
    }

    /// <summary>Analiza la cabecera. Devuelve null si no es un paquete KhonsuPad v1 bien formado.</summary>
    public static RawPacket? Parse(ReadOnlySpan<byte> data)
    {
        if (data.Length < HeaderSize || data.Length > MaxPacketSize) return null;
        if (data[0] != Magic0 || data[1] != Magic1 || data[2] != Version) return null;
        var type = (PacketType)data[3];
        if (!Enum.IsDefined(type)) return null;
        uint seq = BinaryPrimitives.ReadUInt32LittleEndian(data[4..]);
        if (!IsAuthenticated(type))
            return new RawPacket { Type = type, Seq = seq, Payload = data[HeaderSize..].ToArray() };
        if (data.Length < HeaderSize + TagSize) return null;
        int payloadLen = data.Length - HeaderSize - TagSize;
        return new RawPacket
        {
            Type = type,
            Seq = seq,
            Payload = data.Slice(HeaderSize, payloadLen).ToArray(),
            Signed = data[..(HeaderSize + payloadLen)].ToArray(),
            Tag = data[(HeaderSize + payloadLen)..].ToArray(),
        };
    }
}

// ---------- Mensajes ----------

public sealed record DiscoverReply(byte[] PcId, int UdpPort, int TcpPort, string Name)
{
    public byte[] Write() => new ByteWriter().Bytes(PcId).U16(UdpPort).U16(TcpPort).Str(Name).ToArray();

    public static DiscoverReply Read(ReadOnlySpan<byte> p)
    {
        var r = new ByteReader(p);
        return new DiscoverReply(r.Bytes(8), r.U16(), r.U16(), r.Str());
    }
}

public sealed record Hello(byte[] ClientNonce, byte Flags, string DeviceName)
{
    public byte[] Write() => new ByteWriter().Bytes(ClientNonce).U8(Flags).Str(DeviceName).ToArray();

    public static Hello Read(ReadOnlySpan<byte> p)
    {
        var r = new ByteReader(p);
        return new Hello(r.Bytes(8), r.U8(), r.Str());
    }
}

public sealed record Welcome(byte[] ClientNonce, byte[] ServerNonce, byte Capabilities, string Foreground)
{
    public const byte CapXbox = 0x01;

    public byte[] Write() =>
        new ByteWriter().Bytes(ClientNonce).Bytes(ServerNonce).U8(Capabilities).Str(Foreground).ToArray();

    public static Welcome Read(ReadOnlySpan<byte> p)
    {
        var r = new ByteReader(p);
        return new Welcome(r.Bytes(8), r.Bytes(8), r.U8(), r.Str());
    }
}

public sealed record Ping(uint TimeMs, int LastRttMs)
{
    public byte[] Write() => new ByteWriter().U32(TimeMs).U16(Math.Clamp(LastRttMs, 0, 65535)).ToArray();

    public static Ping Read(ReadOnlySpan<byte> p)
    {
        var r = new ByteReader(p);
        return new Ping(r.U32(), r.U16());
    }
}

public static class SimpleMessages
{
    public static byte[] Pong(uint timeMs) => new ByteWriter().U32(timeMs).ToArray();
    public static byte[] Rumble(byte large, byte small) => new ByteWriter().U8(large).U8(small).ToArray();
    public static byte[] Foreground(string exe) => new ByteWriter().Str(exe).ToArray();
}
