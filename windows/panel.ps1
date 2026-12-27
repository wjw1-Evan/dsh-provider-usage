param([Parameter(Mandatory=$true)][string]$NodePath, [switch]$SmokeTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object Windows.Forms.Form
$form.Text = 'DSH Quota'
$form.ClientSize = New-Object Drawing.Size(340, 465)
$form.MinimumSize = New-Object Drawing.Size(290, 240)
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.BackColor = [Drawing.ColorTranslator]::FromHtml('#10243a')
$form.ForeColor = [Drawing.Color]::White
$form.Font = New-Object Drawing.Font('Segoe UI', 11)
$header = New-Object Windows.Forms.CheckBox
$header.Text = 'Always on top'
$header.Dock = 'Top'
$header.Height = 36
$header.Checked = $true
$header.Add_CheckedChanged({ $form.TopMost = $header.Checked })
$body = New-Object Windows.Forms.TextBox
$body.Multiline = $true
$body.ReadOnly = $true
$body.Dock = 'Fill'
$body.ScrollBars = 'Vertical'
$body.ForeColor = $form.ForeColor
$body.BackColor = $form.BackColor
$body.BorderStyle = 'None'
$body.Text = 'Loading...'
$status = New-Object Windows.Forms.Label
$status.ForeColor = [Drawing.Color]::Aquamarine
$status.Dock = 'Bottom'
$status.Height = 32
$form.Padding = New-Object Windows.Forms.Padding(14)
$form.Controls.AddRange(@($body, $header, $status))

$timer = New-Object Windows.Forms.Timer
$timer.Interval = 500
$script:worker = $null
$script:nextRead = [DateTime]::MinValue
function Update-Panel {
    if ($null -eq $script:worker) {
        if ([DateTime]::UtcNow -lt $script:nextRead) { return }
        $info = New-Object Diagnostics.ProcessStartInfo
        $info.FileName = $NodePath
        $info.Arguments = '"' + (Join-Path $PSScriptRoot 'snapshot.mjs') + '"'
        $info.UseShellExecute = $false
        $info.CreateNoWindow = $true
        $info.RedirectStandardOutput = $true
        $info.StandardOutputEncoding = [Text.Encoding]::UTF8
        $script:worker = [Diagnostics.Process]::Start($info)
        $script:reading = $script:worker.StandardOutput.ReadToEndAsync()
        $status.Text = 'Refreshing...'
    } elseif ($script:worker.HasExited) {
        if ($script:worker.ExitCode -eq 0) {
            $body.Text = $script:reading.Result.Replace("`n", "`r`n")
            $status.Text = 'Updated  ' + (Get-Date -Format 'HH:mm:ss')
        } else {
            $status.Text = 'Refresh failed. Retrying in 60s.'
        }
        $script:worker.Dispose()
        $script:worker = $null
        $script:nextRead = [DateTime]::UtcNow.AddSeconds(60)
    }
}
try {
    if ($SmokeTest) {
        Update-Panel
        if (!$script:worker.WaitForExit(30000)) { throw 'Snapshot timeout' }
        Update-Panel
        if (!$body.Text.Contains('DEEPSEEK_API_KEY')) { throw 'Unexpected first run screen' }
    } else {
        $timer.Add_Tick({ Update-Panel })
        $timer.Start()
        [Windows.Forms.Application]::Run($form)
    }
} finally {
    $timer.Dispose()
    if ($script:worker -and !$script:worker.HasExited) { $script:worker.Kill() }
    $form.Dispose()
}
