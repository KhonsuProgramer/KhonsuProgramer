using KhonsuPad.Core.Hosting;
using KhonsuPad.Core.Security;
using KhonsuPad.Receiver.Windows;
using QRCoder;

namespace KhonsuPad.Receiver;

/// <summary>Ventana principal: QR de emparejamiento, estado de la conexión y opciones. Se minimiza a la bandeja.</summary>
internal sealed class MainForm : Form
{
    private static readonly Color Bg = Color.FromArgb(18, 18, 24);
    private static readonly Color Panel = Color.FromArgb(28, 28, 38);
    private static readonly Color Accent = Color.FromArgb(124, 92, 255);
    private static readonly Color Muted = Color.FromArgb(150, 150, 170);
    private static readonly Color Good = Color.FromArgb(70, 210, 140);
    private static readonly Color Warn = Color.FromArgb(255, 190, 70);

    private readonly string _configPath = ReceiverConfig.DefaultPath();
    private readonly ReceiverConfig _config;
    private readonly WindowsInputSink _sink;
    private readonly ReceiverHost _host;

    private readonly PictureBox _qr = new() { SizeMode = PictureBoxSizeMode.Zoom, Size = new Size(260, 260), BackColor = Color.White };
    private readonly Label _status = new() { AutoSize = true, Font = new Font("Segoe UI Semibold", 16f), ForeColor = Muted, Text = "Esperando al móvil…" };
    private readonly Label _details = new() { AutoSize = true, Font = new Font("Segoe UI", 10f), ForeColor = Muted };
    private readonly Label _key = new() { AutoSize = true, Font = new Font("Consolas", 13f, FontStyle.Bold), ForeColor = Color.White };
    private readonly Label _ips = new() { AutoSize = true, Font = new Font("Segoe UI", 9.5f), ForeColor = Muted };
    private readonly Label _gamepad = new() { AutoSize = true, Font = new Font("Segoe UI", 9.5f) };
    private readonly ListBox _log = new() { Dock = DockStyle.Fill, BackColor = Panel, ForeColor = Muted, BorderStyle = BorderStyle.None, Font = new Font("Consolas", 9f), IntegralHeight = false };
    private readonly CheckBox _autoAdb = new() { Text = "USB con ADB automático", ForeColor = Color.White, AutoSize = true };
    private readonly CheckBox _startMin = new() { Text = "Iniciar minimizado", ForeColor = Color.White, AutoSize = true };
    private readonly NotifyIcon _tray = new();
    private readonly System.Windows.Forms.Timer _uiTimer = new() { Interval = 250 };
    private readonly System.Windows.Forms.Timer _fgTimer = new() { Interval = 500 };
    private readonly System.Windows.Forms.Timer _adbTimer = new() { Interval = 4000 };
    private bool _adbBusy;
    private bool _wasConnected;
    private bool _exiting;

    public MainForm()
    {
        _config = ReceiverConfig.LoadOrCreate(_configPath);
        _sink = new WindowsInputSink();
        _host = new ReceiverHost(_config, _sink);
        _host.Log += m => AddLog(m);

        Text = "KhonsuPad Receptor";
        BackColor = Bg;
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 10f);
        ClientSize = new Size(820, 560);
        MinimumSize = new Size(760, 520);
        StartPosition = FormStartPosition.CenterScreen;
        Icon = SystemIcons.Application;

        BuildLayout();
        BuildTray();
        RefreshPairing();

        _gamepad.Text = _sink.GamepadAvailable ? "🎮 Mando Xbox virtual disponible" : $"⚠ {_sink.GamepadError}";
        _gamepad.ForeColor = _sink.GamepadAvailable ? Good : Warn;

        _autoAdb.Checked = _config.AutoAdb;
        _autoAdb.CheckedChanged += (_, _) => { _config.AutoAdb = _autoAdb.Checked; _config.Save(_configPath); };
        _startMin.Checked = _config.StartMinimized;
        _startMin.CheckedChanged += (_, _) => { _config.StartMinimized = _startMin.Checked; _config.Save(_configPath); };

