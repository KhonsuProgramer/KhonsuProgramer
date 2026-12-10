namespace KhonsuPad.Receiver;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        using var mutex = new Mutex(true, "KhonsuPad.Receiver.SingleInstance", out bool isNew);
        if (!isNew)
        {
            MessageBox.Show("KhonsuPad ya se está ejecutando (mira el icono junto al reloj).", "KhonsuPad",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}
