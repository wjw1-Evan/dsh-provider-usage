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
$vendorNames = @('DeepSeek','OpenRouter','Vercel AI Gateway','Command Code','OpenCode GO','GLM CN','GLM Intl','Kimi CN','Kimi Intl','MiniMax CN','MiniMax Intl',
    'Xiaomi MiMo','MiMo Token Plan CN','MiMo Token Plan SGP','MiMo Token Plan AMS','Moonshot CN','Moonshot Intl',
    (Localize '千问 Token Plan 团队版 CN' 'Qwen Token Plan Team CN'),
    (Localize '千问 Token Plan 团队版 Intl' 'Qwen Token Plan Team Intl'),
    (Localize '千问 Token Plan 个人版 CN' 'Qwen Token Plan Individual CN'),
    (Localize '千问 Token Plan 个人版 Intl' 'Qwen Token Plan Individual Intl'),
    'GitHub Copilot')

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
function Read-AccountSettings([DshAccountSettings]$Settings) {
    $compatibility = @{}
    $profiles = @{}
    $rows = @()
    $credentials = @{}
    for ($i = 0; $i -lt $Settings.Accounts.Length; $i++) {
        $account = $Settings.Accounts[$i]
        if (!$account.Enabled) { continue }
        if ($account.LegacyReference) {
            $compatibility[$account.Reference] = $Settings.ReadKey($i)
            $profiles[$account.Reference] = @{ vendor=$account.Vendor; alias=$account.Alias; automatic=$account.AutomaticRegion }
            continue
        }
        $rows += @{ vendor=$account.Vendor; alias=$account.Alias; ref=$account.Reference; enabled=$true }
        $credentials[$account.Reference] = $Settings.ReadKey($i)
    }
    return @{ legacy=$compatibility; profiles=$profiles; accounts=$rows; credentials=$credentials; codex=$Settings.Codex; claude=$Settings.Claude }
}
function Start-Reading {
    $extra = @{}
    if (!$SmokeTest) {
        $extra = Read-AccountSettings ([DshAccountSettings]::new(''))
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
    $payload = ConvertTo-Json -Compress -Depth 6 -InputObject @{extra=$extra; zh=$zh; smoke=[bool]$SmokeTest}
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
function Get-Family([string]$Vendor) {
    return [DshNamedAccount]::FamilyOf($Vendor)
}
function Get-VendorName([string]$Vendor) {
    $pos = [Array]::IndexOf([DshNamedAccount]::Vendors, $Vendor)
    if ($pos -lt 0) { throw 'Unknown vendor' }
    return $vendorNames[$pos]
}
function Edit-Snapshot([int]$Snapshot) {
    $settings = [DshAccountSettings]::new('')
    $dialog = New-Object Windows.Forms.Form
    $dialog.Text = Localize '本地快照' 'Local snapshot'
    $dialog.ClientSize = New-Object Drawing.Size(442, 160)
    $dialog.StartPosition = 'CenterParent'
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.Font = $form.Font
    $toggle = New-Object Windows.Forms.CheckBox
    $toggle.Location = New-Object Drawing.Point(16, 12)
    $toggle.Size = New-Object Drawing.Size(410, 32)
    $hint = New-Object Windows.Forms.Label
    $hint.Location = New-Object Drawing.Point(16, 48)
    $hint.Size = New-Object Drawing.Size(410, 58)
    if ($Snapshot -eq 0) {
        $toggle.Text = 'Codex'
        $toggle.Checked = $settings.Codex
        $hint.Text = Localize '开启后读取近期本机 Codex 会话的额度快照。' 'Enable to read quota snapshots from recent local Codex sessions.'
    } else {
        $toggle.Text = 'Claude Code'
        $toggle.Checked = $settings.Claude
        $hint.Text = Localize '需先在 Claude Code 状态栏配置 dsh-quota-claude。' 'Configure dsh-quota-claude in the Claude Code status line first.'
    }
    $apply = New-PanelButton (Localize '保存快照设置' 'Save snapshot settings')
    $apply.Location = New-Object Drawing.Point(16, 110)
    $apply.Width = 410
    $apply.Add_Click({ $dialog.DialogResult = 'OK' })
    $dialog.Controls.AddRange(@($toggle, $hint, $apply))
    try {
        if ($dialog.ShowDialog($form) -ne 'OK') { return }
        if ($Snapshot -eq 0) { $settings.Codex = $toggle.Checked } else { $settings.Claude = $toggle.Checked }
        $settings.SaveSnapshots()
        $body.Clear()
        Refresh-Now
    } finally { $dialog.Dispose() }
}

# One account editor for every online vendor. Existing credentials stay bound
# to the same provider when the region or alias changes.
function Edit-Accounts([string]$Vendor, [DshAccountSettings]$Settings) {
    $family = Get-Family $Vendor
    $regions = @([DshNamedAccount]::Vendors | Where-Object { (Get-Family $_) -eq $family })
    if ($regions -notcontains $Vendor) { throw 'Unknown provider' }
    $indices = @()
    $rows = $Settings.Accounts
    for ($i = 0; $i -lt $rows.Length; $i++) {
        if ($regions -contains $rows[$i].Vendor) { $indices += $i }
    }
    if ($indices.Count -eq 0 -and !$Settings.CanAdd) { throw 'Account limit reached' }
    $dialog = New-Object Windows.Forms.Form
    $dialog.Text = ((Get-VendorName $Vendor) -replace ' (CN|Intl|SGP|AMS)$', '') + (Localize ' · 账号管理' ' · Accounts')
    $dialog.ClientSize = New-Object Drawing.Size(448, 365)
    $dialog.StartPosition = 'CenterParent'
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.Font = $form.Font
    $selector = New-Object Windows.Forms.ComboBox
    $selector.DropDownStyle = 'DropDownList'
    $selector.Location = New-Object Drawing.Point(16, 15)
    $selector.Width = 416
    $selector.AccessibleName = Localize '账号' 'Account'
    foreach ($index in $indices) {
        $row = $rows[$index]
        $label = Get-VendorName $row.Vendor
        if ($row.LegacyReference) {
            if ($row.AutomaticRegion) { $label = ($label -replace ' Intl$', ' Auto') }
            if ($row.Alias) { $label += ' / ' + $row.Alias }
            else { $label += Localize ' / 默认' ' / Default' }
            if ($row.FromEnvironment) { $label += Localize ' · 环境变量' ' · Environment' }
        } elseif ($row.Alias) { $label += ' / ' + $row.Alias }
        if (!$row.Enabled) { $label += Localize ' (停用)' ' (off)' }
        [void]$selector.Items.Add($label)
    }
    if ($Settings.CanAdd) {
        $indices += -1
        [void]$selector.Items.Add((Localize '＋ 添加账号' '+ Add account'))
    }
    $vendorList = New-Object Windows.Forms.ComboBox
    $vendorList.DropDownStyle = 'DropDownList'
    $vendorList.Location = New-Object Drawing.Point(16, 59)
    $vendorList.Width = 264
    $vendorList.DropDownWidth = 350
    $vendorList.AccessibleName = Localize '服务商与地区' 'Provider and region'
    foreach ($region in $regions) { [void]$vendorList.Items.Add((Get-VendorName $region)) }
    $active = New-Object Windows.Forms.CheckBox
    $active.Text = Localize '启用' 'Enabled'
    $active.Location = New-Object Drawing.Point(282, 59)
    $active.Size = New-Object Drawing.Size(144, 30)
    $aliasLabel = New-Object Windows.Forms.Label
    $aliasLabel.Location = New-Object Drawing.Point(16, 102)
    $aliasLabel.Size = New-Object Drawing.Size(416, 26)
    $aliasLabel.Text = Localize '别名（可留空，最多 32 位，A-Z、0-9、_）' 'Alias (optional, max 32, A-Z, 0-9, _)'
    $aliasBox = New-Object Windows.Forms.TextBox
    $aliasBox.CharacterCasing = 'Upper'
    $aliasBox.MaxLength = 32
    $aliasBox.AccessibleName = Localize '别名' 'Alias'
    $aliasBox.Location = New-Object Drawing.Point(16, 130)
    $aliasBox.Width = 416
    $secretLabel = New-Object Windows.Forms.Label
    $secretLabel.Location = New-Object Drawing.Point(16, 170)
    $secretLabel.Size = New-Object Drawing.Size(416, 26)
    $secretLabel.Text = Localize 'API 密钥（已有账号留空则保留）' 'API key (leave blank to keep an existing key)'
    if ($family -eq 'XIAOMI') { $secretLabel.Text = Localize '标准密钥 sk-（已有账号留空则保留）' 'Standard key sk- (blank keeps your current key)' }
    if ($family -eq 'XIAOMI_TOKEN_PLAN') { $secretLabel.Text = Localize '套餐密钥 tp-（已有账号留空则保留）' 'Plan key tp- (blank keeps your current key)' }
    if ($family -like 'QWEN_TOKEN_PLAN_*') { $secretLabel.Text = Localize '账单凭据（已有账号留空则保留）' 'Billing credential (blank keeps current value)' }
    if ($family -eq 'GITHUB_COPILOT') { $secretLabel.Text = Localize 'Copilot 凭据（已有账号留空则保留）' 'Copilot credential (blank keeps current value)' }
    $secret = New-Object Windows.Forms.TextBox
    $secret.Location = New-Object Drawing.Point(16, 198)
    $secret.UseSystemPasswordChar = $true
    $secret.AccessibleName = 'API Key'
    $secret.Width = 416
    $note = New-Object Windows.Forms.Label
    $note.Location = New-Object Drawing.Point(16, 239)
    $note.Size = New-Object Drawing.Size(416, 68)
    $save = New-PanelButton (Localize '保存账号' 'Save account')
    $save.Location = New-Object Drawing.Point(282, 314)
    $save.Width = 150
    $remove = New-PanelButton (Localize '删除' 'Delete')
    $remove.Location = New-Object Drawing.Point(16, 314)
    if ($family -eq 'GITHUB_COPILOT' -or $family -like 'QWEN_TOKEN_PLAN_*') {
        $dialog.ClientSize = New-Object Drawing.Size(448, 445)
        $note.Height = 148
        $save.Top = 394
        $remove.Top = 394
    }
    $vendorList.Add_SelectedIndexChanged({
        if ($indices[$selector.SelectedIndex] -eq -1) { $secret.Clear() }
    })
    $selector.Add_SelectedIndexChanged({
        $secret.Clear()
        $position = $indices[$selector.SelectedIndex]
        $creating = $position -eq -1
        $vendorList.Enabled = $regions.Count -gt 1
        if ($vendorList.Items.Count -gt $regions.Count) { $vendorList.Items.RemoveAt($regions.Count) }
        $remove.Enabled = !$creating
        $vendorList.Visible = $true
        if ($creating) {
            $vendorList.SelectedIndex = [Array]::IndexOf($regions, $Vendor)
            $aliasBox.Clear()
            $active.Checked = $true
            $note.Text = Localize '密钥保存在 Windows 凭据管理器。同一服务商和地区下，请为各个账号设置不同的别名。' 'Keys are saved in Windows Credential Manager. Use a unique alias per provider and region.'
        } else {
            $item = $rows[$position]
            if ($item.SupportsAutomaticRegion) {
                [void]$vendorList.Items.Add((Localize '自动选择地区' 'Automatic region'))
            }
            if ($item.AutomaticRegion) { $vendorList.SelectedIndex = $regions.Count }
            else { $vendorList.SelectedIndex = [Array]::IndexOf($regions, $item.Vendor) }
            $aliasBox.Text = $item.Alias
            $active.Checked = $item.Enabled
            $remove.Enabled = $true
            if ($item.FromEnvironment) {
                $note.Text = Localize '可直接修改地区和别名。密钥留空将继续读取环境变量，填入新密钥可覆盖它。' 'Edit the region or alias directly. Leave the key blank to use the environment variable, or enter an override.'
            } elseif ($item.LegacyReference) {
                $note.Text = Localize '可直接修改地区和别名。删除已保存的密钥会恢复同名环境变量（如有）。' 'Edit the region or alias directly. Deleting the saved key restores the environment variable if present.'
            } else {
                $note.Text = Localize '修改地区或别名后，密钥将随账号迁移。同一地区的账号别名不能重复。' 'Your saved key moves with this account. Use a unique alias per provider and region.'
            }
        }
        if ($family -eq 'QWEN_TOKEN_PLAN_TEAM') {
            $note.Text = Localize "使用当前百炼 CLI 配置填 bl::seat-123，指定配置填 bl:work:seat-123。请替换席位 ID，并选择对应地区。`n也可填 seat:席位ID:AccessKeyId:AccessKeySecret，仅授予 GetSubscriptionSeatDetails 权限。" "Use bl::seat-123 for your active Bailian CLI profile or bl:work:seat-123 for a named profile. Replace the seat ID and select its region.`nAlternatively use seat:SeatId:AccessKeyId:AccessKeySecret with GetSubscriptionSeatDetails permission only."
        } elseif ($family -eq 'QWEN_TOKEN_PLAN_INDIVIDUAL') {
            $note.Text = Localize "使用当前百炼 CLI 配置填 bl，指定配置填 bl:work。请选择对应地区。`n也可填 console:控制台访问令牌。模型密钥无法查询额度。" "Enter bl for your active Bailian CLI profile or bl:work for a named profile. Choose the matching region.`nAlternatively use console: followed by a console access token. Model API keys cannot read quotas."
        } elseif ($family -eq 'GITHUB_COPILOT') {
            $note.Text = Localize "填 copilot-cli 可读取当前 Copilot CLI 登录的高级请求额度。`n查询个人账单可填 GitHub 细粒度令牌（Plan 只读）。可在令牌后加 |credits=1000 或 |requests=300 设置个人月预算。" "Enter copilot-cli to use your current Copilot CLI login for premium requests.`nFor personal billing, use a fine-grained GitHub token with read-only Plan access. Optionally append |credits=1000 or |requests=300 to set a custom monthly budget."
        }
    })
    $selector.SelectedIndex = 0
    $saveAccount = {
        $index = $indices[$selector.SelectedIndex]
        $automatic = $vendorList.SelectedIndex -eq $regions.Count
        $selectedVendor = if ($automatic) { $family + '_INTL' } else { $regions[$vendorList.SelectedIndex] }
        try {
            $Settings.SaveAccount($index, $selectedVendor, $aliasBox.Text.Trim(), $active.Checked, $secret.Text.Trim(), $automatic)
            $dialog.DialogResult = 'OK'
        } catch {
            if ($SmokeTest) { throw }
            [void][Windows.Forms.MessageBox]::Show($dialog, (Localize '保存失败。请检查别名是否重复、密钥和 Windows 凭据管理器。' 'Could not save. Check the alias for duplicates, the API key and Windows Credential Manager.'))
        }
    }
    $save.Add_Click($saveAccount)
    $remove.Add_Click({
        $question = Localize '删除账号及其密钥？' 'Delete account and saved key?'
        if ($rows[$indices[$selector.SelectedIndex]].FromEnvironment) {
            $question = Localize '移除账号并停止自动添加此服务商？环境变量会保留。' 'Remove this account and stop auto-adding this provider? The environment variable will be kept.'
        }
        if ([Windows.Forms.MessageBox]::Show($dialog, $question, $selector.Text, 'YesNo') -eq 'Yes') {
            $dialog.DialogResult = 'No'
        }
    })
    $dialog.Controls.AddRange(@($selector, $vendorList, $active, $aliasLabel, $aliasBox, $secretLabel, $secret, $note, $save, $remove))
    try {
        if ($SmokeTest) {
            if ($vendorList.Enabled -ne ($regions.Count -gt 1) -or !$aliasBox.Enabled -or $aliasBox.Text -ne 'WORK') {
                throw 'Saved account editor mismatch'
            }
            $secret.Text = 'synthetic'
            $selector.SelectedIndex = $selector.Items.Count - 1
            if ($secret.Text -or !$aliasBox.Enabled) { throw 'Adding account retained the draft key' }
            if ($regions.Count -gt 1) {
                $secret.Text = 'synthetic'
                $vendorList.SelectedIndex = ($vendorList.SelectedIndex + 1) % $regions.Count
                if ($secret.Text) { throw 'Changing regions retained the draft key' }
            }
            $selector.SelectedIndex = 0
            $aliasBox.Text = 'UPDATED'
            if ($regions.Count -gt 1) { $vendorList.SelectedIndex = ($vendorList.SelectedIndex + 1) % $regions.Count }
            if ($secret.Text -or $aliasBox.Text -ne 'UPDATED') { throw 'Saved account editor lost edits' }
            & $saveAccount
            if ($Settings.Accounts[$indices[0]].Alias -ne 'UPDATED') { throw 'Editor failed to save edits' }
            return
        }
        $result = $dialog.ShowDialog($form)
        $index = $indices[$selector.SelectedIndex]
        if ($result -eq 'No') { $Settings.DeleteAccount($index) }
        elseif ($result -ne 'OK') { return }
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
    $accounts = @()
    foreach ($row in $Settings.Accounts) {
        $accounts += @{ vendor=$row.Vendor; enabled=$row.Enabled }
    }
    $payload = ConvertTo-Json -Compress -Depth 4 -InputObject @{
        smoke=[bool]$SmokeTest; accounts=$accounts; removed=$Settings.Removed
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
            'provider' {
                $label = (Get-VendorName $entry.vendor) -replace ' (CN|Intl|SGP|AMS)$', ''
                if ($entry.count -gt 0) {
                    $label += '   ·   ' + $entry.active + '/' + $entry.count + (Localize ' 个账号已启用' ' accounts enabled')
                }
            }
            'snapshot' { $label = @('Codex','Claude Code')[$index] }
            default { throw 'Unknown provider action' }
        }
        $state = switch ($entry.state) {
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
    $hint.Text = Localize '启动时自动添加有环境密钥的新服务商，保留已有设置和移除记录。本地快照需手动开启。' 'New providers with environment keys are added at startup. Saved settings and removals are kept. Snapshots stay opt-in.'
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
    $more.Visible = $groups.more.Count -gt 0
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
            if ($groups.providers.Count -ne 16) { throw 'Provider grouping failed' }
            $disabled = @($groups.providers | Where-Object { $_.vendor -eq 'DEEPSEEK' -and $_.state -eq 'off' })
            if ($disabled.Count -ne 1) { throw 'Disabled account was lost' }
            return
        }
        if ($picker.ShowDialog($form) -eq 'OK') { return $picker.Tag }
    } finally { $picker.Dispose() }
}
function Edit-Providers {
    while ($true) {
        $settings = [DshAccountSettings]::new('')
        $choice = Select-Provider $settings
        if ($null -eq $choice) { return }
        switch ($choice.kind) {
            'provider' { Edit-Accounts $choice.vendor $settings }
            'snapshot' { Edit-Snapshot $choice.index }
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
        $importScope = 'Test-' + [guid]::NewGuid().ToString() + '/'
        # Keep the smoke fixture below the 16-account limit, leaving a free
        # slot to exercise the editor's Add account option.
        $vendors = @([DshNamedAccount]::Vendors | Where-Object { $_ -notmatch '_(INTL|SGP|AMS)$' -or $_ -eq 'KIMI_INTL' })
        try {
            $testSettings = [DshAccountSettings]::new($scope)
            foreach ($vendor in $vendors) {
                $fakeKey = switch (Get-Family $vendor) {
                    'XIAOMI' { 'sk-value' }
                    'XIAOMI_TOKEN_PLAN' { 'tp-value' }
                    'QWEN_TOKEN_PLAN_TEAM' { 'seat:seat-123:Demo:test' }
                    'QWEN_TOKEN_PLAN_INDIVIDUAL' { 'console:demo' }
                    'GITHUB_COPILOT' { 'github_pat_synthetic' }
                    default { 'synthetic-value' }
                }
                $testSettings.SaveAccount(-1, $vendor, 'WORK', $true, $fakeKey)
            }
            $testSettings.Codex = $true
            $testSettings.Claude = $true
            $testSettings.SaveSnapshots()
            $testSettings = [DshAccountSettings]::new($scope)
            $testSettings.SaveAccount(0, $vendors[0], 'WORK', $false, '')
            $testSettings.SaveAccount(1, $vendors[1], 'WORK', $true, 'replacement')
            $sample = Read-AccountSettings $testSettings
            if (!$sample.codex -or !$sample.claude -or $sample.accounts.Count -ne ($vendors.Count - 1)) { throw 'Saved accounts mismatch' }
            if ($sample.credentials.ContainsKey($testSettings.Accounts[0].Reference)) { throw 'Disabled key included' }
            if ($testSettings.ReadKey(1) -cne 'replacement') { throw 'Account key update failed' }
            $rejected = $false
            try { $testSettings.SaveAccount(0, $vendors[1], 'WORK', $true, '') } catch { $rejected = $true }
            if (!$rejected) { throw 'Cross-provider key reuse allowed' }
            Select-Provider $testSettings
            Edit-Accounts 'DEEPSEEK' $testSettings
            Edit-Accounts 'KIMI_CN' $testSettings
            Edit-Accounts 'XIAOMI_TOKEN_PLAN_CN' $testSettings
            Edit-Accounts 'MOONSHOT_CN' $testSettings
            Edit-Accounts 'QWEN_TOKEN_PLAN_TEAM_CN' $testSettings
            Edit-Accounts 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN' $testSettings
            Edit-Accounts 'GITHUB_COPILOT' $testSettings
            $testSettings = [DshAccountSettings]::new($scope)
            foreach ($plan in @('QWEN_TOKEN_PLAN_TEAM','QWEN_TOKEN_PLAN_INDIVIDUAL')) {
                $regionIndex = [Array]::IndexOf($vendors, $plan + '_CN')
                if ($testSettings.Accounts[$regionIndex].Vendor -ne ($plan + '_INTL')) { throw 'Qwen region selector mismatch' }
            }
            $planIndex = [Array]::IndexOf($vendors, 'XIAOMI_TOKEN_PLAN_CN')
            $moonIndex = [Array]::IndexOf($vendors, 'MOONSHOT_CN')
            if ($testSettings.Accounts[$planIndex].Vendor -ne 'XIAOMI_TOKEN_PLAN_SGP' -or $testSettings.Accounts[$moonIndex].Vendor -ne 'MOONSHOT_INTL') { throw 'Region selector mismatch' }
            $testSettings.SaveAccount($planIndex, 'XIAOMI_TOKEN_PLAN_AMS', 'UPDATED', $true, '')
            if (([DshAccountSettings]::new($scope)).ReadKey($planIndex) -cne 'tp-value') { throw 'Token Plan migration lost key' }
            $kimiIndex = [Array]::IndexOf($vendors, 'KIMI_CN')
            $edited = $testSettings.Accounts[$kimiIndex]
            if ($edited.Vendor -ne 'KIMI_INTL' -or $edited.Alias -ne 'UPDATED' -or $testSettings.ReadKey($kimiIndex) -cne 'synthetic-value') { throw 'Region edit lost the key' }
            if ([DshCredentialStore]::Read($scope + 'DSH_QUOTA_KIMI_CN_KEY_WORK')) { throw 'Previous credential remained' }
            if ($testSettings.Accounts[0].Enabled -or $testSettings.Accounts[0].Alias -ne 'UPDATED') { throw 'Disabled edit mismatch' }
            $rejected = $false
            try { $testSettings.SaveAccount($kimiIndex, 'KIMI_INTL', 'WORK', $true, 'conflict') } catch { $rejected = $true }
            if (!$rejected -or $testSettings.ReadKey($kimiIndex) -cne 'synthetic-value' -or $testSettings.ReadKey($kimiIndex+1) -cne 'synthetic-value') { throw 'Duplicate edit touched credentials' }
            $testSettings.SaveAccount($kimiIndex, 'KIMI_CN', 'WORK', $true, 'new-value')
            if (([DshAccountSettings]::new($scope)).ReadKey($kimiIndex) -cne 'new-value') { throw 'Replacement failed' }
            $testSettings.DeleteAccount(0)
            if (([DshAccountSettings]::new($scope)).Accounts.Length -ne ($vendors.Count - 1)) { throw 'Account deletion failed' }
            # A pre-account credential can coexist with both named regions.
            [DshCredentialStore]::Save($scope + 'KIMI_API_KEY', 'legacy-value')
            $compat = [DshAccountSettings]::new($scope)
            $last = $compat.Accounts.Length - 1
            if (!$compat.Accounts[$last].AutomaticRegion -or $compat.ReadKey($last) -cne 'legacy-value') { throw 'Legacy account missing' }
            $compat.SaveAccount($last, 'KIMI_INTL', '', $false, '')
            $compat = [DshAccountSettings]::new($scope)
            if ($compat.ReadKey($last) -or (Read-AccountSettings $compat).legacy.Count) { throw 'Disabled legacy key was included' }
            $compat.SaveAccount($last, 'KIMI_INTL', '', $true, 'updated-value')
            if ((Read-AccountSettings $compat).legacy.KIMI_API_KEY -cne 'updated-value') { throw 'Legacy key update failed' }
            $compat.SaveAccount($last, 'KIMI_CN', 'CNTEAM', $true, '', $false)
            $compat = [DshAccountSettings]::new($scope)
            $profile = (Read-AccountSettings $compat).profiles.KIMI_API_KEY
            if ($profile.automatic -or $profile.vendor -ne 'KIMI_CN' -or $profile.alias -ne 'CNTEAM' -or $compat.ReadKey($last) -cne 'updated-value') { throw 'Default account edit failed' }
            $compat.DeleteAccount($last)
            if (([DshAccountSettings]::new($scope)).Accounts.Length -ne ($vendors.Count - 1)) { throw 'Legacy deletion failed' }

            # A scoped, synthetic variable exercises environment edits without
            # reading, writing or replacing any real user variable.
            [Environment]::SetEnvironmentVariable($scope + 'KIMI_API_KEY', 'ignored')
            [Environment]::SetEnvironmentVariable($scope + 'OPENROUTER_API_KEY', 'ignored')
            if (([DshAccountSettings]::new($scope, $true)).Accounts.Length -ne ($vendors.Count - 1)) { throw 'Existing account duplicated' }
            [Environment]::SetEnvironmentVariable($importScope + 'KIMI_API_KEY', 'env-value')
            [Environment]::SetEnvironmentVariable($importScope + 'DSH_QUOTA_OPENROUTER_KEY_WORK', 'env-router')
            $compat = [DshAccountSettings]::new($importScope, $true)
            $last = 0
            if ($compat.Accounts.Length -ne 2 -or !$compat.Accounts[1].Enabled -or $compat.Accounts[1].Alias -ne 'WORK') { throw 'Environment import failed' }
            if ((Read-AccountSettings $compat).legacy.OPENROUTER_API_KEY -cne 'env-router') { throw 'Imported key not routed' }
            $compat.SaveAccount($last, 'KIMI_INTL', 'ENV', $true, '', $false)
            [Environment]::SetEnvironmentVariable($importScope + 'KIMI_API_KEY', 'rotated')
            $compat = [DshAccountSettings]::new($importScope)
            if ($compat.Accounts[$last].AutomaticRegion -or $compat.ReadKey($last) -cne 'rotated' -or [DshCredentialStore]::Read($importScope + 'KIMI_API_KEY')) { throw 'Environment binding lost' }
            $compat.SaveAccount($last, 'KIMI_CN', 'ENV', $true, 'override', $false)
            if ($compat.ReadKey($last) -cne 'override') { throw 'Environment override failed' }
            $compat.DeleteAccount($last)
            if ($compat.ReadKey($last) -cne 'rotated' -or $compat.Accounts[$last].Vendor -ne 'KIMI_CN') { throw 'Environment fallback lost' }
            $compat.DeleteAccount($last)
            $compat = [DshAccountSettings]::new($importScope, $true)
            if ($compat.Accounts.Length -ne 1 -or $compat.Accounts[0].Vendor -ne 'OPENROUTER') { throw 'Removed account imported again' }
        } finally {
            foreach ($vendor in $vendors) { [DshCredentialStore]::Delete($scope + 'DSH_QUOTA_' + $vendor + '_KEY_WORK') }
            [Environment]::SetEnvironmentVariable($scope + 'KIMI_API_KEY', $null)
            [Environment]::SetEnvironmentVariable($scope + 'OPENROUTER_API_KEY', $null)
            [Environment]::SetEnvironmentVariable($importScope + 'KIMI_API_KEY', $null)
            [Environment]::SetEnvironmentVariable($importScope + 'DSH_QUOTA_OPENROUTER_KEY_WORK', $null)
            foreach ($target in @('KIMI_API_KEY','OPENROUTER_API_KEY','DEEPSEEK_API_KEY')) {
                [DshCredentialStore]::Delete($scope + $target + '/Source')
                [DshCredentialStore]::Delete($importScope + $target + '/Source')
            }
            [DshCredentialStore]::Delete($importScope + 'KIMI_API_KEY')
            [DshCredentialStore]::Delete($importScope + 'KIMI_API_KEY/Profile')
            [DshCredentialStore]::Delete($scope + 'DSH_QUOTA_DEEPSEEK_KEY_UPDATED')
            [DshCredentialStore]::Delete($scope + 'DSH_QUOTA_KIMI_INTL_KEY_UPDATED')
            foreach ($target in @('XIAOMI_TOKEN_PLAN_SGP','XIAOMI_TOKEN_PLAN_AMS','MOONSHOT_INTL','QWEN_TOKEN_PLAN_TEAM_INTL','QWEN_TOKEN_PLAN_INDIVIDUAL_INTL','GITHUB_COPILOT')) {
                [DshCredentialStore]::Delete($scope + 'DSH_QUOTA_' + $target + '_KEY_UPDATED')
            }
            [DshCredentialStore]::Delete($scope + 'KIMI_API_KEY/Profile')
            [DshCredentialStore]::Delete($scope + 'AccountsV1')
            [DshCredentialStore]::Delete($scope + 'KIMI_API_KEY')
            [DshCredentialStore]::Delete($scope + 'KIMI_API_KEY/Disabled')
        }
        Refresh-Now
        if (!$script:worker.WaitForExit(30000)) { throw 'Snapshot timeout' }
        Update-Panel
        if (!$body.Text.Contains((Localize '设置' 'Settings'))) { throw 'Unexpected first run screen' }
    } else {
        # Only the startup path may enroll new providers. Refreshes, settings
        # and smoke tests never import the user's environment.
        try { [void][DshAccountSettings]::new('', $true) }
        catch {
            [void][Windows.Forms.MessageBox]::Show($form, (Localize '自动添加未完成，请检查 Windows 凭据管理器。' 'Could not finish adding providers. Check Windows Credential Manager.'))
        }
        $timer.Add_Tick({ Update-Panel })
        $timer.Start()
        [Windows.Forms.Application]::Run($form)
    }
} finally {
    $timer.Dispose()
    Stop-Worker
    $form.Dispose()
}
