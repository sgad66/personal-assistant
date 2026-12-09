Option Explicit

Dim shellApp, fso, scriptDir, psScript, argsLine, i, cmd
Set shellApp = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = fso.BuildPath(scriptDir, "run-gui-launch.ps1")

argsLine = ""
For i = 0 To WScript.Arguments.Count - 1
  argsLine = argsLine & " " & """" & Replace(WScript.Arguments(i), """", """""") & """"
Next

cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """" & argsLine
shellApp.Run cmd, 0, False
