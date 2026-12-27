# Exercise failure paths without writing to the user's real credential vault.
$ErrorActionPreference = 'Stop'
$source = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot '../windows/CredentialStore.cs')
$fake = @'
using System;
public static class DshCredentialStore {
    private static System.Collections.Generic.Dictionary<string,string> slots = new System.Collections.Generic.Dictionary<string,string>();
    public static string FailOn;
    public static string Read(string name) { return slots.ContainsKey(name) ? slots[name] : null; }
    private static void Check(string name) {
        if (name == FailOn) { FailOn = null; throw new InvalidOperationException("Synthetic failure"); }
    }
    public static void Save(string name,string value) { Check(name); slots[name] = value; }
    public static void Delete(string name) { Check(name); slots.Remove(name); }
}
'@
Add-Type -TypeDefinition ($fake + $source.Substring($source.IndexOf('public sealed class DshNamedAccount')))
$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
$settings = [DshAccountSettings]::new($scope)
$settings.SaveAccount(-1, 'GLM_CN', 'OLD', $true, 'original')
$sourceKey = $scope + 'DSH_QUOTA_GLM_CN_KEY_OLD'
$destination = $scope + 'DSH_QUOTA_GLM_INTL_KEY_NEW'
foreach ($failure in @($destination, ($scope + 'AccountsV1'), $sourceKey)) {
    [DshCredentialStore]::FailOn = $failure
    $failed = $false
    try { $settings.SaveAccount(0, 'GLM_INTL', 'NEW', $false, 'replacement') } catch { $failed = $true }
    if (!$failed -or [DshCredentialStore]::FailOn -or [DshCredentialStore]::Read($destination)) { throw 'Failed edit left a new credential' }
    foreach ($view in @($settings, [DshAccountSettings]::new($scope))) {
        if ($view.Accounts[0].Alias -ne 'OLD' -or $view.ReadKey(0) -cne 'original') { throw 'Failed edit changed existing account' }
    }
}
[DshCredentialStore]::Save($destination, 'unlisted')
$failed = $false
try { $settings.SaveAccount(0, 'GLM_INTL', 'NEW', $true, '') } catch { $failed = $true }
if (!$failed -or [DshCredentialStore]::Read($destination) -cne 'unlisted') { throw 'Unlisted target overwritten' }
[DshCredentialStore]::Delete($destination)
$settings.SaveAccount(0, 'GLM_INTL', 'NEW', $true, '')
if ([DshCredentialStore]::Read($sourceKey) -or ([DshAccountSettings]::new($scope)).ReadKey(0) -cne 'original') { throw 'Key migration failed' }

$legacy = $scope + 'KIMI_API_KEY'
[DshCredentialStore]::Save($legacy, 'legacy')
$settings = [DshAccountSettings]::new($scope)
[DshCredentialStore]::FailOn = $legacy + '/Disabled'
$failed = $false
try { $settings.SaveAccount(1, 'KIMI_CN', 'HOME', $false, 'replacement') } catch { $failed = $true }
$reloaded = [DshAccountSettings]::new($scope)
if (!$failed -or !$reloaded.Accounts[1].AutomaticRegion -or $reloaded.ReadKey(1) -cne 'legacy') { throw 'Legacy rollback failed' }

# Startup enrolls only absent provider families. Settings reloads never import.
$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
$variables = @{
    DEEPSEEK_API_KEY='env-deep'; KIMI_API_KEY='ignore'; DSH_QUOTA_KIMI_CN_KEY_X='ignore'
    ZAI_CODING_CN_API_KEY='env-glm'; DSH_QUOTA_GLM_INTL_KEY_WORK='lower-priority'
    MINIMAX_CN_API_KEY='env-mm'; OPENCODE_API_KEY='env-go'; COMMANDCODE_API_KEY='env-cc'
    DSH_QUOTA_OPENROUTER_KEY_WORK_KEY='env-or'; VERCEL_AI_GATEWAY_API_KEY='env-vc'
    OPENCODE_CONSOLE_TOKEN='ignore'; DSH_QUOTA_CLAUDE_LOCAL='1'; DSH_QUOTA_CODEX_LOCAL='1'
}
foreach ($name in $variables.Keys) { [Environment]::SetEnvironmentVariable($scope + $name, $variables[$name]) }
$settings = [DshAccountSettings]::new($scope)
if ($settings.Accounts.Length) { throw 'Settings reload enrolled new keys' }
$settings.SaveAccount(-1, 'KIMI_CN', 'OLD', $false, 'saved')
$saved = [DshCredentialStore]::Read($scope + 'AccountsV1')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -ne 8 -or $settings.Codex -or $settings.Claude) { throw 'Unexpected startup accounts' }
if ($settings.Accounts[0].Enabled -or $settings.Accounts[0].Alias -ne 'OLD' -or [DshCredentialStore]::Read($scope + 'AccountsV1') -cne $saved) { throw 'Existing account changed' }
$expected = @('env-deep','env-go','env-cc','env-glm','env-mm','env-or','env-vc')
for ($i = 1; $i -lt 8; $i++) {
    $row = $settings.Accounts[$i]
    if (!$row.FromEnvironment -or !$row.Enabled -or $settings.ReadKey($i) -cne $expected[$i-1]) { throw 'Incorrect source' }
    if ([DshCredentialStore]::Read($scope + $row.Reference) -or [DshCredentialStore]::Read($scope + $row.Reference + '/Source') -cne $row.EnvironmentReference) { throw 'Expected a source name only' }
}
if ($settings.Accounts[4].Vendor -ne 'GLM_CN' -or $settings.Accounts[5].AutomaticRegion -or $settings.Accounts[6].Alias -ne 'WORK_KEY') { throw 'Region or alias lost' }
$settings.SaveAccount(4, 'GLM_INTL', 'EDITED', $false, '')
$settings.DeleteAccount(6)
$settings.DeleteAccount(0)
[Environment]::SetEnvironmentVariable($scope + 'AI_GATEWAY_API_KEY', 'later')
[Environment]::SetEnvironmentVariable($scope + 'VERCEL_AI_GATEWAY_API_KEY', 'rotated')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -ne 6 -or $settings.Removed -notcontains 'KIMI' -or $settings.Removed -notcontains 'OPENROUTER') { throw 'Removed account returned' }
if ($settings.Accounts[3].Enabled -or $settings.Accounts[3].Alias -ne 'EDITED' -or $settings.ReadKey(5) -cne 'rotated') { throw 'Startup changed saved settings or source' }
if ([Environment]::GetEnvironmentVariable($scope + 'DSH_QUOTA_OPENROUTER_KEY_WORK_KEY') -cne 'env-or') { throw 'Source variable was deleted' }
[DshCredentialStore]::Save($scope + 'AI_GATEWAY_API_KEY/Source', 'DEEPSEEK_API_KEY')
$rejected = $false
try { [void][DshAccountSettings]::new($scope, $true) } catch { $rejected = $true }
if (!$rejected) { throw 'Cross-provider environment mapping allowed' }

$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
foreach ($name in @('OPENCODE_CONSOLE_TOKEN','DSH_QUOTA_KIMI_CN_KEY__INVALID','DSH_QUOTA_UNKNOWN_KEY','UNRELATED_API_KEY','DSH_QUOTA_CODEX_LOCAL','DSH_QUOTA_CLAUDE_LOCAL')) {
    [Environment]::SetEnvironmentVariable($scope + $name, '1')
}
[Environment]::SetEnvironmentVariable($scope + 'DEEPSEEK_API_KEY', '  ')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -or $settings.Codex -or $settings.Claude) { throw 'Unsupported source enabled' }
