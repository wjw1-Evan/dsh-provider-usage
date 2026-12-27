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

# Import all regions of new products once, without crossing product boundaries.
$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
$variables = @{
    XIAOMI_API_KEY='sk-mimo'; XIAOMI_TOKEN_PLAN_CN_API_KEY='tp-cn'
    XIAOMI_TOKEN_PLAN_SGP_API_KEY='tp-sgp'; DSH_QUOTA_XIAOMI_TOKEN_PLAN_AMS_KEY_WORK='tp-ams'
    MOONSHOT_API_KEY='moon-cn'; MOONSHOT_INTL_API_KEY='moon-intl'; DSH_QUOTA_MOONSHOT_CN_KEY_TEAM='other'
}
foreach ($name in $variables.Keys) { [Environment]::SetEnvironmentVariable($scope + $name, $variables[$name]) }
[DshCredentialStore]::FailOn = $scope + 'XIAOMI_TOKEN_PLAN_SGP_API_KEY/Source'
$failed = $false
try { [void][DshAccountSettings]::new($scope, $true) } catch { $failed = $true }
if (!$failed -or ([DshAccountSettings]::new($scope)).Accounts.Length) { throw 'Partial region import left behind' }
$settings = [DshAccountSettings]::new($scope, $true)
$expected = @('sk-mimo','tp-cn','tp-sgp','tp-ams','moon-cn','moon-intl')
if ($settings.Accounts.Length -ne $expected.Count) { throw 'Unexpected region count' }
for ($i = 0; $i -lt $expected.Count; $i++) {
    if ($settings.ReadKey($i) -cne $expected[$i]) { throw 'Incorrect regional source' }
}
if ($settings.Accounts[3].Alias -ne 'WORK') { throw 'Imported plan alias missing' }
$rejected = $false
try { $settings.SaveAccount(0, 'XIAOMI_TOKEN_PLAN_CN', 'OTHER', $true, '') } catch { $rejected = $true }
if (!$rejected) { throw 'MiMo key transferred to Token Plan' }
$settings.SaveAccount(3, 'XIAOMI_TOKEN_PLAN_SGP', 'EU', $true, '')
$settings.DeleteAccount(2)
$settings.DeleteAccount(1)
$settings.SaveAccount(3, 'MOONSHOT_INTL', 'DISABLED', $false, '')
$settings.DeleteAccount(2)
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -ne 3 -or $settings.Accounts[1].Vendor -ne 'XIAOMI_TOKEN_PLAN_SGP' -or $settings.ReadKey(1) -cne 'tp-ams') { throw 'Edited plan changed on restart' }
if ($settings.Accounts[2].Enabled -or $settings.Accounts[2].Vendor -ne 'MOONSHOT_INTL') { throw 'Disabled region changed on restart' }

$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
[Environment]::SetEnvironmentVariable($scope + 'XIAOMI_TOKEN_PLAN_AMS_API_KEY', 'tp-ams')
[Environment]::SetEnvironmentVariable($scope + 'MOONSHOT_INTL_API_KEY', 'intl')
$settings = [DshAccountSettings]::new($scope, $true)
$settings.SaveAccount(0, 'XIAOMI_TOKEN_PLAN_AMS', '', $false, '')
$settings.DeleteAccount(1)
[Environment]::SetEnvironmentVariable($scope + 'XIAOMI_TOKEN_PLAN_CN_API_KEY', 'tp-cn')
[Environment]::SetEnvironmentVariable($scope + 'MOONSHOT_CN_API_KEY', 'cn')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -ne 1 -or $settings.Accounts[0].Enabled) { throw 'Later saved or removed region did not block import' }

$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
[Environment]::SetEnvironmentVariable($scope + 'XIAOMI_API_KEY', 'tp-wrong')
[Environment]::SetEnvironmentVariable($scope + 'XIAOMI_TOKEN_PLAN_CN_API_KEY', 'sk-wrong')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length) { throw 'MiMo and Token Plan keys must not be interchanged' }
$failed = $false
try { $settings.SaveAccount(-1, 'XIAOMI', 'OFFICE', $true, 'tp-wrong') } catch { $failed = $true }
if (!$failed) { throw 'Incorrect MiMo key type accepted' }

