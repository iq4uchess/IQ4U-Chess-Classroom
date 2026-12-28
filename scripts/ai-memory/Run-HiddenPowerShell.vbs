Option Explicit

Dim shell, fso, psExe, i, arg, cmd, exitCode
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

If WScript.Arguments.Count = 0 Then
  WScript.Quit 2
End If

psExe = shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")
If Not fso.FileExists(psExe) Then
  WScript.Quit 3
End If

cmd = """" & psExe & """"
For i = 0 To WScript.Arguments.Count - 1
  arg = CStr(WScript.Arguments(i))
  cmd = cmd & " " & QuoteArg(arg)
Next

' intWindowStyle = 0 (SW_HIDE), bWaitOnReturn = True so Task Scheduler tracks
' Running state for the monitor and records the real exit code for the watchdog.
exitCode = shell.Run(cmd, 0, True)
WScript.Quit exitCode

Function QuoteArg(value)
  Dim needsQuote, backslashes, pos, ch
  needsQuote = (Len(value) = 0) Or (InStr(value, " ") > 0) Or (InStr(value, vbTab) > 0) Or (InStr(value, """") > 0)
  If Not needsQuote Then
    QuoteArg = value
    Exit Function
  End If
  QuoteArg = """"
  backslashes = 0
  For pos = 1 To Len(value)
    ch = Mid(value, pos, 1)
    If ch = "\" Then
      backslashes = backslashes + 1
    ElseIf ch = """" Then
      QuoteArg = QuoteArg & String(backslashes * 2 + 1, "\") & """"
      backslashes = 0
    Else
      If backslashes > 0 Then
        QuoteArg = QuoteArg & String(backslashes, "\")
        backslashes = 0
      End If
      QuoteArg = QuoteArg & ch
    End If
  Next
  If backslashes > 0 Then
    QuoteArg = QuoteArg & String(backslashes * 2, "\")
  End If
  QuoteArg = QuoteArg & """"
End Function
