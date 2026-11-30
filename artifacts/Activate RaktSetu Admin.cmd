@echo off
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $path=Join-Path $env:LOCALAPPDATA 'RaktSetu\Connected\admin-invitation.dpapi'; $encrypted=(Get-Content -LiteralPath $path -Raw).Trim() | ConvertTo-SecureString; $code=[System.Net.NetworkCredential]::new('', $encrypted).Password; Set-Clipboard -Value $code; Start-Process 'https://raktsetu-pilot-s9z2x8.vercel.app/signin?mode=invite'"
if errorlevel 1 (
  echo The invitation could not be opened. Run this from the Windows account used to set up RaktSetu.
  pause
)
