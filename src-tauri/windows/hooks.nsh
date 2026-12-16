!macro NSIS_HOOK_PREUNINSTALL
  SetShellVarContext current
  IfFileExists "$APPDATA\com.blackshard.desktop\winbox\config" 0 +2
    ExecShellWait "runas" "$INSTDIR\blackshard-winbox.exe" 'remove "$APPDATA\com.blackshard.desktop\winbox"' SW_HIDE
!macroend
