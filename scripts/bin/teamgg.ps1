# PowerShell entry point. PowerShell runs this instead of teamgg.cmd, so
# arguments such as 'error|panic' are not re-parsed by cmd.exe.
& "$PSScriptRoot\..\teamgg.ps1" @args
exit $LASTEXITCODE