# Qwen plans are separate products. Only explicit billing credentials enroll Copilot.
$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
[Environment]::SetEnvironmentVariable($scope + 'GITHUB_TOKEN', 'unrelated')
[Environment]::SetEnvironmentVariable($scope + 'GH_TOKEN', 'unrelated')
[Environment]::SetEnvironmentVariable($scope + 'DASHSCOPE_API_KEY', 'unrelated')
if (([DshAccountSettings]::new($scope, $true)).Accounts.Length) { throw 'Unrelated login imported' }
$variables = @{
    QWEN_TOKEN_PLAN_TEAM_CN_BILLING='seat:seat-123:Demo:cn'; QWEN_TOKEN_PLAN_TEAM_INTL_BILLING='seat:seat-123:Demo:intl'
    QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING='console:cn'; QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING='console:intl'
    GITHUB_COPILOT_BILLING_TOKEN='github_pat_synthetic'
}
foreach ($name in $variables.Keys) { [Environment]::SetEnvironmentVariable($scope + $name, $variables[$name]) }
$settings = [DshAccountSettings]::new($scope, $true)
$expected = @('seat:seat-123:Demo:cn','seat:seat-123:Demo:intl','console:cn','console:intl','github_pat_synthetic')
if ($settings.Accounts.Length -ne $expected.Count) { throw 'Missing Qwen plan or Copilot' }
for ($i = 0; $i -lt $expected.Count; $i++) {
    if ($settings.ReadKey($i) -cne $expected[$i]) { throw 'Incorrect plan credential' }
}
$rejected = $false
try { $settings.SaveAccount(0, 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN', 'NEW', $true, '') } catch { $rejected = $true }
if (!$rejected) { throw 'Qwen team key transferred to individual plan' }
$settings.SaveAccount(0, 'QWEN_TOKEN_PLAN_TEAM_INTL', 'WORK', $true, '')
$settings.SaveAccount(2, 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN', 'HOME', $false, '')
$settings.DeleteAccount(4)
[Environment]::SetEnvironmentVariable($scope + 'QWEN_TOKEN_PLAN_TEAM_INTL_BILLING', 'seat:seat-123:Demo:replacement')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -ne 4 -or $settings.Accounts[0].Alias -ne 'WORK' -or $settings.Accounts[2].Enabled) { throw 'Startup ignored plan preferences' }
if ($settings.ReadKey(1) -cne 'seat:seat-123:Demo:replacement' -or $settings.ReadKey(0) -cne 'seat:seat-123:Demo:cn') { throw 'Edited plan source changed' }

$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
foreach ($name in @('QWEN_TOKEN_PLAN_TEAM_CN_API_KEY','QWEN_TOKEN_PLAN_API_KEY','QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY','QWEN_TOKEN_PLAN_TEAM_CN_BILLING','QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING','GITHUB_COPILOT_BILLING_TOKEN')) {
    [Environment]::SetEnvironmentVariable($scope + $name, 'sk-model')
}
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length) { throw 'Model credentials were used for billing' }
foreach ($vendor in @('QWEN_TOKEN_PLAN_TEAM_CN','QWEN_TOKEN_PLAN_INDIVIDUAL_INTL','GITHUB_COPILOT')) {
    $rejected = $false
    try { $settings.SaveAccount(-1, $vendor, 'NEW', $true, 'sk-model') } catch { $rejected = $true }
    if (!$rejected) { throw 'Model key accepted in billing settings' }
}
[Environment]::SetEnvironmentVariable($scope + 'DSH_QUOTA_QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_KEY_PERSONAL', 'console:test')
$settings = [DshAccountSettings]::new($scope, $true)
if ($settings.Accounts.Length -ne 1 -or $settings.Accounts[0].Alias -ne 'PERSONAL' -or $settings.ReadKey(0) -cne 'console:test') { throw 'Explicit billing alias ignored' }
[Environment]::SetEnvironmentVariable($scope + 'DSH_QUOTA_QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_KEY_PERSONAL', 'console:sk-model')
if ($settings.ReadKey(0)) { throw 'Invalid rotated console key sent to worker' }
$settings.SaveAccount(0, 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN', 'HOME', $true, 'bl:work')
if (([DshAccountSettings]::new($scope)).ReadKey(0) -cne 'bl:work') { throw 'CLI profile edit failed' }
foreach ($bad in @('bl:','bl:../work','bl:-profile','bl:work other','console:sk-test')) {
    $rejected = $false
    try { $settings.SaveAccount(0, 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN', 'HOME', $true, $bad) } catch { $rejected = $true }
    if (!$rejected -or $settings.ReadKey(0) -cne 'bl:work') { throw 'Invalid profile changed a saved account' }
}

# CLI selectors are exact opt-ins and budgets are positive JS-safe integers.
$scope = 'Test-' + [guid]::NewGuid().ToString() + '/'
$settings = [DshAccountSettings]::new($scope)
$profiles = @{
    GITHUB_COPILOT=@('copilot-cli','github_pat_dev-1|credits=1000','github_pat_demo|requests=9007199254740991')
    QWEN_TOKEN_PLAN_TEAM_INTL=@('bl::seat-123','bl:work:seat-123')
    QWEN_TOKEN_PLAN_INDIVIDUAL_CN=@('bl','bl:work')
}
$badProfiles = @{
    GITHUB_COPILOT=@('copilot-cli|credits=1','github_pat_bad|credits=0','github_pat_bad|requests=9007199254740992','github_pat_bad|credits=01','github_pat_bad|credits=1.5','github_pat_bad|tokens=42')
    QWEN_TOKEN_PLAN_TEAM_INTL=@('bl','bl::','bl:../profile:seat-123','bl:work:seat 123')
    QWEN_TOKEN_PLAN_INDIVIDUAL_CN=@('bl:','bl:work:seat-123','bl --help')
}
foreach ($vendor in $profiles.Keys) {
    $index = $settings.Accounts.Length
    foreach ($value in $profiles[$vendor]) {
        $edit = if ($settings.Accounts.Length -eq $index) { -1 } else { $index }
        $settings.SaveAccount($edit, $vendor, 'TEST', $true, $value)
        if (([DshAccountSettings]::new($scope)).ReadKey($index) -cne $value) { throw 'Profile option lost' }
    }
    foreach ($value in $badProfiles[$vendor]) {
        $failed = $false
        try { $settings.SaveAccount($index, $vendor, 'TEST', $true, $value) } catch { $failed = $true }
        if (!$failed) { throw 'Malformed credential or budget accepted' }
    }
}
