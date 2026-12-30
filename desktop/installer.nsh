# Báo cho cha mẹ khi ứng dụng bị gỡ (không báo khi chỉ cập nhật)
!macro customUnInit
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --report-uninstall'
  ${endIf}
!macroend
