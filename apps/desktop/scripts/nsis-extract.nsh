; Offline replacement for Nsis7z::Extract + CopyFiles. The prepared, pinned
; standalone tool handles long Win32 paths and returns an exit status.
!macro extractUsing7za FILE
  InitPluginsDir
  !define AINO_7ZIP "${BUILD_RESOURCES_DIR}\prepared-packaging-tools\sevenZip"
  File /oname=$PLUGINSDIR\7za.exe "${AINO_7ZIP}\bin\7za.exe"
  nsExec::ExecToLog '"$PLUGINSDIR\7za.exe" x -y -bd -bso0 -bsp0 "-o$OUTDIR" "${FILE}"'
  Pop $R0
  ${if} $R0 != "0"
    DetailPrint "7-Zip extraction failed: $R0"
    MessageBox MB_OK|MB_ICONSTOP "$(decompressionFailed) ($R0)" /SD IDOK
    SetErrorLevel 2
    Quit
  ${endIf}
  Delete "$PLUGINSDIR\7za.exe"
  Delete "${FILE}"
  !undef AINO_7ZIP
!macroend
