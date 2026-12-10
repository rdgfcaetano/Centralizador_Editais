<#
.SYNOPSIS
Registra (ou remove) no Agendador de Tarefas do Windows a coleta periódica dos editais.

.DESCRIPTION
A tarefa roda a cada hora "main.py --agendado", que só acessa as fontes cujo intervalo venceu
(INTERVALO_HORAS em cada módulo de coletor/fontes/). Se o computador estava desligado, a coleta
vencida acontece na próxima hora em que ele estiver ligado, com a sessão do usuário aberta.
Não precisa de administrador.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File coletor\agendar.ps1
powershell -ExecutionPolicy Bypass -File coletor\agendar.ps1 -Remover
#>
param(
    [string]$Nome = "Centralizador de Editais - coleta",
    [string]$Python = "python",
    [switch]$Remover
)
$ErrorActionPreference = "Stop"

if ($Remover) {
    Unregister-ScheduledTask -TaskName $Nome -Confirm:$false
    Write-Output "Tarefa removida: $Nome"
    exit 0
}

# O caminho real do interpretador: "python" pode ser um atalho da Microsoft Store.
$executavel = & $Python -c "import sys; print(sys.executable)"
if ($LASTEXITCODE -ne 0 -or -not $executavel) { throw "Python não encontrado: $Python" }
& $executavel -c "import requests, bs4, pymupdf"
if ($LASTEXITCODE -ne 0) { throw "Instale antes as dependências: python -m pip install -r coletor/requirements.txt" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js não encontrado no PATH" }
# pythonw não abre uma janela a cada hora; o log fica em coletor/logs/.
$semJanela = Join-Path (Split-Path $executavel) "pythonw.exe"
if (Test-Path $semJanela) { $executavel = $semJanela }

$programa = Join-Path $PSScriptRoot "main.py"
$acao = New-ScheduledTaskAction -Execute $executavel -Argument "`"$programa`" --agendado" -WorkingDirectory (Split-Path $PSScriptRoot)
$gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)
$opcoes = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$usuario = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilho -Settings $opcoes -Principal $usuario -Force `
    -Description "Coleta editais das fontes cujo intervalo venceu. Histórico: python coletor/historico.py" | Out-Null

$proxima = (Get-ScheduledTaskInfo -TaskName $Nome).NextRunTime.ToString("dd/MM/yyyy HH:mm")
Write-Output "Tarefa registrada: $Nome"
Write-Output "Próxima verificação: $proxima (a cada hora)"
Write-Output "Para rodar agora: Start-ScheduledTask -TaskName '$Nome'"
