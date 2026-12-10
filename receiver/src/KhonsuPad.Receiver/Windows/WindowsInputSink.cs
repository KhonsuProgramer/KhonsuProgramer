using KhonsuPad.Core.Protocol;
using KhonsuPad.Core.Session;
using Nefarius.ViGEm.Client;
using Nefarius.ViGEm.Client.Targets;
using Nefarius.ViGEm.Client.Targets.Xbox360;

namespace KhonsuPad.Receiver.Windows;

/// <summary>Teclado y ratón con SendInput; mando Xbox 360 virtual con ViGEmBus (si está instalado).</summary>
internal sealed class WindowsInputSink : IInputSink, IDisposable
{
    private readonly ViGEmClient? _vigem;
    private IXbox360Controller? _pad;

    public string? GamepadError { get; }
    public bool GamepadAvailable => _vigem is not null;
    public event Action<byte, byte>? RumbleRequested;

    private static readonly (PadButtons bit, Xbox360Button button)[] ButtonMap =
    {
        (PadButtons.DPadUp, Xbox360Button.Up), (PadButtons.DPadDown, Xbox360Button.Down),
        (PadButtons.DPadLeft, Xbox360Button.Left), (PadButtons.DPadRight, Xbox360Button.Right),
        (PadButtons.Start, Xbox360Button.Start), (PadButtons.Back, Xbox360Button.Back),
        (PadButtons.LeftThumb, Xbox360Button.LeftThumb), (PadButtons.RightThumb, Xbox360Button.RightThumb),
        (PadButtons.LeftShoulder, Xbox360Button.LeftShoulder), (PadButtons.RightShoulder, Xbox360Button.RightShoulder),
        (PadButtons.Guide, Xbox360Button.Guide),
        (PadButtons.A, Xbox360Button.A), (PadButtons.B, Xbox360Button.B),
        (PadButtons.X, Xbox360Button.X), (PadButtons.Y, Xbox360Button.Y),
    };

    public WindowsInputSink()
    {
        try
        {
            _vigem = new ViGEmClient();
        }
        catch (Exception ex)
        {
            _vigem = null;
            GamepadError = ex is Nefarius.ViGEm.Client.Exceptions.VigemBusNotFoundException
                ? "ViGEmBus no está instalado: solo teclado y ratón."
                : $"Mando virtual no disponible: {ex.Message}";
        }
    }

    public void KeyDown(byte vk) => NativeInput.Key(vk, true);
    public void KeyUp(byte vk) => NativeInput.Key(vk, false);
    public void MouseMove(int dx, int dy) => NativeInput.MouseMove(dx, dy);
    public void MouseButton(Core.Protocol.MouseButtons button, bool down) => NativeInput.MouseButton(button, down);
    public void MouseWheel(int delta) => NativeInput.MouseWheel(delta);

    public void GamepadConnect()
    {
        if (_vigem is null || _pad is not null) return;
        _pad = _vigem.CreateXbox360Controller();
        _pad.AutoSubmitReport = false;
        _pad.FeedbackReceived += (_, e) => RumbleRequested?.Invoke(e.LargeMotor, e.SmallMotor);
        _pad.Connect();
    }

    public void GamepadUpdate(ControllerState s)
    {
        var pad = _pad;
        if (pad is null) return;
        foreach (var (bit, button) in ButtonMap)
            pad.SetButtonState(button, (s.Buttons & bit) != 0);
        pad.SetAxisValue(Xbox360Axis.LeftThumbX, s.LX);
        pad.SetAxisValue(Xbox360Axis.LeftThumbY, s.LY);
        pad.SetAxisValue(Xbox360Axis.RightThumbX, s.RX);
        pad.SetAxisValue(Xbox360Axis.RightThumbY, s.RY);
        pad.SetSliderValue(Xbox360Slider.LeftTrigger, s.LT);
        pad.SetSliderValue(Xbox360Slider.RightTrigger, s.RT);
        pad.SubmitReport();
    }

    public void GamepadDisconnect()
    {
        var pad = _pad;
        _pad = null;
        if (pad is null) return;
        try { pad.Disconnect(); } catch { }
        RumbleRequested?.Invoke(0, 0);
    }

    public void Dispose()
    {
        GamepadDisconnect();
        _vigem?.Dispose();
    }
}
