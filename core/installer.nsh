; Steps this app adds to the standard installer: unpack the engine that suits the PC, and tidy up on uninstall.

!macro HOME_FOLDER INTO
  ReadEnvStr ${INTO} "APP_HOME"
  ${If} ${INTO} == ""
    StrCpy ${INTO} "$PROFILE\.lomodo"
  ${EndIf}
!macroend

; One page more, before the files are copied: whether Lomodo starts with Windows, for tasks that run at their time.
; The template of Tauri has no place for a page, so the page of the files brings it along.
!macroundef MUI_PAGE_INSTFILES
!macro MUI_PAGE_INSTFILES
  Var StartBox
  Var StartChoice
  Page custom StartPage StartPageLeave
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_INSTFILES

  Function StartPage
    StrCpy $StartChoice ""
    ; An update asks nothing and changes nothing.
    ${If} $PassiveMode = 1
    ${OrIf} $UpdateMode = 1
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Start with Windows" "Scheduled tasks need Lomodo to be running at their time."
    nsDialogs::Create 1018
    Pop $R0
    ${If} $R0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 40u "You can give a model work for later, such as a news summary every morning. Lomodo then waits as an icon next to the clock, without a window, and loads a model only when a task begins."
    Pop $R0
    ${NSD_CreateCheckbox} 0 48u 100% 12u "&Start ${PRODUCTNAME} with Windows"
    Pop $StartBox
    ${NSD_Check} $StartBox
    ${NSD_CreateLabel} 0 68u 100% 24u "You can change this at any time in the settings of ${PRODUCTNAME}."
    Pop $R0
    nsDialogs::Show
  FunctionEnd

  Function StartPageLeave
    ${NSD_GetState} $StartBox $R0
    ${If} $R0 == ${BST_CHECKED}
      StrCpy $StartChoice "on"
    ${Else}
      StrCpy $StartChoice "off"
    ${EndIf}
  FunctionEnd
!macroend

!macro NSIS_HOOK_PREINSTALL
  ; The program itself is compressed. The engines below are packed already, so they are stored as they are.
  SetCompress auto
  ; "lomodo serve" uses the same files as the app, so it must stop too.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\service\cli\lomodo.exe" "lomodo serve"
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  ; The page files get new names in each version, so the old ones would stay behind for good.
  RMDir /r "$INSTDIR\service\page"
!macroend

; Made by app/scripts/installer.mjs. UNPACK_ENGINE puts the files of one engine into the program folder.
!include "${__FILEDIR__}\..\app\build\engines.nsh"

!macro NSIS_HOOK_POSTINSTALL
  ; The app reads the choice at its next start (app/bridge/main.ts), and from then on its own setting counts.
  ${If} $StartChoice != ""
    FileOpen $R0 "$INSTDIR\service\startup" w
    FileWrite $R0 "$StartChoice"
    FileClose $R0
  ${EndIf}

  ; Makes "lomodo" work in a terminal.
  nsExec::Exec '"$INSTDIR\service\cli\lomodo.exe" --add-to-path'
  Pop $R0

  ; Only the engine that suits this PC is unpacked. "none" means it is there already.
  DetailPrint "Looking for the right engine"
  nsExec::ExecToStack '"$INSTDIR\service\node.exe" "$INSTDIR\service\service.mjs" --which'
  Pop $R0
  Pop $R1
  CreateDirectory "$INSTDIR\service\engine"
  SetCompress off
  !insertmacro UNPACK_ENGINE $R1
  SetCompress auto

  ; The app writes one line: 100 to 200 for the progress and a text, or "done", or "fail" and the reason.
  InitPluginsDir
  StrCpy $R0 "$PLUGINSDIR\engine.txt"
  StrCpy $R1 ""   ; newest line
  StrCpy $R2 ""   ; line before it
  StrCpy $R3 0    ; half seconds without news
  FindWindow $R4 "#32770" "" $HWNDPARENT
  GetDlgItem $R4 $R4 1004
  SetDetailsPrint textonly
  ClearErrors
  Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --setup "$R0"'
  ${If} ${Errors}
    StrCpy $R1 "fail The setup program did not start."
  ${EndIf}
  ${DoWhile} $R1 != "done"
    StrCpy $R5 $R1 4
    ${If} $R5 == "fail"
      ${ExitDo}
    ${EndIf}
    Sleep 500
    ClearErrors
    FileOpen $R6 "$R0" r
    ${IfNot} ${Errors}
      FileRead $R6 $R7
      FileClose $R6
      ; The line end is written last, so a line without it is not complete.
      StrCpy $R5 $R7 1 -1
      ${If} $R5 == "$\n"
        StrCpy $R1 $R7 -2
      ${EndIf}
    ${EndIf}
    ${If} $R1 == $R2
      IntOp $R3 $R3 + 1
      ${If} $R3 > 1200
        StrCpy $R1 "fail It took too long."
      ${EndIf}
    ${Else}
      StrCpy $R3 0
      StrCpy $R2 $R1
      StrCpy $R5 $R1 3
      ${If} $R5 >= 100
        ; NSIS moves the bar after every step, so its length changes instead: position * 100 / percent.
        IntOp $R5 $R5 - 100
        ${If} $R5 < 1
          StrCpy $R5 1
        ${EndIf}
        SendMessage $R4 0x408 0 0 $R6   ; PBM_GETPOS
        IntOp $R6 $R6 * 100
        IntOp $R6 $R6 / $R5
        SendMessage $R4 0x406 0 $R6     ; PBM_SETRANGE32
        StrCpy $R5 $R1 "" 4
        DetailPrint "$R5"
      ${EndIf}
    ${EndIf}
  ${Loop}
  SendMessage $R4 0x406 0 30000
  SetDetailsPrint both
  ${If} $R1 != "done"
    StrCpy $R5 $R1 "" 5
    MessageBox MB_OK|MB_ICONINFORMATION "The engine that runs models is not installed yet. $R5$\n$\nThe app will try again when you open it." /SD IDOK
  ${Else}
    ; The packed engine is not needed any more.
    RMDir /r "$INSTDIR\service\engine"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\service\cli\lomodo.exe" "lomodo serve"
  ${If} $UpdateMode <> 1
    nsExec::Exec '"$INSTDIR\service\cli\lomodo.exe" --remove-from-path'
    Pop $R0
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}
  RMDir /r "$INSTDIR\service\engine"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Only our own page folder goes with everything in it. The others go when they are empty.
  RMDir /r "$INSTDIR\service\page"
  RMDir "$INSTDIR\service"
  RMDir "$INSTDIR"
  ${If} $UpdateMode <> 1
    !insertmacro HOME_FOLDER $R0
    ; The engine, the packages for programs of skills and the window's cache can be made again. Chats and models cannot.
    ; Windows may hold files for a moment after the app was closed.
    ${For} $R1 1 10
      RMDir /r "$R0\engine"
      RMDir /r "$R0\window"
      RMDir /r "$R0\icons"
      RMDir /r "$R0\box"
      ${IfNot} ${FileExists} "$R0\engine\*.*"
      ${AndIfNot} ${FileExists} "$R0\window\*.*"
        ${ExitFor}
      ${EndIf}
      Sleep 500
    ${Next}
    ${If} $DeleteAppDataCheckboxState = 1
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Also delete your chats, settings and downloaded models for good?$\n$\n$R0" /SD IDNO IDNO +2
        RMDir /r "$R0"
    ${EndIf}
  ${EndIf}
!macroend
