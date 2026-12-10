using KhonsuPad.Core.Protocol;

namespace KhonsuPad.Core.Session;

/// <summary>
/// Destino de la entrada en el PC. En Windows: SendInput + ViGEm. En la CLI: registro en consola.
/// Las llamadas llegan siempre serializadas (nunca en paralelo).
/// </summary>
public interface IInputSink
{
    /// <summary>True si este destino puede crear un mando Xbox virtual.</summary>
    bool GamepadAvailable { get; }

    void KeyDown(byte vk);
    void KeyUp(byte vk);
    void MouseMove(int dx, int dy);
    void MouseButton(MouseButtons button, bool down);
    void MouseWheel(int delta);

    void GamepadConnect();
    void GamepadUpdate(ControllerState state);
    void GamepadDisconnect();

    /// <summary>El juego pidió vibración (motor grande, motor pequeño, 0..255).</summary>
    event Action<byte, byte>? RumbleRequested;
}

/// <summary>Un cliente conectado por UDP o TCP.</summary>
public interface IClientChannel
{
    string Description { get; }
    bool IsTcp { get; }
    void Send(byte[] packet);
    bool SameEndpoint(IClientChannel other);
}
