!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
  Var AddToPathDialog
  Var AddToPathCheckbox
  Var AddToPathState

  !macro customInit
    StrCpy $AddToPathState ${BST_CHECKED}
  !macroend

  !macro customPageAfterChangeDir
    Page custom SmartCloneAddToPathCreate SmartCloneAddToPathLeave
  !macroend

  Function SmartCloneAddToPathCreate
    nsDialogs::Create 1018
    Pop $AddToPathDialog
    ${If} $AddToPathDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 16u "SmartClone CLI Setup"
    Pop $0

    ${NSD_CreateLabel} 0 20u 100% 26u "SmartClone includes a command-line tool (smartclone) powered by Node and Playwright for terminal website cloning."
    Pop $0

    ${NSD_CreateCheckbox} 0 54u 100% 14u "&Add SmartClone CLI to user PATH (recommended)"
    Pop $AddToPathCheckbox
    ${NSD_SetState} $AddToPathCheckbox $AddToPathState

    nsDialogs::Show
  FunctionEnd

  Function SmartCloneAddToPathLeave
    ${NSD_GetState} $AddToPathCheckbox $AddToPathState
  FunctionEnd

  !macro customInstall
    ${If} $AddToPathState == ${BST_CHECKED}
      ReadRegStr $0 HKCU "Environment" "Path"
      ${If} $0 == ""
        WriteRegExpandStr HKCU "Environment" "Path" "$INSTDIR\resources\cli"
      ${Else}
        Push "$0;"
        Push "$INSTDIR\resources\cli;"
        Call SmartCloneStrStr
        Pop $1
        ${If} $1 == ""
          WriteRegExpandStr HKCU "Environment" "Path" "$0;$INSTDIR\resources\cli"
        ${EndIf}
      ${EndIf}
      SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=500
    ${EndIf}
  !macroend

  Function SmartCloneStrStr
    Exch $R1
    Exch
    Exch $R2
    Push $R3
    Push $R4
    Push $R5
    StrLen $R3 $R1
    StrCpy $R4 0
    loop:
      StrCpy $R5 $R2 $R3 $R4
      StrCmp $R5 $R1 done
      StrCmp $R5 "" done
      IntOp $R4 $R4 + 1
      Goto loop
    done:
    StrCpy $R1 $R2 "" $R4
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Exch $R1
  FunctionEnd
!endif
