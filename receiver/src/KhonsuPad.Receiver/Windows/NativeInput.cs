using System.Runtime.InteropServices;

namespace KhonsuPad.Receiver.Windows;

/// <summary>Envoltorio de SendInput. Usa códigos de escaneo: los juegos con DirectInput/RawInput los leen mejor que los VK.</summary>
internal static class NativeInput
{
    private const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001, KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_SCANCODE = 0x0008;
    private const uint MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_LEFTDOWN = 0x0002, MOUSEEVENTF_LEFTUP = 0x0004,
        MOUSEEVENTF_RIGHTDOWN = 0x0008, MOUSEEVENTF_RIGHTUP = 0x0010, MOUSEEVENTF_MIDDLEDOWN = 0x0020,
        MOUSEEVENTF_MIDDLEUP = 0x0040, MOUSEEVENTF_XDOWN = 0x0080, MOUSEEVENTF_XUP = 0x0100, MOUSEEVENTF_WHEEL = 0x0800;
    private const uint MAPVK_VK_TO_VSC_EX = 4;

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT { public uint type; public InputUnion u; }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern uint MapVirtualKeyW(uint uCode, uint uMapType);

    private static void Send(INPUT input) => SendInput(1, new[] { input }, Marshal.SizeOf<INPUT>());

    public static void Key(byte vk, bool down)
    {
        uint scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC_EX);
        var ki = new KEYBDINPUT();
        if (scan != 0)
        {
            ki.wScan = (ushort)(scan & 0xFF);
            ki.dwFlags = KEYEVENTF_SCANCODE;
            if ((scan & 0xFF00) == 0xE000 || (scan & 0xFF00) == 0xE100) ki.dwFlags |= KEYEVENTF_EXTENDEDKEY;
        }
        else
        {
            ki.wVk = vk; // teclas sin código de escaneo (multimedia...)
        }
        if (!down) ki.dwFlags |= KEYEVENTF_KEYUP;
        Send(new INPUT { type = INPUT_KEYBOARD, u = new InputUnion { ki = ki } });
    }

    public static void MouseMove(int dx, int dy) =>
        Send(new INPUT { type = INPUT_MOUSE, u = new InputUnion { mi = new MOUSEINPUT { dx = dx, dy = dy, dwFlags = MOUSEEVENTF_MOVE } } });

    public static void MouseWheel(int delta) =>
        Send(new INPUT { type = INPUT_MOUSE, u = new InputUnion { mi = new MOUSEINPUT { mouseData = unchecked((uint)delta), dwFlags = MOUSEEVENTF_WHEEL } } });

    public static void MouseButton(Core.Protocol.MouseButtons b, bool down)
    {
        uint flags, data = 0;
        switch (b)
        {
            case Core.Protocol.MouseButtons.Left: flags = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP; break;
            case Core.Protocol.MouseButtons.Right: flags = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP; break;
            case Core.Protocol.MouseButtons.Middle: flags = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP; break;
            case Core.Protocol.MouseButtons.X1: flags = down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; data = 1; break;
            case Core.Protocol.MouseButtons.X2: flags = down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; data = 2; break;
            default: return;
        }
        Send(new INPUT { type = INPUT_MOUSE, u = new InputUnion { mi = new MOUSEINPUT { dwFlags = flags, mouseData = data } } });
    }
}
