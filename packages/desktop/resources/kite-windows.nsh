; The scoped npm name is internal. Keep the product name for new installations.
!define /redef APP_FILENAME "${PRODUCT_FILENAME}"

!macro customInit
  ; Upgrades can reuse Kite's registered per-user location. A fresh installer
  ; must not claim an existing directory that could belong to another product.
  ${If} $INSTDIR != $perUserInstallationFolder
    IfFileExists "$INSTDIR\*.*" 0 kite_folder_available
    MessageBox MB_ICONSTOP|MB_OK "The folder $INSTDIR already exists. To keep its contents safe, use the Kite ZIP in a new folder." /SD IDOK
    SetErrorLevel 2
    Abort
    kite_folder_available:
  ${EndIf}
!macroend
