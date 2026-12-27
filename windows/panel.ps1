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

$vendorNames = @('DeepSeek','OpenRouter','Vercel AI Gateway','Command Code','OpenCode GO','GLM CN','GLM Intl','Kimi CN','Kimi Intl','MiniMax CN','MiniMax Intl')

$form = New-Object Windows.Forms.Form
$form.Text = Localize 'DSH 额度' 'DSH Quota'
$form.ClientSize = New-Object Drawing.Size(465, 515)
$form.MinimumSize = New-Object Drawing.Size(480, 260)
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
$manage = New-PanelButton (Localize '设置' 'Settings')
$manage.Width = 110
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
function Read-ExtraSettings([DshAccountSettings]$Settings) {
    $rows = @()
    $credentials = @{}
    for ($i = 0; $i -lt $Settings.Accounts.Length; $i++) {
        $account = $Settings.Accounts[$i]
        if (!$account.Enabled) { continue }
        $rows += @{ vendor=$account.Vendor; alias=$account.Alias; ref=$account.Reference; enabled=$true }
        $credentials[$account.Reference] = $Settings.ReadKey($i)
    }
    return @{ accounts=$rows; credentials=$credentials; codex=$Settings.Codex; claude=$Settings.Claude }
}
function Start-Reading {
    $saved = @{}
    $extra = @{}
    if (!$SmokeTest) {
        $extra = Read-ExtraSettings ([DshAccountSettings]::new(''))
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
    $payload = ConvertTo-Json -Compress -Depth 6 -InputObject @{extra=$extra; saved=$saved; zh=$zh; smoke=[bool]$SmokeTest}
    $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
    try {
        $script:worker.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $script:worker.StandardInput.BaseStream.Close()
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
        if ($SmokeTest) { throw }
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
function Edit-Keys([int]$Index) {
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
    $list.Items.AddRange(@($names[$Index]))
    $list.Enabled = $false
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
        try { $delete.Enabled = [bool][DshCredentialStore]::Read($refs[$Index]) }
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
        $ref = $refs[$Index]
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
function Edit-Accounts([string]$Scope = '', [int]$Existing = -1, [int]$Vendor = 1, [int]$Snapshot = -1) {
    $dialog = New-Object Windows.Forms.Form
    $dialog.Text = Localize '其他账号与本地用量' 'Additional accounts and local usage'
    $dialog.ClientSize = New-Object Drawing.Size(442, 438)
    $dialog.StartPosition = 'CenterParent'
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.Font = $form.Font
    $settings = [DshAccountSettings]::new($Scope)
    $codex = New-Object Windows.Forms.CheckBox
    $codex.Location = New-Object Drawing.Point(16, 12)
    $codex.Size = New-Object Drawing.Size(195, 32)
    $codex.Text = Localize 'Codex 本地快照' 'Codex local snapshot'
    $codex.Checked = $settings.Codex
    $claude = New-Object Windows.Forms.CheckBox
    $claude.Location = New-Object Drawing.Point(214, 12)
    $claude.Size = New-Object Drawing.Size(215, 32)
    $claude.Text = Localize 'Claude Code 本地快照' 'Claude Code snapshot'
    $claude.Checked = $settings.Claude
    $hint = New-Object Windows.Forms.Label
    $hint.Location = New-Object Drawing.Point(16, 48)
    $hint.Size = New-Object Drawing.Size(410, 46)
    $hint.Text = Localize 'Codex 读取本地会话。Claude Code 需先配置 dsh-quota-claude 状态行。' 'Codex reads local sessions. Claude Code requires dsh-quota-claude in statusLine.'
    $apply = New-PanelButton (Localize '保存快照设置' 'Save snapshot settings')
    $apply.Location = New-Object Drawing.Point(16, 94)
    $apply.Width = 410
    $apply.Add_Click({ $dialog.DialogResult = 'Yes' })
    $selector = New-Object Windows.Forms.ComboBox
    $selector.DropDownStyle = 'DropDownList'
    $selector.Location = New-Object Drawing.Point(16, 151)
    $selector.Width = 410
    [void]$selector.Items.Add((Localize '＋ 添加账号' '+ Add account'))
    foreach ($row in $settings.Accounts) {
        $label = $vendorNames[[Array]::IndexOf([DshNamedAccount]::Vendors, $row.Vendor)]
        if ($row.Alias) { $label += ' / ' + $row.Alias }
        if (!$row.Enabled) { $label += Localize ' (停用)' ' (off)' }
        [void]$selector.Items.Add($label)
    }
    $vendorList = New-Object Windows.Forms.ComboBox
    $vendorList.DropDownStyle = 'DropDownList'
    $vendorList.Location = New-Object Drawing.Point(16, 195)
    $vendorList.Width = 248
    $vendorList.Items.AddRange($vendorNames)
    $active = New-Object Windows.Forms.CheckBox
    $active.Text = Localize '启用' 'Enabled'
    $active.Location = New-Object Drawing.Point(282, 195)
    $active.Size = New-Object Drawing.Size(144, 30)
    $aliasLabel = New-Object Windows.Forms.Label
    $aliasLabel.Location = New-Object Drawing.Point(16, 237)
    $aliasLabel.Size = New-Object Drawing.Size(410, 26)
    $aliasLabel.Text = Localize '别名（可留空，最多 32 位，A-Z、0-9、_）' 'Alias (optional, max 32, A-Z, 0-9, _)'
    $aliasBox = New-Object Windows.Forms.TextBox
    $aliasBox.CharacterCasing = 'Upper'
    $aliasBox.MaxLength = 32
    $aliasBox.Location = New-Object Drawing.Point(16, 265)
    $aliasBox.Width = 410
    $secretLabel = New-Object Windows.Forms.Label
    $secretLabel.Location = New-Object Drawing.Point(16, 306)
    $secretLabel.Size = New-Object Drawing.Size(410, 26)
    $secretLabel.Text = Localize 'API 密钥（已有账号留空则保留）' 'API key (leave blank to keep an existing key)'
    $secret = New-Object Windows.Forms.TextBox
    $secret.Location = New-Object Drawing.Point(16, 334)
    $secret.UseSystemPasswordChar = $true
    $secret.Width = 410
    $save = New-PanelButton (Localize '保存账号' 'Save account')
    $save.Location = New-Object Drawing.Point(276, 387)
    $save.Width = 150
    $remove = New-PanelButton (Localize '删除' 'Delete')
    $remove.Location = New-Object Drawing.Point(16, 387)
    $vendorList.Add_SelectedIndexChanged({ $secret.Clear() })
    $selector.Add_SelectedIndexChanged({
        $secret.Clear()
        $creating = $selector.SelectedIndex -eq 0
        $vendorList.Enabled = $creating
        $aliasBox.Enabled = $creating
        $remove.Enabled = !$creating
        if ($creating) {
            $vendorList.SelectedIndex = $Vendor
            $aliasBox.Clear()
            $active.Checked = $true
        } else {
            $item = $settings.Accounts[$selector.SelectedIndex - 1]
            $vendorList.SelectedIndex = [Array]::IndexOf([DshNamedAccount]::Vendors, $item.Vendor)
            $aliasBox.Text = $item.Alias
            $active.Checked = $item.Enabled
        }
    })
    $selector.SelectedIndex = $Existing + 1
    $selector.Enabled = $false
    if ($Snapshot -ge 0) {
        $dialog.Text = Localize '本地快照' 'Local snapshot'
        $dialog.ClientSize = New-Object Drawing.Size(442, 142)
        $claude.Visible = $Snapshot -eq 1
        $codex.Visible = $Snapshot -eq 0
        $claude.Location = $codex.Location
        if ($Snapshot -eq 0) {
            $hint.Text = Localize '开启后读取近期本机 Codex 会话的额度快照。' 'Enable to read quota snapshots from recent local Codex sessions.'
        } else {
            $hint.Text = Localize '需先在 Claude Code 状态栏配置 dsh-quota-claude。' 'Configure dsh-quota-claude in the Claude Code status line first.'
        }
    } else {
        $dialog.ClientSize = New-Object Drawing.Size(442, 308)
        foreach ($control in @($selector, $vendorList, $active, $aliasLabel, $aliasBox, $secretLabel, $secret, $save, $remove)) {
            $control.Top -= 132
        }
    }
    $save.Add_Click({ $dialog.DialogResult = 'OK' })
    $remove.Add_Click({
        $question = Localize '删除账号及其密钥？' 'Delete account and saved key?'
        if ([Windows.Forms.MessageBox]::Show($dialog, $question, $selector.Text, 'YesNo') -eq 'Yes') {
            $dialog.DialogResult = 'No'
        }
    })
    $dialog.Controls.AddRange(@($codex, $claude, $hint, $apply, $selector, $vendorList, $active, $aliasLabel, $aliasBox, $secretLabel, $secret, $save, $remove))
    foreach ($control in @($codex, $claude, $hint, $apply)) {
        if ($Snapshot -lt 0) { $control.Visible = $false }
    }
    if ($Snapshot -ge 0) {
        foreach ($control in @($selector, $vendorList, $active, $aliasLabel, $aliasBox, $secretLabel, $secret, $save, $remove)) {
            $control.Visible = $false
        }
    }
    try {
        if ($SmokeTest) {
            $selector.SelectedIndex = 1
            if ($vendorList.Enabled -or $aliasBox.Enabled -or $active.Checked -or $aliasBox.Text -ne 'WORK') {
                throw 'Saved account editor mismatch'
            }
            $selector.SelectedIndex = 0
            $secret.Text = 'synthetic'
            $vendorList.SelectedIndex = 0
            if ($secret.Text) { throw 'Changing providers retained the draft key' }
            return
        }
        $result = $dialog.ShowDialog($form)
        $index = $selector.SelectedIndex - 1
        if ($result -eq 'Yes') {
            $settings.Codex = $codex.Checked
            $settings.Claude = $claude.Checked
            $settings.SaveSnapshots()
        } elseif ($result -eq 'OK') {
            $settings.SaveAccount($index, [DshNamedAccount]::Vendors[$vendorList.SelectedIndex], $aliasBox.Text.Trim(), $active.Checked, $secret.Text.Trim())
        } elseif ($result -eq 'No') {
            $settings.DeleteAccount($index)
        } else { return }
        $body.Clear()
        Refresh-Now
    } finally {
        $secret.Clear()
        $dialog.Dispose()
    }
}
function Get-ProviderGroups([DshAccountSettings]$Settings) {
    # Only presence flags, vendor codes and enabled states cross this pipe.
    # Discovery never receives a credential, a saved alias, or session data.
    $saved = @()
    foreach ($ref in $refs) {
        $saved += (!$SmokeTest -and [bool][DshCredentialStore]::Read($ref))
    }
    $accounts = @()
    foreach ($row in $Settings.Accounts) {
        $accounts += @{ vendor=$row.Vendor; enabled=$row.Enabled }
    }
    $payload = ConvertTo-Json -Compress -Depth 4 -InputObject @{
        smoke=[bool]$SmokeTest; saved=$saved; accounts=$accounts
        codex=$Settings.Codex; claude=$Settings.Claude
    }
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $NodePath
    $info.Arguments = '"' + (Join-Path $PSScriptRoot 'providers.mjs') + '"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardInput = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $process = [Diagnostics.Process]::Start($info)
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $process.StandardInput.WriteLine($payload)
        $process.StandardInput.Close()
        if (!$process.WaitForExit(10000)) { $process.Kill(); throw 'Local discovery timeout' }
        if ($process.ExitCode -ne 0) { throw 'Local discovery failed' }
        return (ConvertFrom-Json -InputObject $output.Result)
    } finally { $process.Dispose() }
}

function Add-ProviderLinks($Container, $Rows, $Settings) {
    foreach ($entry in $Rows) {
        $index = [int]$entry.index
        switch ($entry.kind) {
            'key' { $label = $names[$index] }
            'account' {
                $account = $Settings.Accounts[$index]
                $label = $vendorNames[[Array]::IndexOf([DshNamedAccount]::Vendors, $account.Vendor)]
                if ($account.Alias) { $label += ' / ' + $account.Alias }
            }
            'new' {
                $index = [Array]::IndexOf([DshNamedAccount]::Vendors, [string]$entry.vendor)
                if ($index -lt 0) { throw 'Unknown provider' }
                $entry.index = $index
                $label = $vendorNames[$index]
            }
            'snapshot' { $label = @('Codex','Claude Code')[$index] }
            'add' { $label = Localize '＋ 添加其他账号' '+ Add another account' }
            default { throw 'Unknown provider action' }
        }
        $state = switch ($entry.state) {
            'saved' { Localize '已保存' 'Saved' }
            'env' { Localize '环境变量' 'Environment' }
            'off' { Localize '已停用' 'Disabled' }
            'enabled' { Localize '已开启' 'Enabled' }
            'detected' { Localize '本机检测到 · 未开启' 'Detected locally · Off' }
            default { '' }
        }
        if ($state) { $label += '   ·   ' + $state }
        $button = New-PanelButton $label
        $button.TextAlign = 'MiddleLeft'
        $button.Size = New-Object Drawing.Size(414, 37)
        $button.AutoEllipsis = $true
        $button.Tag = $entry
        $button.Add_Click({
            $ownerForm = $this.FindForm()
            $ownerForm.Tag = $this.Tag
            $ownerForm.DialogResult = 'OK'
        })
        $Container.Controls.Add($button)
    }
}
function Select-Provider([DshAccountSettings]$Settings) {
    $groups = Get-ProviderGroups $Settings
    $picker = New-Object Windows.Forms.Form
    $picker.Text = Localize '设置 · 服务商列表' 'Settings · Providers'
    $picker.ClientSize = New-Object Drawing.Size(478, 520)
    $picker.StartPosition = 'CenterParent'
    $picker.FormBorderStyle = 'FixedDialog'
    $picker.MaximizeBox = $false
    $picker.MinimizeBox = $false
    $picker.Font = $form.Font
    $picker.Padding = New-Object Windows.Forms.Padding(14)
    $hint = New-Object Windows.Forms.Label
    $hint.Dock = 'Top'
    $hint.Height = 70
    $hint.Text = Localize '服务商列表 · 选择服务商即可设置。本机检测仅检查登录文件或密钥是否存在，不会自动启用账号或快照。' 'Providers · Select a provider to configure it. Local detection does not enable accounts or snapshots.'
    $links = New-Object Windows.Forms.FlowLayoutPanel
    $links.Dock = 'Fill'
    $links.FlowDirection = 'TopDown'
    $links.WrapContents = $false
    $links.AutoScroll = $true
    Add-ProviderLinks $links $groups.providers $Settings
    $more = New-PanelButton (Localize '▶  更多服务商和账号' '▶  More providers and accounts')
    $more.Size = New-Object Drawing.Size(414, 38)
    $more.TextAlign = 'MiddleLeft'
    $links.Controls.Add($more)
    $moreStart = $links.Controls.Count
    Add-ProviderLinks $links $groups.more $Settings
    $expand = $groups.providers.Count -eq 0
    $more.Tag = $expand
    if ($expand) { $more.Text = $more.Text.Replace('▶','▼') }
    for ($i = $moreStart; $i -lt $links.Controls.Count; $i++) { $links.Controls[$i].Visible = $expand }
    $more.Add_Click({
        $more.Tag = !$more.Tag
        $more.Text = if ($more.Tag) { $more.Text.Replace('▶','▼') } else { $more.Text.Replace('▼','▶') }
        for ($i = $moreStart; $i -lt $links.Controls.Count; $i++) { $links.Controls[$i].Visible = $more.Tag }
        $links.ScrollControlIntoView($more)
    })
    $picker.Controls.AddRange(@($links, $hint))
    try {
        if ($SmokeTest) {
            if ($groups.providers.Count -ne ($Settings.Accounts.Length + 2)) { throw 'Provider grouping failed' }
            if ($groups.providers[0].state -ne 'off') { throw 'Disabled account was lost' }
            return
        }
        if ($picker.ShowDialog($form) -eq 'OK') { return $picker.Tag }
    } finally { $picker.Dispose() }
}
function Edit-Providers {
    while ($true) {
        $choice = Select-Provider ([DshAccountSettings]::new(''))
        if ($null -eq $choice) { return }
        switch ($choice.kind) {
            'key' { Edit-Keys $choice.index }
            'account' { Edit-Accounts -Existing $choice.index }
            'new' { Edit-Accounts -Vendor $choice.index }
            'snapshot' { Edit-Accounts -Snapshot $choice.index }
            'add' { Edit-Accounts }
        }
        # Reload after edits, including deletions and environment fallbacks.
    }
}
$manage.Add_Click({
    try { Edit-Providers }
    catch {
        [void][Windows.Forms.MessageBox]::Show($form, (Localize '请检查凭据管理器、密钥和别名。最多 16 个账号，同一区域的别名不能重复。' 'Check Credential Manager, API key and alias. Up to 16 accounts. Use a unique alias per provider and region.'))
    }
})
$refresh.Add_Click({ Refresh-Now })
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
        $scope = $id + '/'
        $vendors = [DshNamedAccount]::Vendors
        try {
            $testSettings = [DshAccountSettings]::new($scope)
            foreach ($vendor in $vendors) {
                $testSettings.SaveAccount(-1, $vendor, 'WORK', $true, 'synthetic-value')
            }
            $testSettings.Codex = $true
            $testSettings.Claude = $true
            $testSettings.SaveSnapshots()
            $testSettings = [DshAccountSettings]::new($scope)
            $testSettings.SaveAccount(0, $vendors[0], 'WORK', $false, '')
            $testSettings.SaveAccount(1, $vendors[1], 'WORK', $true, 'replacement')
            $sample = Read-ExtraSettings $testSettings
            if (!$sample.codex -or !$sample.claude -or $sample.accounts.Count -ne ($vendors.Count - 1)) { throw 'Saved accounts mismatch' }
            if ($sample.credentials.ContainsKey($testSettings.Accounts[0].Reference)) { throw 'Disabled key included' }
            if ($testSettings.ReadKey(1) -cne 'replacement') { throw 'Account key update failed' }
            $rejected = $false
            try { $testSettings.SaveAccount(0, $vendors[1], 'WORK', $true, '') } catch { $rejected = $true }
            if (!$rejected) { throw 'Cross-provider key reuse allowed' }
            Select-Provider $testSettings
            Edit-Accounts $scope
            $testSettings.DeleteAccount(0)
            if (([DshAccountSettings]::new($scope)).Accounts.Length -ne ($vendors.Count - 1)) { throw 'Account deletion failed' }
        } finally {
            foreach ($vendor in $vendors) { [DshCredentialStore]::Delete($scope + 'DSH_QUOTA_' + $vendor + '_KEY_WORK') }
            [DshCredentialStore]::Delete($scope + 'AccountsV1')
        }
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
