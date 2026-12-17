!macro NSIS_HOOK_PREUNINSTALL
  SetShellVarContext current
  IfFileExists "$APPDATA\com.blackshard.desktop\winbox\config" 0 +2
    ExecShellWait "runas" "$INSTDIR\blackshard-winbox.exe" 'remove "$APPDATA\com.blackshard.desktop\winbox"' SW_HIDE
  ClearErrors
  ${GetOptions} $CMDLINE "/UPDATE" $R9
  IfErrors 0 +4
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BlackShard"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "BlackShard"
    Delete "$APPDATA\com.blackshard.desktop\.autostart-registered"
!macroend
