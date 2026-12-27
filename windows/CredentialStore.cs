using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

// Generic credentials persist only for this Windows user on this machine.
public static class DshCredentialStore {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential {
        public uint Flags, Type;
        public string TargetName, Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist, AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias, UserName;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWrite(ref Credential credential, uint flags);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredRead(string target, uint type, uint flags, out IntPtr pointer);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredDelete(string target, uint type, uint flags);
    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr pointer);

    private const string Prefix = "DSH Quota/";
    private const uint Generic = 1, LocalMachine = 2;
    private const int NotFound = 1168;

    public static void Save(string name, string value) {
        byte[] bytes = Encoding.UTF8.GetBytes(value);
        try {
            if (bytes.Length == 0 || bytes.Length > 2560) throw new ArgumentException("Invalid credential length");
            GCHandle pin = GCHandle.Alloc(bytes, GCHandleType.Pinned);
            try {
                Credential item = new Credential {
                    Type = Generic, TargetName = Prefix + name, UserName = name,
                    CredentialBlobSize = (uint)bytes.Length, CredentialBlob = pin.AddrOfPinnedObject(),
                    Persist = LocalMachine
                };
                if (!CredWrite(ref item, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
            } finally { pin.Free(); }
        } finally { Array.Clear(bytes, 0, bytes.Length); }
    }

    public static string Read(string name) {
        IntPtr pointer;
        if (!CredRead(Prefix + name, Generic, 0, out pointer)) {
            int error = Marshal.GetLastWin32Error();
            if (error == NotFound) return null;
            throw new Win32Exception(error);
        }
        try {
            Credential item = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
            byte[] bytes = new byte[item.CredentialBlobSize];
            try {
                Marshal.Copy(item.CredentialBlob, bytes, 0, bytes.Length);
                return Encoding.UTF8.GetString(bytes);
            } finally { Array.Clear(bytes, 0, bytes.Length); }
        } finally { CredFree(pointer); }
    }

    public static void Delete(string name) {
        if (CredDelete(Prefix + name, Generic, 0)) return;
        int error = Marshal.GetLastWin32Error();
        if (error != NotFound) throw new Win32Exception(error);
    }
}

// A credential target is derived from the validated account identity. Never
// accept a caller-supplied reference, URL or variable name for a saved key.
public sealed class DshNamedAccount {
    public static readonly string[] Vendors = {
        "DEEPSEEK", "OPENROUTER", "VERCEL", "COMMAND_CODE", "OPENCODE_GO",
        "GLM_CN", "GLM_INTL", "KIMI_CN", "KIMI_INTL", "MINIMAX_CN", "MINIMAX_INTL"
    };
    public string Vendor { get; private set; }
    public string Alias { get; private set; }
    public bool Enabled { get; private set; }
    // Previous releases used a credential target per vendor. Represent only
    // targets that exist as normal rows. Their keys stay at the original
    // target so upgrades never move, overwrite or silently drop a credential.
    public string LegacyReference { get; private set; }
    public bool FromEnvironment { get; private set; }
    public bool AutomaticRegion {
        get { return LegacyReference == "KIMI_API_KEY" || LegacyReference == "MINIMAX_API_KEY"; }
    }
    internal static DshNamedAccount Legacy(string vendor, string reference, bool enabled, bool fromEnvironment) {
        DshNamedAccount account = new DshNamedAccount(vendor, "", enabled);
        account.LegacyReference = reference;
        account.FromEnvironment = fromEnvironment;
        return account;
    }
    public string Reference {
        get { return LegacyReference ?? "DSH_QUOTA_" + Vendor + "_KEY" + (Alias.Length == 0 ? "" : "_" + Alias); }
    }

    public DshNamedAccount(string vendor, string alias, bool enabled) {
        if (Array.IndexOf(Vendors, vendor) < 0 ||
            !System.Text.RegularExpressions.Regex.IsMatch(alias, @"\A(?:[A-Z0-9][A-Z0-9_]{0,31})?\z"))
            throw new ArgumentException("Invalid provider or alias");
        Vendor = vendor;
        Alias = alias;
        Enabled = enabled;
    }
}

public sealed class DshAccountSettings {
    private readonly string prefix;
    private readonly System.Collections.Generic.List<DshNamedAccount> rows =
        new System.Collections.Generic.List<DshNamedAccount>();
    public DshNamedAccount[] Accounts { get { return rows.ToArray(); } }
    public bool CanAdd { get { return rows.FindAll(row => row.LegacyReference == null).Count < 16; } }
    private static readonly string[,] PreviousSlots = {
        { "DEEPSEEK", "DEEPSEEK_API_KEY" }, { "OPENCODE_GO", "OPENCODE_GO_API_KEY" },
        { "COMMAND_CODE", "COMMANDCODE_API_KEY" }, { "GLM_INTL", "ZAI_API_KEY" },
        { "KIMI_INTL", "KIMI_API_KEY" }, { "MINIMAX_INTL", "MINIMAX_API_KEY" }
    };
    public bool Codex { get; set; }
    public bool Claude { get; set; }

    public DshAccountSettings(string scope) {
        // A random scope isolates smoke-test data from all real settings.
        if (scope != "" && !System.Text.RegularExpressions.Regex.IsMatch(scope, @"\ATest-[0-9a-f-]{36}/\z"))
            throw new ArgumentException("Invalid test scope");
        prefix = scope;
        string data = DshCredentialStore.Read(prefix + "AccountsV1");
        if (data != null) LoadAccounts(data);
        for (int i = 0; i < PreviousSlots.GetLength(0); i++) {
            string reference = PreviousSlots[i, 1];
            bool hasKey = !String.IsNullOrWhiteSpace(DshCredentialStore.Read(prefix + reference));
            bool hasEnv = prefix == "" && !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(reference));
            if (!hasKey && !hasEnv) continue;
            bool enabled = DshCredentialStore.Read(prefix + reference + "/Disabled") == null;
            rows.Add(DshNamedAccount.Legacy(PreviousSlots[i, 0], reference, enabled, !hasKey));
        }
    }

    private void LoadAccounts(string data) {
        string[] fields = data.Split('|');
        if (fields.Length > 17 || !System.Text.RegularExpressions.Regex.IsMatch(fields[0], @"\A[01]{2}\z"))
            throw new FormatException("Invalid settings");
        Codex = fields[0][0] == '1';
        Claude = fields[0][1] == '1';
        for (int i = 1; i < fields.Length; i++) {
            string[] parts = fields[i].Split(':');
            if (parts.Length != 3 || (parts[2] != "0" && parts[2] != "1")) throw new FormatException("Invalid account");
            DshNamedAccount account = new DshNamedAccount(parts[0], parts[1], parts[2] == "1");
            if (rows.Exists(x => x.Reference == account.Reference)) throw new FormatException("Duplicate account");
            rows.Add(account);
        }
    }

    private void SaveSettings() {
        string data = (Codex ? "1" : "0") + (Claude ? "1" : "0");
        foreach (DshNamedAccount a in rows) if (a.LegacyReference == null) data += "|" + a.Vendor + ":" + a.Alias + ":" + (a.Enabled ? "1" : "0");
        DshCredentialStore.Save(prefix + "AccountsV1", data);
    }

    public void SaveSnapshots() { SaveSettings(); }

    public void SaveAccount(int index, string vendor, string alias, bool enabled, string key) {
        DshNamedAccount account = new DshNamedAccount(vendor, alias, enabled);
        if (index == -1) {
            if (!CanAdd || rows.Exists(a => a.Reference == account.Reference))
                throw new ArgumentException("Duplicate account or limit reached");
        } else if (rows[index].LegacyReference != null) {
            DshNamedAccount current = rows[index];
            if (vendor != current.Vendor || alias != current.Alias) throw new ArgumentException("Cannot transfer a credential");
            string slot = prefix + current.Reference;
            string previous = DshCredentialStore.Read(slot);
            bool replace = !String.IsNullOrWhiteSpace(key);
            if (replace) DshCredentialStore.Save(slot, key.Trim());
            try {
                if (enabled) DshCredentialStore.Delete(slot + "/Disabled");
                else DshCredentialStore.Save(slot + "/Disabled", "1");
            } catch {
                if (replace && previous == null) DshCredentialStore.Delete(slot);
                else if (replace) DshCredentialStore.Save(slot, previous);
                throw;
            }
            rows[index] = DshNamedAccount.Legacy(vendor, current.Reference, enabled, current.FromEnvironment && !replace);
            return;
        } else if (rows[index].Reference != account.Reference) {
            throw new ArgumentException("Provider and alias cannot change");
        }
        string target = prefix + account.Reference;
        string old = DshCredentialStore.Read(target);
        if (String.IsNullOrWhiteSpace(key) && (index == -1 || String.IsNullOrEmpty(old)))
            throw new ArgumentException("Missing key");
        if (!String.IsNullOrWhiteSpace(key)) DshCredentialStore.Save(target, key.Trim());
        if (index == -1) rows.Add(account);
        else rows[index] = account;
        try { SaveSettings(); }
        catch {
            if (old == null) DshCredentialStore.Delete(target);
            else DshCredentialStore.Save(target, old);
            throw;
        }
    }

    public string ReadKey(int index) {
        DshNamedAccount row = rows[index];
        if (!row.Enabled) return null;
        return row.FromEnvironment ? Environment.GetEnvironmentVariable(row.Reference) : DshCredentialStore.Read(prefix + row.Reference);
    }

    public void DeleteAccount(int index) {
        string target = prefix + rows[index].Reference;
        if (rows[index].LegacyReference != null) {
            // Deleting an override restores its original environment fallback.
            // An environment variable itself belongs to the launching process.
            if (rows[index].FromEnvironment) throw new ArgumentException("Environment account is read-only");
            DshCredentialStore.Delete(target);
            if (prefix == "" && !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(rows[index].Reference))) {
                rows[index] = DshNamedAccount.Legacy(rows[index].Vendor, rows[index].Reference, rows[index].Enabled, true);
            } else {
                DshCredentialStore.Delete(target + "/Disabled");
                rows.RemoveAt(index);
            }
            return;
        }
        string old = DshCredentialStore.Read(target);
        DshCredentialStore.Delete(target);
        rows.RemoveAt(index);
        try { SaveSettings(); }
        catch {
            if (old != null) DshCredentialStore.Save(target, old);
            throw;
        }
    }
}
