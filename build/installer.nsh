; Nikola.ai installer additions (electron-builder NSIS include).

; Stop Nikola.ai's own helper processes so their files aren't locked. Matched by path, so an
; unrelated llama-server the user runs elsewhere is never touched.
!macro stopNikolaAiHelpers
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -Command "Get-Process input-helper,llama-server,whisper-server -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '*\Nikola.ai\*' } | Stop-Process -Force"`
  Pop $0
!macroend

!macro preInit
  !insertmacro stopNikolaAiHelpers
!macroend

!macro customUnInit
  !insertmacro stopNikolaAiHelpers
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; "Open Nikola.ai when I sign in" would otherwise point at a missing app.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.nikola-ai.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.nikola-ai.app"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your Nikola.ai settings and the downloaded AI model?$\r$\n$\r$\nThe model can take several gigabytes. Keep it if you plan to install Nikola.ai again, so you don't have to download it twice." /SD IDNO IDNO nikola-ai_keep_data
      RMDir /r "$APPDATA\Nikola.ai"
    nikola-ai_keep_data:
  ${endIf}
!macroend
