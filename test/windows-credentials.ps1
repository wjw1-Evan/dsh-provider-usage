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
