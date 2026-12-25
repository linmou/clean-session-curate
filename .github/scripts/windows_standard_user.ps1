# Runs the export gate and an end-to-end export as a non-administrator with a Chinese account name, without
# symlink rights and with the default (Restricted) Windows PowerShell policy. The hosted runner itself is an
# English-named administrator, so the ordinary test job cannot see problems that depend on any of these.
# For disposable CI machines only: it creates an account and changes machine settings.
param([Parameter(Mandatory)][string]$Source, [string]$Label = "current")
$ErrorActionPreference = "Stop"
if (-not $env:GITHUB_ACTIONS) { throw "CI only." }

$name = "测试同学"
$secret = "Aa1!" + [guid]::NewGuid().ToString("N")
Write-Host "::add-mask::$secret"
$password = ConvertTo-SecureString $secret -AsPlainText -Force
if (Get-LocalUser -Name $name -ErrorAction SilentlyContinue) { Set-LocalUser -Name $name -Password $password }
else { New-LocalUser -Name $name -Password $password | Out-Null; Add-LocalGroupMember -SID "S-1-5-32-545" -Member $name }

reg add "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" /t REG_DWORD /f /v AllowDevelopmentWithoutDevLicense /d 0 | Out-Null
powershell.exe -NoProfile -Command "Set-ExecutionPolicy Restricted -Scope LocalMachine -Force -ErrorAction SilentlyContinue"

$stage = "C:\stage-$Label"
New-Item -ItemType Directory -Force "$stage\skill" | Out-Null
Copy-Item "$Source\*" "$stage\skill" -Recurse -Force -Exclude node_modules, .git
Copy-Item "$PSScriptRoot\..\..\tests\export_e2e.mjs" "$stage\export_e2e.mjs"
icacls $stage /grant "*S-1-5-32-545:(OI)(CI)M" /T /Q | Out-Null
$node = Split-Path (Get-Command node).Source

$inner = @'
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$stage = "__STAGE__"
$home0 = [Environment]::GetFolderPath("UserProfile")
"GITHUB_ACTIONS", "CI", "PSExecutionPolicyPreference", "PSModulePath", "npm_config_cache" | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue }
$env:USERPROFILE = $home0; $env:USERNAME = [Environment]::UserName; $env:HOME = $null
$env:APPDATA = "$home0\AppData\Roaming"; $env:LOCALAPPDATA = "$home0\AppData\Local"
$env:TEMP = "$home0\AppData\Local\Temp"; $env:TMP = $env:TEMP
New-Item -ItemType Directory -Force $env:TEMP, $env:APPDATA | Out-Null
$env:PATH = "__NODE__;$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
$log = "$stage\log.txt"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole("Administrators")
$skill = "$home0\skills __LABEL__\clean-session-curate"
New-Item -ItemType Directory -Force $skill | Out-Null
Copy-Item "$stage\skill\*" $skill -Recurse -Force
Copy-Item "$stage\export_e2e.mjs" "$skill\tests\export_e2e.mjs" -Force
Set-Location $skill
node -e "try{fs.symlinkSync('package.json','probe-link');fs.unlinkSync('probe-link');console.log('symlink: allowed')}catch(e){console.log('symlink: '+e.code)}" *> "$stage\link.txt"
"account=$env:USERNAME home=$home0 admin=$admin policy=$(powershell.exe -NoProfile -Command Get-ExecutionPolicy) $(Get-Content "$stage\link.txt")" | Out-File $log -Encoding utf8
"diagnostic: $(powershell.exe -NoProfile -Command 'try { Import-Module Microsoft.PowerShell.Archive -ErrorAction Stop; \"archive module loads\" } catch { $_.FullyQualifiedErrorId }')" | Out-File $log -Append -Encoding utf8
"=== npm run build" | Out-File $log -Append -Encoding utf8
npm.cmd run build 2>&1 | Out-File $log -Append -Encoding utf8
$build = $LASTEXITCODE
"=== end-to-end export" | Out-File $log -Append -Encoding utf8
node tests\export_e2e.mjs 2>&1 | Out-File $log -Append -Encoding utf8
$e2e = $LASTEXITCODE
"RESULT build=$build e2e=$e2e" | Out-File $log -Append -Encoding utf8
'@
$inner = $inner.Replace("__STAGE__", $stage).Replace("__NODE__", $node).Replace("__LABEL__", $Label)
Set-Content "$stage\inner.ps1" $inner -Encoding utf8BOM

$credential = [pscredential]::new("$env:COMPUTERNAME\$name", $password)
$process = Start-Process (Get-Command pwsh).Source -Credential $credential -LoadUserProfile -WorkingDirectory $stage -PassThru -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "$stage\inner.ps1"
if (-not $process.WaitForExit(300000)) { $process.Kill($true); Get-Content "$stage\log.txt" -ErrorAction SilentlyContinue; throw "Timed out." }
$log = Get-Content "$stage\log.txt" -Encoding utf8
$log | Where-Object { $_ -match "^(account=|diagnostic|===|RESULT|not ok|# (tests|pass|fail|skipped)|smoke|environment|capsule|powershell|node:|npm:|ok - |FAIL|e2e|Warning)|EPERM|EACCES|EIO|SKIP" } | Write-Host
if ($log[0] -notmatch "admin=False" -or $log[0] -notmatch "symlink: EPERM" -or $log[0] -notmatch "policy=Restricted") { throw "The restricted environment was not reproduced: $($log[0])" }
if ($log[-1] -ne "RESULT build=0 e2e=0") { throw "Failed as a standard user: $($log[-1])" }
