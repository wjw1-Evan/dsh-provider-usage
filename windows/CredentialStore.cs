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
