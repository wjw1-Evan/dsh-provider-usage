// Private stdio protocol for the companion's local server. No secret appears
// in process arguments, environment variables, diagnostics or log files.
import Foundation
import Security

struct Request: Decodable {
    let account: UUID
    let operation: String
    let credentials: [String: String]?
}

let input = FileHandle.standardInput.readDataToEndOfFile()
guard let request = try? JSONDecoder().decode(Request.self, from: input) else { exit(2) }

var query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.dsh.provider-usage.desktop.credentials",
    kSecAttrAccount as String: request.account.uuidString.lowercased()
]
switch request.operation {
case "read":
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
          let data = item as? Data else { exit(1) }
    FileHandle.standardOutput.write(data)
case "create", "update":
    guard let credentials = request.credentials,
          let data = try? JSONEncoder().encode(credentials) else { exit(2) }
    if request.operation == "create" {
        query[kSecValueData as String] = data
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else { exit(1) }
    } else {
        let changes = [kSecValueData as String: data]
        guard SecItemUpdate(query as CFDictionary, changes as CFDictionary) == errSecSuccess else { exit(1) }
    }
case "remove":
    let status = SecItemDelete(query as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { exit(1) }
default:
    exit(2)
}
