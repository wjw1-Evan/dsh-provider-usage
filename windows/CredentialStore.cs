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
        "GLM_CN", "GLM_INTL", "KIMI_CN", "KIMI_INTL", "MINIMAX_CN", "MINIMAX_INTL",
        "XIAOMI", "XIAOMI_TOKEN_PLAN_CN", "XIAOMI_TOKEN_PLAN_SGP", "XIAOMI_TOKEN_PLAN_AMS",
        "MOONSHOT_CN", "MOONSHOT_INTL",
        "QWEN_TOKEN_PLAN_TEAM_CN", "QWEN_TOKEN_PLAN_TEAM_INTL",
        "QWEN_TOKEN_PLAN_INDIVIDUAL_CN", "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", "GITHUB_COPILOT"
    };
    public string Vendor { get; private set; }
    public string Alias { get; private set; }
    public bool Enabled { get; private set; }
    // Previous releases used a credential target per vendor. Represent only
    // targets that exist as normal rows. Their keys stay at the original
    // target so upgrades never move, overwrite or silently drop a credential.
    public string LegacyReference { get; private set; }
    public bool FromEnvironment { get; private set; }
    public string EnvironmentReference { get; private set; }
    public bool AutomaticRegion { get; private set; }
    public bool SupportsAutomaticRegion {
        get { return LegacyReference == "KIMI_API_KEY" || LegacyReference == "MINIMAX_API_KEY"; }
    }
    public static string FamilyOf(string vendor) {
        return System.Text.RegularExpressions.Regex.Replace(vendor, @"_(CN|INTL|SGP|AMS)$", "");
    }
    public string Family { get { return FamilyOf(Vendor); } }
    internal DshNamedAccount Bind(string reference, bool fromEnvironment, bool automatic, string source) {
        EnvironmentReference = source;
        LegacyReference = reference;
        FromEnvironment = fromEnvironment;
        if (automatic && (!SupportsAutomaticRegion || !Vendor.EndsWith("_INTL")))
            throw new ArgumentException("Invalid automatic region");
        AutomaticRegion = automatic;
        return this;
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
    private readonly System.Collections.Generic.List<string> removed = new System.Collections.Generic.List<string>();
    public string[] Removed { get { return removed.ToArray(); } }
    public DshNamedAccount[] Accounts { get { return rows.ToArray(); } }
    public bool CanAdd { get { return rows.FindAll(row => row.LegacyReference == null).Count < 16; } }
    private static readonly string[,] DefaultSlots = {
        { "DEEPSEEK", "DEEPSEEK_API_KEY" }, { "OPENCODE_GO", "OPENCODE_GO_API_KEY" },
        { "COMMAND_CODE", "COMMANDCODE_API_KEY" }, { "GLM_INTL", "ZAI_API_KEY" },
        { "KIMI_INTL", "KIMI_API_KEY" }, { "MINIMAX_INTL", "MINIMAX_API_KEY" },
        { "OPENROUTER", "OPENROUTER_API_KEY" }, { "VERCEL", "AI_GATEWAY_API_KEY" },
        { "XIAOMI", "XIAOMI_API_KEY" }, { "XIAOMI_TOKEN_PLAN_CN", "XIAOMI_TOKEN_PLAN_CN_API_KEY" },
        { "XIAOMI_TOKEN_PLAN_SGP", "XIAOMI_TOKEN_PLAN_SGP_API_KEY" },
        { "XIAOMI_TOKEN_PLAN_AMS", "XIAOMI_TOKEN_PLAN_AMS_API_KEY" },
        { "MOONSHOT_CN", "MOONSHOT_CN_API_KEY" }, { "MOONSHOT_INTL", "MOONSHOT_INTL_API_KEY" },
        { "QWEN_TOKEN_PLAN_TEAM_CN", "QWEN_TOKEN_PLAN_TEAM_CN_BILLING" },
        { "QWEN_TOKEN_PLAN_TEAM_INTL", "QWEN_TOKEN_PLAN_TEAM_INTL_BILLING" },
        { "QWEN_TOKEN_PLAN_INDIVIDUAL_CN", "QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING" },
        { "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING" },
        { "GITHUB_COPILOT", "GITHUB_COPILOT_BILLING_TOKEN" }
    };
    // These are quota API credentials only. Console tokens, login files and
    // snapshot switches do not grant permission to query an online provider.
    private static readonly string[,] AlternateKeys = {
        { "OPENCODE_GO", "OPENCODE_API_KEY" },
        { "GLM_CN", "ZAI_CODING_CN_API_KEY" }, { "GLM_CN", "ZHIPU_API_KEY" },
        { "GLM_CN", "BIGMODEL_API_KEY" }, { "GLM_CN", "GLM_API_KEY" },
        { "MINIMAX_CN", "MINIMAX_CN_API_KEY" }, { "MINIMAX_INTL", "MINIMAX_API_TOKEN" },
        { "VERCEL", "VERCEL_AI_GATEWAY_API_KEY" },
        { "MOONSHOT_CN", "MOONSHOT_API_KEY" }
    };

    // Validate saved references on every load. A corrupted mapping must
    // never redirect a key to another provider or read an unrelated variable.
    private static DshNamedAccount SourceAccount(string source, bool enabled) {
        foreach (string[,] table in new[] { DefaultSlots, AlternateKeys }) {
            for (int i = 0; i < table.GetLength(0); i++)
                if (table[i, 1] == source) return new DshNamedAccount(table[i, 0], "", enabled);
        }
        var match = System.Text.RegularExpressions.Regex.Match(source,
            @"\ADSH_QUOTA_([A-Z_]+?)_KEY(?:_([A-Z0-9][A-Z0-9_]{0,31}))?\z");
        if (!match.Success || Array.IndexOf(DshNamedAccount.Vendors, match.Groups[1].Value) < 0) return null;
        return new DshNamedAccount(match.Groups[1].Value, match.Groups[2].Value, enabled);
    }

    private bool MatchesSlot(string canonical, string key) {
        var slot = SourceAccount(canonical, true);
        var candidate = SourceAccount(key, true);
        if (candidate == null || candidate.Family != slot.Family) return false;
        // These products have a separate credential slot for each region.
        if (slot.Family == "XIAOMI_TOKEN_PLAN" || slot.Family == "MOONSHOT" ||
            slot.Family == "QWEN_TOKEN_PLAN_TEAM" || slot.Family == "QWEN_TOKEN_PLAN_INDIVIDUAL")
            return candidate.Vendor == slot.Vendor;
        return true;
    }

    private static bool Accepts(string family, string value) {
        if (String.IsNullOrWhiteSpace(value)) return false;
        if (family == "GITHUB_COPILOT") {
            if (value.Trim() == "copilot-cli") return true;
            var match = System.Text.RegularExpressions.Regex.Match(value.Trim(),
                @"\Agithub_pat_[A-Za-z0-9_-]+(?:\|(?:credits|requests)=([1-9][0-9]*))?\z");
            long budget;
            return match.Success && (!match.Groups[1].Success ||
                (Int64.TryParse(match.Groups[1].Value, out budget) && budget <= 9007199254740991L));
        }
        const string profile = @"[A-Za-z0-9][A-Za-z0-9_-]{0,63}";
        if (family == "QWEN_TOKEN_PLAN_TEAM") return System.Text.RegularExpressions.Regex.IsMatch(value.Trim(),
            @"\A(?:bl:(?:" + profile + @")?:[A-Za-z0-9_-]+|seat:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[^\s:]+)\z");
        if (family == "QWEN_TOKEN_PLAN_INDIVIDUAL") return System.Text.RegularExpressions.Regex.IsMatch(value.Trim(),
            @"\A(?:bl(?::" + profile + @")?|console:(?!sk-)\S+)\z");
        if (family == "XIAOMI") return System.Text.RegularExpressions.Regex.IsMatch(value.Trim(), @"\Ask-\S+\z");
        if (family == "XIAOMI_TOKEN_PLAN") return System.Text.RegularExpressions.Regex.IsMatch(value.Trim(), @"\Atp-\S+\z");
        return true;
    }

    private string Discover(string canonical, string[] variables) {
        string family = SourceAccount(canonical, true).Family;
        if (Accepts(family, Environment.GetEnvironmentVariable(prefix + canonical))) return canonical;
        for (int i = 0; i < AlternateKeys.GetLength(0); i++) {
            string key = AlternateKeys[i, 1];
            if (MatchesSlot(canonical, key) && Accepts(family, Environment.GetEnvironmentVariable(prefix + key))) return key;
        }
        foreach (string key in variables) {
            if (MatchesSlot(canonical, key) && Accepts(family, Environment.GetEnvironmentVariable(prefix + key))) return key;
        }
        return null;
    }

    private string[] QuotaVariables() {
        var names = new System.Collections.Generic.List<string>();
        foreach (string name in Environment.GetEnvironmentVariables().Keys) {
            if (name.StartsWith(prefix + "DSH_QUOTA_", StringComparison.Ordinal))
                names.Add(name.Substring(prefix.Length));
        }
        names.Sort(StringComparer.Ordinal);
        return names.ToArray();
    }

    private static string SlotFor(string family) {
        for (int i = 0; i < DefaultSlots.GetLength(0); i++) {
            if (SourceAccount(DefaultSlots[i, 1], true).Family == family) return DefaultSlots[i, 1];
        }
        throw new ArgumentException("Unknown provider");
    }
    public bool Codex { get; set; }
    public bool Claude { get; set; }

    public DshAccountSettings(string scope) : this(scope, false) {}

    public DshAccountSettings(string scope, bool startup) {
        // A random scope isolates smoke-test data from all real settings.
        if (scope != "" && !System.Text.RegularExpressions.Regex.IsMatch(scope, @"\ATest-[0-9a-f-]{36}/\z"))
            throw new ArgumentException("Invalid test scope");
        prefix = scope;
        string data = DshCredentialStore.Read(prefix + "AccountsV1");
        if (data != null) LoadAccounts(data);
        var vacant = new System.Collections.Generic.List<string>();
        for (int i = 0; i < DefaultSlots.GetLength(0); i++) {
            string reference = DefaultSlots[i, 1];
            string slot = prefix + reference;
            string family = SourceAccount(reference, true).Family;
            bool hasKey = !String.IsNullOrWhiteSpace(DshCredentialStore.Read(slot));
            bool enabled = DshCredentialStore.Read(slot + "/Disabled") == null;
            string profile = DshCredentialStore.Read(slot + "/Profile");
            string source = DshCredentialStore.Read(slot + "/Source");
            if (source == "-") { removed.Add(family); continue; }
            if (source == null && !hasKey && profile == null && enabled) {
                if (startup) vacant.Add(reference);
                continue;
            }
            // Versions before startup import used the canonical variable
            // directly. Keep saved overrides, profile edits and disable flags.
            source = source ?? reference;
            DshNamedAccount original = SourceAccount(source, enabled);
            if (!MatchesSlot(reference, source)) throw new FormatException("Invalid environment source");
            if (profile == null) {
                bool auto = source == "KIMI_API_KEY" || source == "MINIMAX_API_KEY";
                rows.Add(original.Bind(reference, !hasKey, auto, source));
                continue;
            }
            string[] parts = profile.Split(':');
            if (parts.Length != 3 || (parts[2] != "0" && parts[2] != "1")) throw new FormatException("Invalid profile");
            DshNamedAccount row = new DshNamedAccount(parts[0], parts[1], enabled);
            if (row.Family != family) throw new FormatException("Provider mismatch");
            rows.Add(row.Bind(reference, !hasKey, parts[2] == "1", source));
        }
        if (!startup) return;
        // Decide eligibility against the entire saved collection first, so
        // a later disabled or removed region blocks earlier vacant slots.
        var variables = QuotaVariables();
        var additions = new System.Collections.Generic.List<DshNamedAccount>();
        var changes = new Changes();
        try {
            foreach (string reference in vacant) {
                string family = SourceAccount(reference, true).Family;
                if (removed.Contains(family) || rows.Exists(row => row.Family == family)) continue;
                string source = Discover(reference, variables);
                if (source == null) continue;
                bool auto = source == "KIMI_API_KEY" || source == "MINIMAX_API_KEY";
                additions.Add(SourceAccount(source, true).Bind(reference, true, auto, source));
                changes.Set(prefix + reference + "/Source", source);
            }
        } catch { changes.Rollback(); throw; }
        rows.AddRange(additions);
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

    private string Serialize(System.Collections.Generic.List<DshNamedAccount> accounts) {
        string data = (Codex ? "1" : "0") + (Claude ? "1" : "0");
        foreach (DshNamedAccount a in accounts) if (a.LegacyReference == null) data += "|" + a.Vendor + ":" + a.Alias + ":" + (a.Enabled ? "1" : "0");
        return data;
    }

    public void SaveSnapshots() { DshCredentialStore.Save(prefix + "AccountsV1", Serialize(rows)); }

    // Only publish the new in-memory rows once all credential operations
    // succeed. Undo completed writes in reverse order on a later failure.
    private sealed class Changes {
        private readonly System.Collections.Generic.Stack<Action> undo = new System.Collections.Generic.Stack<Action>();
        private static void Put(string name, string value) {
            if (value == null) DshCredentialStore.Delete(name);
            else DshCredentialStore.Save(name, value);
        }
        public void Set(string name, string value) {
            string previous = DshCredentialStore.Read(name);
            if (previous == value) return;
            Put(name, value);
            undo.Push(delegate { Put(name, previous); });
        }
        public void Rollback() {
            bool failed = false;
            while (undo.Count > 0) {
                try { undo.Pop()(); } catch { failed = true; }
            }
            if (failed) throw new InvalidOperationException("Credential recovery failed");
        }
    }

    public void SaveAccount(int index, string vendor, string alias, bool enabled, string key) {
        SaveAccount(index, vendor, alias, enabled, key, index >= 0 && rows[index].AutomaticRegion && rows[index].Vendor == vendor);
    }

    public void SaveAccount(int index, string vendor, string alias, bool enabled, string key, bool automatic) {
        DshNamedAccount current = index == -1 ? null : rows[index];
        DshNamedAccount account = new DshNamedAccount(vendor, alias, enabled);
        if (current == null && !CanAdd) throw new ArgumentException("Account limit reached");
        if (current != null && current.Family != account.Family) throw new ArgumentException("Cannot transfer a credential");
        bool replace = !String.IsNullOrWhiteSpace(key);
        if (replace && !Accepts(account.Family, key)) throw new ArgumentException("Wrong API key type");
        if (current != null && current.LegacyReference != null)
            account.Bind(current.Reference, current.FromEnvironment && !replace, automatic, current.EnvironmentReference);
        else if (automatic) throw new ArgumentException("Invalid region");
        // Preserve pre-existing overlapping blank defaults on older installs.
        bool changed = current == null || current.Vendor != vendor || current.Alias != alias || current.AutomaticRegion != automatic;
        if (changed && rows.Exists(a => a != current && a.Vendor == vendor && a.Alias == alias && a.AutomaticRegion == automatic))
            throw new ArgumentException("Duplicate account");

        string target = prefix + account.Reference;
        bool moving = current != null && current.Reference != account.Reference;
        if ((current == null || moving) && DshCredentialStore.Read(target) != null)
            throw new ArgumentException("Credential target in use");
        var next = new System.Collections.Generic.List<DshNamedAccount>(rows);
        if (current == null) next.Add(account);
        else next[index] = account;
        Changes changes = new Changes();
        try {
            if (account.LegacyReference != null) {
                // Keep the original variable live. Never persist its value
                // unless a replacement was explicitly typed in the editor.
                if (replace) changes.Set(target, key.Trim());
                changes.Set(target + "/Profile", vendor + ":" + alias + ":" + (automatic ? "1" : "0"));
                changes.Set(target + "/Disabled", enabled ? null : "1");
            } else {
                string value = replace ? key.Trim() : current == null ? null : DshCredentialStore.Read(prefix + current.Reference);
                if (String.IsNullOrWhiteSpace(value)) throw new ArgumentException("Missing key");
                if (moving || replace) changes.Set(target, value);
                changes.Set(prefix + "AccountsV1", Serialize(next));
                if (moving) changes.Set(prefix + current.Reference, null);
            }
        } catch { changes.Rollback(); throw; }
        rows.Clear();
        rows.AddRange(next);
    }

    public string ReadKey(int index) {
        DshNamedAccount row = rows[index];
        if (!row.Enabled) return null;
        string value = row.FromEnvironment ? Environment.GetEnvironmentVariable(prefix + row.EnvironmentReference) : DshCredentialStore.Read(prefix + row.Reference);
        // Environment values can change after enrollment. Recheck the key
        // type before passing it to the worker, including after a rotation.
        return Accepts(row.Family, value) ? value : null;
    }

    public void DeleteAccount(int index) {
        DshNamedAccount row = rows[index];
        string target = prefix + row.Reference;
        var next = new System.Collections.Generic.List<DshNamedAccount>(rows);
        next.RemoveAt(index);
        Changes changes = new Changes();
        try {
            if (row.LegacyReference == null) changes.Set(prefix + "AccountsV1", Serialize(next));
            else if (!row.FromEnvironment && !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(prefix + row.EnvironmentReference))) {
                next.Insert(index, new DshNamedAccount(row.Vendor, row.Alias, row.Enabled).Bind(row.Reference, true, row.AutomaticRegion, row.EnvironmentReference));
            } else {
                changes.Set(target + "/Disabled", null);
                changes.Set(target + "/Profile", null);
            }
            bool suppress = row.LegacyReference == null
                ? !next.Exists(a => a.Family == row.Family && a.LegacyReference != null)
                : !next.Exists(a => a.Reference == row.Reference);
            if (suppress) changes.Set(prefix + (row.LegacyReference ?? SlotFor(row.Family)) + "/Source", "-");
            if (!row.FromEnvironment) changes.Set(target, null);
            if (suppress && !removed.Contains(row.Family)) removed.Add(row.Family);
        } catch { changes.Rollback(); throw; }
        rows.Clear();
        rows.AddRange(next);
    }
}
