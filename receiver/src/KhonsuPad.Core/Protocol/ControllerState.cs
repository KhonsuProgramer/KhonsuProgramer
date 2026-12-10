namespace KhonsuPad.Core.Protocol;

[Flags]
public enum PadButtons : ushort
{
    None = 0,
    DPadUp = 0x0001,
    DPadDown = 0x0002,
    DPadLeft = 0x0004,
    DPadRight = 0x0008,
    Start = 0x0010,
    Back = 0x0020,
    LeftThumb = 0x0040,
    RightThumb = 0x0080,
    LeftShoulder = 0x0100,
    RightShoulder = 0x0200,
    Guide = 0x0400,
    A = 0x1000,
    B = 0x2000,
    X = 0x4000,
    Y = 0x8000,
}

[Flags]
public enum MouseButtons : byte
{
    None = 0,
    Left = 0x01,
    Right = 0x02,
    Middle = 0x04,
    X1 = 0x08,
    X2 = 0x10,
}

/// <summary>Estado completo del control enviado en cada paquete STATE.</summary>
public sealed record ControllerState
{
    public const byte FlagGamepad = 0x01;

    public uint TimeMs { get; init; }
    public PadButtons Buttons { get; init; }
    public short LX { get; init; }
    public short LY { get; init; }
    public short RX { get; init; }
    public short RY { get; init; }
    public byte LT { get; init; }
    public byte RT { get; init; }
    public MouseButtons Mouse { get; init; }
    public int MouseX { get; init; }
    public int MouseY { get; init; }
    public int Wheel { get; init; }
    public byte Flags { get; init; }
    public byte[] Keys { get; init; } = Array.Empty<byte>();

    public bool WantsGamepad => (Flags & FlagGamepad) != 0;

    public static readonly ControllerState Neutral = new();

    public byte[] Write()
    {
        var w = new ByteWriter(48)
            .U32(TimeMs).U16((ushort)Buttons)
            .I16(LX).I16(LY).I16(RX).I16(RY)
            .U8(LT).U8(RT).U8((byte)Mouse)
            .I32(MouseX).I32(MouseY).I32(Wheel)
            .U8(Flags);
        int n = Math.Min(Keys.Length, 255);
        w.U8(n).Bytes(Keys.AsSpan(0, n));
        return w.ToArray();
    }

    public static ControllerState Read(ReadOnlySpan<byte> p)
    {
        var r = new ByteReader(p);
        var s = new ControllerState
        {
            TimeMs = r.U32(),
            Buttons = (PadButtons)r.U16(),
            LX = r.I16(), LY = r.I16(), RX = r.I16(), RY = r.I16(),
            LT = r.U8(), RT = r.U8(),
            Mouse = (MouseButtons)r.U8(),
            MouseX = r.I32(), MouseY = r.I32(), Wheel = r.I32(),
            Flags = r.U8(),
        };
        int n = r.U8();
        return s with { Keys = r.Bytes(n) };
    }
}
