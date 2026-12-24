!macro NSIS_HOOK_PREUNINSTALL
  SetShellVarContext current
  ClearErrors
  ${GetOptions} $CMDLINE "/UPDATE" $R9
  IfErrors 0 +5
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Engram World"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Engram World"
    Delete "$APPDATA\engram-world\.autostart-registered"
    Delete "$APPDATA\engram-world\.autostart-failed"
!macroend