        try
        {
            _host.Start();
        }
        catch (Exception ex)
        {
            MessageBox.Show($"No se pudo abrir los puertos {_config.UdpPort}/{_config.TcpPort}: {ex.Message}", "KhonsuPad",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        }

        _uiTimer.Tick += (_, _) => RefreshStatus();
        _fgTimer.Tick += (_, _) => { var exe = ForegroundApp.CurrentExe(); if (exe is not null) _host.Session.SetForeground(exe); };
        _adbTimer.Tick += async (_, _) => await AutoAdbTick();
        _uiTimer.Start(); _fgTimer.Start(); _adbTimer.Start();

        if (_config.StartMinimized)
        {
            WindowState = FormWindowState.Minimized;
            ShowInTaskbar = false;
            Load += (_, _) => Hide();
        }
    }

    private void BuildLayout()
    {
        var root = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2, Padding = new Padding(18) };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 300));
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        root.RowStyles.Add(new RowStyle(SizeType.Absolute, 360));
        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        // Columna izquierda: QR + clave
        var left = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false };
        left.Controls.Add(new Label { Text = "Escanea con la app KhonsuPad", AutoSize = true, ForeColor = Muted, Margin = new Padding(0, 0, 0, 6) });
        left.Controls.Add(_qr);
        left.Controls.Add(new Label { Text = "o escribe esta clave:", AutoSize = true, ForeColor = Muted, Margin = new Padding(0, 8, 0, 2) });
        left.Controls.Add(_key);

        // Columna derecha: estado y acciones
        var right = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true };
        right.Controls.Add(new Label { Text = "KhonsuPad", AutoSize = true, Font = new Font("Segoe UI Black", 22f), ForeColor = Accent });
        right.Controls.Add(_status);
        right.Controls.Add(_details);
        right.Controls.Add(_gamepad);
        right.Controls.Add(_ips);

        var buttons = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.LeftToRight, Margin = new Padding(0, 12, 0, 0), MaximumSize = new Size(470, 0) };
        buttons.Controls.Add(MakeButton("Desconectar", (_, _) => _host.Session.Disconnect()));
        buttons.Controls.Add(MakeButton("Conectar USB (ADB)", async (_, _) => await RunAdb(manual: true)));
        buttons.Controls.Add(MakeButton("Permitir en el firewall", (_, _) =>
            AddLog(Firewall.AllowThisApp() ? "Regla de firewall creada." : "No se creó la regla de firewall.")));
        buttons.Controls.Add(MakeButton("Nueva clave", (_, _) => RegenerateKey()));
        buttons.Controls.Add(MakeButton("Copiar clave", (_, _) => Clipboard.SetText(Base32.Grouped(_config.PairingKey))));
        if (!_sink.GamepadAvailable)
            buttons.Controls.Add(MakeButton("Descargar ViGEmBus", (_, _) => Firewall.OpenUrl("https://github.com/nefarius/ViGEmBus/releases")));
        right.Controls.Add(buttons);

        var options = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 8, 0, 0) };
        options.Controls.Add(_autoAdb);
        options.Controls.Add(_startMin);
        right.Controls.Add(options);

        root.Controls.Add(left, 0, 0);
        root.Controls.Add(right, 1, 0);
        var logPanel = new Panel { Dock = DockStyle.Fill, Padding = new Padding(8), BackColor = Panel };
        logPanel.Controls.Add(_log);
        root.Controls.Add(logPanel, 0, 1);
        root.SetColumnSpan(logPanel, 2);
        Controls.Add(root);
    }

    private static Button MakeButton(string text, EventHandler onClick)
    {
        var b = new Button
        {
            Text = text,
            AutoSize = true,
            FlatStyle = FlatStyle.Flat,
            BackColor = Panel,
            ForeColor = Color.White,
            Padding = new Padding(8, 4, 8, 4),
            Margin = new Padding(0, 0, 8, 8),
            Cursor = Cursors.Hand,
        };
        b.FlatAppearance.BorderColor = Accent;
        b.Click += onClick;
        return b;
    }

    private void BuildTray()
    {
        _tray.Icon = SystemIcons.Application;
        _tray.Text = "KhonsuPad";
        _tray.Visible = true;
        var menu = new ContextMenuStrip();
        menu.Items.Add("Abrir KhonsuPad", null, (_, _) => ShowFromTray());
        menu.Items.Add("Desconectar móvil", null, (_, _) => _host.Session.Disconnect());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Salir", null, (_, _) => { _exiting = true; Close(); });
        _tray.ContextMenuStrip = menu;
        _tray.DoubleClick += (_, _) => ShowFromTray();
    }

    private void ShowFromTray()
    {
        Show();
        ShowInTaskbar = true;
        WindowState = FormWindowState.Normal;
        Activate();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (WindowState == FormWindowState.Minimized)
        {
            Hide();
            _tray.ShowBalloonTip(1500, "KhonsuPad", "Sigue funcionando aquí.", ToolTipIcon.Info);
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_exiting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            WindowState = FormWindowState.Minimized;
            return;
        }
        _uiTimer.Stop(); _fgTimer.Stop(); _adbTimer.Stop();
        _host.Dispose();
        _sink.Dispose();
        _tray.Visible = false;
        _tray.Dispose();
        base.OnFormClosing(e);
    }

    private void RefreshPairing()
    {
        _key.Text = Base32.Grouped(_config.PairingKey);
        var ips = ReceiverConfig.LocalIPv4Addresses();
        _lastIps = string.Join(",", ips);
        _ips.Text = ips.Count == 0 ? "Sin red: conecta WiFi o activa el anclaje USB en el móvil." : "IP de este PC: " + string.Join("  ·  ", ips);
        using var gen = new QRCodeGenerator();
        using var data = gen.CreateQrCode(_config.PairingUri(), QRCodeGenerator.ECCLevel.M);
        var png = new PngByteQRCode(data).GetGraphic(10);
        using var ms = new MemoryStream(png);
        using var img = Image.FromStream(ms);
        var old = _qr.Image;
        _qr.Image = new Bitmap(img);
        old?.Dispose();
    }

    private void RegenerateKey()
    {
        if (MessageBox.Show("Los móviles emparejados tendrán que volver a escanear el QR. ¿Continuar?", "Nueva clave",
                MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        _config.RegenerateKey();
        _config.Save(_configPath);
        _host.Session.SetPairingKey(_config.KeyBytes());
        RefreshPairing();
        AddLog("Nueva clave generada.");
    }

    private int _ipRefreshCounter;
    private string _lastIps = "";

    private void RefreshStatus()
    {
        var s = _host.Session.Snapshot();
        if (s.Connected)
        {
            bool stale = s.MsSinceLastPacket > 500;
            _status.Text = stale ? $"⏸ {s.DeviceName}: sin señal" : $"● Conectado: {s.DeviceName}";
            _status.ForeColor = stale ? Warn : Good;
            _details.Text = $"{s.Channel}   ·   latencia {s.RttMs} ms   ·   {s.PacketsPerSecond:0} paquetes/s\n" +
                            $"Mando virtual: {(s.GamepadConnected ? "conectado" : "no usado")}   ·   Juego: {(string.IsNullOrEmpty(s.Foreground) ? "—" : s.Foreground)}";
        }
        else
        {
            _status.Text = "Esperando al móvil…";
            _status.ForeColor = Muted;
            _details.Text = "Abre KhonsuPad en el móvil y elige este PC, o escanea el QR.";
        }
        if (s.Connected != _wasConnected)
        {
            _wasConnected = s.Connected;
            _tray.Text = s.Connected ? $"KhonsuPad: {s.DeviceName}" : "KhonsuPad: esperando";
        }
        // Las IP cambian al activar el anclaje USB o cambiar de WiFi: refrescar el QR cada ~5 s si no hay sesión.
        if (!s.Connected && ++_ipRefreshCounter >= 20)
        {
            _ipRefreshCounter = 0;
            var current = string.Join(",", ReceiverConfig.LocalIPv4Addresses());
            if (current != _lastIps) RefreshPairing();
        }
    }

    private async Task AutoAdbTick()
    {
        if (!_config.AutoAdb || _adbBusy || _host.Session.Snapshot().Connected) return;
        if (AdbBridge.FindAdb() is null) return;
        await RunAdb(manual: false);
    }

    private bool _lastAdbOk;

    private async Task RunAdb(bool manual)
    {
        if (_adbBusy) return;
        _adbBusy = true;
        try
        {
            var (ok, output) = await AdbBridge.ReverseAsync(_config.TcpPort);
            if (manual) AddLog(ok ? "USB (ADB) listo: en el móvil elige «USB con depuración»." : $"ADB: {output}");
            else if (ok && !_lastAdbOk) AddLog("Móvil detectado por ADB: modo USB con depuración listo.");
            _lastAdbOk = ok;
        }
        finally { _adbBusy = false; }
    }

    private void AddLog(string message)
    {
        if (InvokeRequired) { BeginInvoke(() => AddLog(message)); return; }
        _log.Items.Insert(0, $"{DateTime.Now:HH:mm:ss}  {message}");
        while (_log.Items.Count > 200) _log.Items.RemoveAt(_log.Items.Count - 1);
    }
}
