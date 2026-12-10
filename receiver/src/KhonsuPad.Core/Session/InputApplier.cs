using KhonsuPad.Core.Protocol;

namespace KhonsuPad.Core.Session;

/// <summary>
/// Convierte estados completos consecutivos en eventos (tecla abajo/arriba, movimiento relativo...).
/// Lleva la cuenta de lo que está pulsado para poder soltarlo todo en caso de fallo.
/// </summary>
public sealed class InputApplier
{
    /// <summary>Límite de seguridad para un salto de ratón entre dos paquetes.</summary>
    public const int MaxMouseStep = 20000;

    private readonly IInputSink _sink;
    private readonly HashSet<byte> _keysDown = new();
    private MouseButtons _mouseDown;
    private bool _haveBaseline;
    private int _lastMouseX, _lastMouseY, _lastWheel;
    private bool _gamepadConnected;
    private bool _gamepadDirty;

    public InputApplier(IInputSink sink) => _sink = sink;

    public bool GamepadConnected => _gamepadConnected;
    public IReadOnlyCollection<byte> KeysDown => _keysDown;

    public void Apply(ControllerState s)
    {
        // Teclas
        var next = new HashSet<byte>(s.Keys);
        foreach (var vk in _keysDown.Where(k => !next.Contains(k)).ToList())
        {
            _sink.KeyUp(vk);
            _keysDown.Remove(vk);
        }
        foreach (var vk in next)
            if (_keysDown.Add(vk)) _sink.KeyDown(vk);

        // Botones del ratón
        foreach (MouseButtons b in new[] { MouseButtons.Left, MouseButtons.Right, MouseButtons.Middle, MouseButtons.X1, MouseButtons.X2 })
        {
            bool want = (s.Mouse & b) != 0, have = (_mouseDown & b) != 0;
            if (want != have) _sink.MouseButton(b, want);
        }
        _mouseDown = s.Mouse;

        // Movimiento y rueda a partir de contadores acumulados (tolera pérdida de paquetes).
        if (!_haveBaseline)
        {
            _haveBaseline = true;
        }
        else
        {
            int dx = Clamp(unchecked(s.MouseX - _lastMouseX));
            int dy = Clamp(unchecked(s.MouseY - _lastMouseY));
            if (dx != 0 || dy != 0) _sink.MouseMove(dx, dy);
            int dw = Clamp(unchecked(s.Wheel - _lastWheel));
            if (dw != 0) _sink.MouseWheel(dw);
        }
        _lastMouseX = s.MouseX; _lastMouseY = s.MouseY; _lastWheel = s.Wheel;

        // Mando virtual
        if (s.WantsGamepad && _sink.GamepadAvailable)
        {
            if (!_gamepadConnected) { _sink.GamepadConnect(); _gamepadConnected = true; }
            _sink.GamepadUpdate(s);
            _gamepadDirty = true;
        }
    }

    /// <summary>Suelta teclas y botones y centra el mando, sin cerrar la sesión.</summary>
    public void ReleaseAll()
    {
        foreach (var vk in _keysDown.ToList()) _sink.KeyUp(vk);
        _keysDown.Clear();
        foreach (MouseButtons b in new[] { MouseButtons.Left, MouseButtons.Right, MouseButtons.Middle, MouseButtons.X1, MouseButtons.X2 })
            if ((_mouseDown & b) != 0) _sink.MouseButton(b, false);
        _mouseDown = MouseButtons.None;
        if (_gamepadConnected && _gamepadDirty)
        {
            _sink.GamepadUpdate(ControllerState.Neutral);
            _gamepadDirty = false;
        }
        // El siguiente estado vuelve a fijar la referencia del ratón: evita saltos tras un corte.
        _haveBaseline = false;
    }

    /// <summary>Fin de sesión: suelta todo y desconecta el mando virtual.</summary>
    public void Reset()
    {
        ReleaseAll();
        if (_gamepadConnected) { _sink.GamepadDisconnect(); _gamepadConnected = false; }
    }

    private static int Clamp(int v) => Math.Clamp(v, -MaxMouseStep, MaxMouseStep);
}
