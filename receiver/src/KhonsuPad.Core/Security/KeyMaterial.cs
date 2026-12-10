using System.Security.Cryptography;
using System.Text;

namespace KhonsuPad.Core.Security;

public static class KeyMaterial
{
    public const int PairingKeySize = 16;

    public static byte[] NewPairingKey() => RandomNumberGenerator.GetBytes(PairingKeySize);

    public static byte[] NewNonce() => RandomNumberGenerator.GetBytes(8);

    /// <summary>Identificador público del PC: SHA256("KPID" ‖ K)[0..8].</summary>
    public static byte[] PcId(byte[] pairingKey)
    {
        var data = Encoding.ASCII.GetBytes("KPID").Concat(pairingKey).ToArray();
        return SHA256.HashData(data)[..8];
    }

    /// <summary>S = HMAC-SHA256(K, "KPSESSION" ‖ nonceCliente ‖ nonceServidor).</summary>
    public static byte[] SessionKey(byte[] pairingKey, byte[] clientNonce, byte[] serverNonce)
    {
        var data = Encoding.ASCII.GetBytes("KPSESSION").Concat(clientNonce).Concat(serverNonce).ToArray();
        return HMACSHA256.HashData(pairingKey, data);
    }
}

/// <summary>Base32 RFC 4648 sin relleno, tolerante a guiones, espacios y minúsculas.</summary>
public static class Base32
{
    private const string Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

    public static string Encode(ReadOnlySpan<byte> data)
    {
        var sb = new StringBuilder((data.Length * 8 + 4) / 5);
        int buffer = 0, bits = 0;
        foreach (var b in data)
        {
            buffer = (buffer << 8) | b;
            bits += 8;
            while (bits >= 5)
            {
                sb.Append(Alphabet[(buffer >> (bits - 5)) & 31]);
                bits -= 5;
            }
        }
        if (bits > 0) sb.Append(Alphabet[(buffer << (5 - bits)) & 31]);
        return sb.ToString();
    }

    public static byte[] Decode(string text)
    {
        var output = new List<byte>(text.Length * 5 / 8);
        int buffer = 0, bits = 0;
        foreach (var raw in text)
        {
            if (raw == '-' || raw == ' ' || raw == '=') continue;
            char c = char.ToUpperInvariant(raw);
            // Errores típicos al teclear a mano.
            c = c switch { '0' => 'O', '1' => 'I', '8' => 'B', _ => c };
            int v = Alphabet.IndexOf(c);
            if (v < 0) throw new FormatException($"Carácter no válido en la clave: '{raw}'");
            buffer = (buffer << 5) | v;
            bits += 5;
            if (bits >= 8)
            {
                output.Add((byte)((buffer >> (bits - 8)) & 0xFF));
                bits -= 8;
            }
        }
        return output.ToArray();
    }

    /// <summary>Formato para mostrar: grupos de 4 separados por guiones.</summary>
    public static string Grouped(string encoded) =>
        string.Join("-", Enumerable.Range(0, (encoded.Length + 3) / 4)
            .Select(i => encoded.Substring(i * 4, Math.Min(4, encoded.Length - i * 4))));
}
