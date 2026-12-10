using System.Buffers.Binary;
using System.Text;

namespace KhonsuPad.Core.Protocol;

/// <summary>Escritor little-endian para payloads del protocolo.</summary>
public sealed class ByteWriter
{
    private byte[] _buf;
    public int Length { get; private set; }

    public ByteWriter(int capacity = 64) => _buf = new byte[capacity];

    private Span<byte> Grow(int n)
    {
        if (Length + n > _buf.Length)
            Array.Resize(ref _buf, Math.Max(_buf.Length * 2, Length + n));
        var span = _buf.AsSpan(Length, n);
        Length += n;
        return span;
    }

    public ByteWriter U8(int v) { Grow(1)[0] = (byte)v; return this; }
    public ByteWriter U16(int v) { BinaryPrimitives.WriteUInt16LittleEndian(Grow(2), (ushort)v); return this; }
    public ByteWriter I16(int v) { BinaryPrimitives.WriteInt16LittleEndian(Grow(2), (short)v); return this; }
    public ByteWriter U32(uint v) { BinaryPrimitives.WriteUInt32LittleEndian(Grow(4), v); return this; }
    public ByteWriter I32(int v) { BinaryPrimitives.WriteInt32LittleEndian(Grow(4), v); return this; }
    public ByteWriter Bytes(ReadOnlySpan<byte> b) { b.CopyTo(Grow(b.Length)); return this; }

    public ByteWriter Str(string s)
    {
        var bytes = Encoding.UTF8.GetBytes(s ?? "");
        int n = bytes.Length;
        if (n > 255)
        {
            // Truncar sin partir un carácter UTF-8 multibyte.
            n = 255;
            while (n > 0 && (bytes[n] & 0xC0) == 0x80) n--;
        }
        U8(n);
        return Bytes(bytes.AsSpan(0, n));
    }

    public byte[] ToArray() => _buf.AsSpan(0, Length).ToArray();
}

/// <summary>Lector little-endian. Lanza <see cref="FormatException"/> si el payload es corto.</summary>
public ref struct ByteReader
{
    private readonly ReadOnlySpan<byte> _data;
    private int _pos;

    public ByteReader(ReadOnlySpan<byte> data) { _data = data; _pos = 0; }

    public int Remaining => _data.Length - _pos;

    private ReadOnlySpan<byte> Take(int n)
    {
        if (_pos + n > _data.Length) throw new FormatException("Payload truncado");
        var s = _data.Slice(_pos, n);
        _pos += n;
        return s;
    }

    public byte U8() => Take(1)[0];
    public ushort U16() => BinaryPrimitives.ReadUInt16LittleEndian(Take(2));
    public short I16() => BinaryPrimitives.ReadInt16LittleEndian(Take(2));
    public uint U32() => BinaryPrimitives.ReadUInt32LittleEndian(Take(4));
    public int I32() => BinaryPrimitives.ReadInt32LittleEndian(Take(4));
    public byte[] Bytes(int n) => Take(n).ToArray();
    public string Str() { int n = U8(); return Encoding.UTF8.GetString(Take(n)); }
}
