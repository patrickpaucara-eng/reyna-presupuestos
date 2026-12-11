using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

internal static class Launcher
{
    private const string ResourceName = "REYNA.Presupuestos.html";

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBox(IntPtr handle, string text, string caption, uint type);

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length > 0)
        {
            if (args.Length != 3 || args[0] != "--self-test" ||
                !Regex.IsMatch(args[1], @"\A[0-9a-fA-F]{64}\z"))
                return 2;
            return SelfTest(args[1], args[2]);
        }

        try
        {
            byte[] html = ReadHtml();
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (String.IsNullOrEmpty(appData)) throw new IOException("No se pudo localizar LocalAppData.");
            string directory = Path.Combine(appData, "REYNA.Presupuestos.Piloto");
            Directory.CreateDirectory(directory);
            string entry = Path.Combine(directory, "Presupuestos.html");
            string hash = Hash(html);

            // Stable path across runs and updates. Do not remove while the browser may
            // still use it. Replace atomically; only our own staging file is deleted.
            try
            {
                if (!File.Exists(entry) || !EqualHash(HashFile(entry), hash))
                    InstallHtml(entry, html);
            }
            catch (IOException)
            {
                // A simultaneous startup of the same version may have completed first.
                if (!File.Exists(entry) || !EqualHash(HashFile(entry), hash)) throw;
            }
            using (Process.Start(new ProcessStartInfo { FileName = entry, UseShellExecute = true })) { }
            return 0;
        }
        catch (Exception)
        {
            MessageBox(IntPtr.Zero,
                "No se pudo abrir el navegador asociado a archivos HTML. Abra Presupuestos.html directamente o revise la asociación de archivos .html de Windows.",
                "REYNA Presupuestos", 0x10);
            return 1;
        }
    }

    private static int SelfTest(string expectedHash, string report)
    {
        string directory = Path.Combine(Path.GetTempPath(), "reyna-smoke-" + Guid.NewGuid().ToString("N"));
        bool created = false;
        string entry = Path.Combine(directory, "Presupuestos.html");
        string log;
        int result;

        try
        {
            Directory.CreateDirectory(directory);
            created = true;
            byte[] html = ReadHtml();
            string value = new UTF8Encoding(false, true).GetString(html);
            if (!Regex.IsMatch(value, @"<!doctype\s+html[\s>]", RegexOptions.IgnoreCase) ||
                !Regex.IsMatch(value, @"<html[\s>]", RegexOptions.IgnoreCase) ||
                !Regex.IsMatch(value, @"<body[\s>]", RegexOptions.IgnoreCase) ||
                !Regex.IsMatch(value, @"</html\s*>\s*\z", RegexOptions.IgnoreCase))
                throw new InvalidDataException("Invalid standalone HTML document.");
            if (!EqualHash(Hash(html), expectedHash))
                throw new InvalidDataException("Embedded HTML SHA-256 differs from the packaged HTML.");

            InstallHtml(entry, html);
            if (!EqualHash(HashFile(entry), expectedHash))
                throw new InvalidDataException("Extracted HTML SHA-256 differs from the packaged HTML.");

            // Also exercise the exact update path on an existing file.
            File.WriteAllText(entry, "old");
            InstallHtml(entry, html);
            if (!EqualHash(HashFile(entry), expectedHash))
                throw new InvalidDataException("HTML replacement did not preserve the embedded bytes.");

            log = "PASS: exact Windows EXE started; embedded HTML decoded as UTF-8; " +
                  "source, extracted, and replacement SHA-256 matched.\r\n" +
                  "html.sha256=" + expectedHash.ToLowerInvariant() + "\r\n" +
                  "html.bytes=" + html.Length + "\r\n" +
                  "No browser rendering, budgeting calculations, or save/reopen was tested here.\r\n";
            result = 0;
        }
        catch (Exception e)
        {
            log = "FAIL: " + e.GetType().Name + ": " + e.Message + "\r\n";
            result = 1;
        }
        finally
        {
            if (created)
            {
                try { File.Delete(entry); Directory.Delete(directory, false); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        try { File.WriteAllText(report, log, new UTF8Encoding(false)); }
        catch (Exception) { return 1; }
        return result;
    }

    private static byte[] ReadHtml()
    {
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName))
        {
            if (stream == null || stream.Length == 0)
                throw new InvalidDataException("Embedded HTML resource is missing.");
            using (MemoryStream memory = new MemoryStream())
            {
                stream.CopyTo(memory);
                return memory.ToArray();
            }
        }
    }

    private static void InstallHtml(string path, byte[] html)
    {
        string stage = path + "." + Guid.NewGuid().ToString("N") + ".staging";
        try
        {
            using (FileStream f = new FileStream(stage, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                f.Write(html, 0, html.Length);
            if (File.Exists(path)) File.Replace(stage, path, null);
            else File.Move(stage, path);
        }
        finally
        {
            if (File.Exists(stage))
            {
                try { File.Delete(stage); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }

    private static string Hash(byte[] bytes)
    {
        using (SHA256 sha = SHA256.Create()) return Hex(sha.ComputeHash(bytes));
    }

    private static string HashFile(string path)
    {
        using (SHA256 sha = SHA256.Create())
        using (FileStream file = File.OpenRead(path))
            return Hex(sha.ComputeHash(file));
    }

    private static string Hex(byte[] value)
    {
        return BitConverter.ToString(value).Replace("-", "").ToLowerInvariant();
    }

    private static bool EqualHash(string a, string b)
    {
        return String.Equals(a, b, StringComparison.OrdinalIgnoreCase);
    }
}
