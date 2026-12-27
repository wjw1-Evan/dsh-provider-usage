param([Parameter(Mandatory=$true)][string]$NodePath, [switch]$SmokeTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Path (Join-Path $PSScriptRoot 'CredentialStore.cs')
[Windows.Forms.Application]::EnableVisualStyles()

$zh = [Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'zh'
function Localize([string]$Chinese, [string]$English) {
    if ($zh) { return $Chinese }
    return $English
}
$refs = @('DEEPSEEK_API_KEY','OPENCODE_GO_API_KEY','COMMANDCODE_API_KEY','ZAI_API_KEY','KIMI_API_KEY','MINIMAX_API_KEY')
$names = @('DeepSeek','OpenCode GO','Command Code','GLM (Z.AI)','Kimi Code','MiniMax')

$form = New-Object Windows.Forms.Form
$form.Text = Localize 'DSH 额度' 'DSH Quota'
$form.ClientSize = New-Object Drawing.Size(380, 495)
$form.MinimumSize = New-Object Drawing.Size(365, 260)
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.BackColor = [Drawing.ColorTranslator]::FromHtml('#10243a')
$form.ForeColor = [Drawing.Color]::White
$form.Font = New-Object Drawing.Font('Segoe UI', 11)
$toolbar = New-Object Windows.Forms.FlowLayoutPanel
$toolbar.Dock = 'Top'
$toolbar.Height = 48
$header = New-Object Windows.Forms.CheckBox
$header.Text = Localize '始终置顶' 'Always on top'
$header.Size = New-Object Drawing.Size(135, 32)
$header.Checked = $true
$header.Add_CheckedChanged({ $form.TopMost = $header.Checked })
function New-PanelButton([string]$Label) {
    $b = New-Object Windows.Forms.Button
    $b.Text = $Label
    $b.Size = New-Object Drawing.Size(84, 32)
    $b.ForeColor = [Drawing.Color]::Black
    $b.BackColor = [Drawing.Color]::WhiteSmoke
    return $b
}
$refresh = New-PanelButton (Localize '刷新' 'Refresh')
$manage = New-PanelButton (Localize '密钥' 'Keys')
$toolbar.Controls.AddRange(@($header, $refresh, $manage))
$body = New-Object Windows.Forms.TextBox
$body.Multiline = $true
$body.ReadOnly = $true
$body.Dock = 'Fill'
$body.ScrollBars = 'Vertical'
$body.ForeColor = $form.ForeColor
$body.BackColor = $form.BackColor
$body.BorderStyle = 'None'
$body.Text = Localize '正在加载…' 'Loading...'
$status = New-Object Windows.Forms.Label
$status.ForeColor = [Drawing.Color]::Aquamarine
$status.Dock = 'Bottom'
$status.Height = 32
$form.Padding = New-Object Windows.Forms.Padding(14)
$form.Controls.AddRange(@($body, $toolbar, $status))

$timer = New-Object Windows.Forms.Timer
$timer.Interval = 500
$script:worker = $null
$script:nextRead = [DateTime]::MinValue
function Stop-Worker {
    if ($null -ne $script:worker) {
        try {
            if (!$script:worker.HasExited) { $script:worker.Kill() }
        } finally {
            $script:worker.Dispose()
            $script:worker = $null
        }
    }
}
function Start-Reading {
    $saved = @{}
    if (!$SmokeTest) {
        foreach ($ref in $refs) {
            $value = [DshCredentialStore]::Read($ref)
            if ($value) { $saved[$ref] = $value }
        }
    }
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $NodePath
    $info.Arguments = '"' + (Join-Path $PSScriptRoot 'snapshot.mjs') + '" --pipe'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardInput = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $script:worker = [Diagnostics.Process]::Start($info)
    $script:reading = $script:worker.StandardOutput.ReadToEndAsync()
    $payload = ConvertTo-Json -Compress -InputObject @{saved=$saved; zh=$zh; smoke=[bool]$SmokeTest}
    $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
    try {
        $script:worker.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $script:worker.StandardInput.Close()
    }
    $refresh.Enabled = $false
    $status.Text = Localize '正在刷新…' 'Refreshing...'
}
function Update-Panel {
    try {
        if ($null -eq $script:worker) {
            if ([DateTime]::UtcNow -ge $script:nextRead) { Start-Reading }
            return
        }
        if (!$script:worker.HasExited) { return }
        if ($script:worker.ExitCode -ne 0) { throw 'Snapshot failed' }
        $body.Text = $script:reading.Result.Replace("`n", "`r`n")
        $status.Text = (Localize '已更新  ' 'Updated  ') + (Get-Date -Format 'HH:mm:ss')
    } catch {
        if ($SmokeTest) { throw 'Panel read failed' }
        $status.Text = Localize '刷新失败，60 秒后重试' 'Refresh failed. Retrying in 60s.'
    }
    Stop-Worker
    $refresh.Enabled = $true
    $script:nextRead = [DateTime]::UtcNow.AddSeconds(60)
}
function Refresh-Now {
    Stop-Worker
    $script:nextRead = [DateTime]::MinValue
    Update-Panel
}
function Edit-Keys {
    $dialog = New-Object Windows.Forms.Form
    $dialog.Text = Localize 'Windows 凭据管理器' 'Windows Credential Manager'
    $dialog.ClientSize = New-Object Drawing.Size(390, 240)
    $dialog.StartPosition = 'CenterParent'
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.Font = $form.Font
    $note = New-Object Windows.Forms.Label
    $note.Location = New-Object Drawing.Point(16, 12)
    $note.Size = New-Object Drawing.Size(358, 60)
    $note.Text = Localize '保存或替换本机当前用户的密钥。删除已保存的密钥后，将回退到环境变量。' 'Save or replace a key for this Windows user. Deleting a saved key restores the environment fallback.'
    $list = New-Object Windows.Forms.ComboBox
    $list.DropDownStyle = 'DropDownList'
    $list.Location = New-Object Drawing.Point(16, 78)
    $list.Width = 358
    $list.Items.AddRange($names)
    $secret = New-Object Windows.Forms.TextBox
    $secret.Location = New-Object Drawing.Point(16, 119)
    $secret.Width = 358
    $secret.UseSystemPasswordChar = $true
    $secret.AccessibleName = 'API Key'
    $save = New-PanelButton (Localize '保存' 'Save')
    $delete = New-PanelButton (Localize '删除' 'Delete')
    $save.Location = New-Object Drawing.Point(290, 175)
    $delete.Location = New-Object Drawing.Point(16, 175)
    $save.Enabled = $false
    $secret.Add_TextChanged({ $save.Enabled = $secret.Text.Trim().Length -gt 0 })
    $list.Add_SelectedIndexChanged({
        $secret.Clear()
        try { $delete.Enabled = [bool][DshCredentialStore]::Read($refs[$list.SelectedIndex]) }
        catch { $delete.Enabled = $false }
    })
    $list.SelectedIndex = 0
    $save.Add_Click({ $dialog.DialogResult = 'OK' })
    $delete.Add_Click({
        $question = Localize '确定删除已保存的密钥？' 'Delete the saved key?'
        if ([Windows.Forms.MessageBox]::Show($dialog, $question, $list.Text, 'YesNo') -eq 'Yes') {
            $dialog.DialogResult = 'No'
        }
    })
    $dialog.Controls.AddRange(@($note, $list, $secret, $save, $delete))
    try {
        $result = $dialog.ShowDialog($form)
        $ref = $refs[$list.SelectedIndex]
        if ($result -eq 'OK') {
            [DshCredentialStore]::Save($ref, $secret.Text.Trim())
        } elseif ($result -eq 'No') {
            [DshCredentialStore]::Delete($ref)
        } else { return }
        $body.Clear()
        Refresh-Now
    } catch {
        [void][Windows.Forms.MessageBox]::Show($form, (Localize '无法更新凭据。请检查凭据管理器。' 'Could not update key. Check Credential Manager.'))
    } finally {
        $secret.Clear()
        $dialog.Dispose()
    }
}
$refresh.Add_Click({ Refresh-Now })
$manage.Add_Click({ Edit-Keys })
try {
    if ($SmokeTest) {
        $id = 'Test-' + [guid]::NewGuid().ToString()
        try {
            foreach ($value in @('dummy-one', 'dummy-two-测试')) {
                [DshCredentialStore]::Save($id, $value)
                if ([DshCredentialStore]::Read($id) -cne $value) { throw 'Credential roundtrip failed' }
            }
        } finally { [DshCredentialStore]::Delete($id) }
        if ([DshCredentialStore]::Read($id)) { throw 'Credential cleanup failed' }
        Refresh-Now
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
    Stop-Worker
    $form.Dispose()
}
