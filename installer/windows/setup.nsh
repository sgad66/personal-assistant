; Include loaded by electron-builder before the Modern UI pages.
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

ManifestDPIAware true
SetFont /LANG=2052 "Microsoft YaHei UI" 9
!define MUI_TEXTCOLOR "233E3B"
!define MUI_BGCOLOR "FFFFFF"

; The default directory for non-ASCII product names would be the npm package name.
!undef APP_FILENAME
!define APP_FILENAME "时屿"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH "FitControl"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP_STRETCH "FitControl"
!define MUI_HEADERIMAGE_BITMAP_STRETCH "FitControl"

!ifndef BUILD_UNINSTALLER
  Var wantDesktop
  Var desktopCheck
  Var directoryIssue

  !macro customInstallMode
    StrCpy $isForceCurrentInstall "1"
  !macroend

  ; Feed the wizard choice into the existing shortcut and uninstall logic.
  !macro customInit
    StrCpy $wantDesktop "1"
    ${StdUtils.TestParameter} $0 "no-desktop-shortcut"
    ${If} $0 == "true"
      StrCpy $wantDesktop "0"
    ${EndIf}
    ${If} ${Silent}
      Call CheckInstallDirectory
      ${If} $directoryIssue != ""
        SetErrorLevel 2
        Quit
      ${EndIf}
    ${EndIf}
  !macroend
  !undef isNoDesktopShortcut
  !define isNoDesktopShortcut '$wantDesktop == "0"'

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "欢迎安装时屿"
    !define MUI_WELCOMEPAGE_TEXT "在一个地方安排日程、管理待办、专注计时。$\r$\n$\r$\n已包含离线图片和语音识别组件。$\r$\n安装后即可使用，无需额外下载。$\r$\n$\r$\n点击「下一步」选择安装位置和快捷方式。"
    !insertmacro MUI_PAGE_WELCOME
    !define MUI_DIRECTORYPAGE_TEXT_TOP "选择安装位置。程序会安装到该位置的「时屿」文件夹，个人数据单独保存。"
    !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "安装位置"
  !macroend

  !macro customPageAfterChangeDir
    Page custom ShowInstallOptions ConfirmInstallOptions

    Function CheckInstallDirectory
      StrCpy $directoryIssue ""
      System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i .r0'
      ${If} $0 != -1
        IntOp $1 $0 & 0x410
        ${If} $1 != 16
          StrCpy $directoryIssue "请选择普通文件夹，避开已有文件或目录链接。"
          Return
        ${EndIf}
      ${EndIf}
      StrLen $0 "$INSTDIR"
      ; Leave room for the deepest embedded Python module on systems with MAX_PATH.
      ${If} $0 > 105
        StrCpy $directoryIssue "路径太长，请返回上一步，选择更短的安装位置。"
        Return
      ${EndIf}
      ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${If} $0 == "$INSTDIR"
      ${AndIf} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
        Return
      ${EndIf}
      ClearErrors
      FindFirst $0 $1 "$INSTDIR\*"
      ${DoUntil} ${Errors}
        ${If} $1 != "."
        ${AndIf} $1 != ".."
          StrCpy $directoryIssue "此文件夹已有其他文件。请返回上一步，选择空的安装位置。"
          ${ExitDo}
        ${EndIf}
        FindNext $0 $1
      ${Loop}
      FindClose $0
      ClearErrors
    FunctionEnd

    Function ShowInstallOptions
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      ; Keep each installation in its own folder, even if a parent was typed by hand.
      ${GetFileName} "$INSTDIR" $0
      ${If} $0 != "${APP_FILENAME}"
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${EndIf}
      Call CheckInstallDirectory
      !insertmacro MUI_HEADER_TEXT "准备安装时屿" "确认安装位置和快捷方式，然后点击「安装」。"
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Abort
      ${EndIf}
      nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD} 0 0 4u 100% 12u "安装位置"
      Pop $0
      ${NSD_CreateText} 0 20u 100% 14u "$INSTDIR"
      Pop $0
      SendMessage $0 ${EM_SETREADONLY} 1 0
      nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD} 0 0 37u 100% 20u "$directoryIssue"
      Pop $0
      SetCtlColors $0 A3371D F0F0F0
      GetDlgItem $0 $HWNDPARENT 1
      ${If} $directoryIssue != ""
        EnableWindow $0 0
      ${Else}
        EnableWindow $0 1
      ${EndIf}
      ${NSD_CreateCheckbox} 0 63u 100% 14u "在桌面创建「时屿」快捷方式"
      Pop $desktopCheck
      ${NSD_SetState} $desktopCheck $wantDesktop
      ${NSD_OnClick} $desktopCheck RememberDesktopChoice
      nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD} 0 0 82u 100% 20u "你也可以在 Windows 开始菜单中找到时屿。"
      Pop $0
      nsDialogs::CreateControl STATIC ${WS_VISIBLE}|${WS_CHILD} 0 0 114u 100% 20u "仅为当前用户安装。卸载程序会保留你的日程和设置。"
      Pop $0
      nsDialogs::Show
    FunctionEnd

    Function RememberDesktopChoice
      Pop $0
      ${NSD_GetState} $desktopCheck $wantDesktop
    FunctionEnd

    Function ConfirmInstallOptions
      ; The directory may have changed while this page was open.
      Call CheckInstallDirectory
      ${If} $directoryIssue != ""
        MessageBox MB_ICONEXCLAMATION|MB_OK "$directoryIssue"
        Abort
      ${EndIf}
      ClearErrors
      CreateDirectory "$INSTDIR"
      ${IfNot} ${Errors}
        GetTempFileName $0 "$INSTDIR"
        ${IfNot} ${Errors}
          Delete "$0"
          Return
        ${EndIf}
      ${EndIf}
      MessageBox MB_ICONEXCLAMATION|MB_OK "无法写入这个位置。请返回上一步，选择当前用户可以写入的文件夹。"
      Abort
    FunctionEnd
  !macroend

  !macro customFinishPage
    Function OpenShiyu
      ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" ""
    FunctionEnd
    !define MUI_FINISHPAGE_TITLE "时屿已安装"
    !define MUI_FINISHPAGE_TEXT "你可以从 Windows 开始菜单打开时屿。$\r$\n$\r$\n如需使用云端模型，请在对话页打开「连接设置」，选择服务商并测试连接。"
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_TEXT "立即打开时屿"
    !define MUI_FINISHPAGE_RUN_FUNCTION "OpenShiyu"
    !insertmacro MUI_PAGE_FINISH
  !macroend
!endif
