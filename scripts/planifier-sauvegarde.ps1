# Planifie la sauvegarde des bases de synchronisation 4 fois par jour (0 h, 6 h, 12 h, 18 h).
# Une sauvegarde manquée (PC éteint) est faite dès que le PC est de nouveau allumé.
# Journal : sauvegardes-sync\journal.log. Relancer ce script remplace la tâche existante.
# Supprimer : Unregister-ScheduledTask -TaskName "Prevol - sauvegarde synchro" -Confirm:$false
$racine = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$journal = Join-Path $racine 'sauvegardes-sync\journal.log'
New-Item -ItemType Directory -Force (Split-Path $journal) | Out-Null
$commande = "& '$node' scripts/sauvegarde-sync.mjs --journal=sauvegardes-sync/journal.log"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -WindowStyle Hidden -Command `"$commande`"" `
    -WorkingDirectory $racine
$declencheurs = @('00:00', '06:00', '12:00', '18:00') | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
$reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName 'Prevol - sauvegarde synchro' -Action $action -Trigger $declencheurs `
    -Settings $reglages -Description 'Sauvegarde des bases de synchronisation Prévol depuis Free (scripts/sauvegarde-sync.mjs)' -Force | Out-Null
Write-Output "Tâche « Prevol - sauvegarde synchro » planifiée : 0 h, 6 h, 12 h, 18 h."
