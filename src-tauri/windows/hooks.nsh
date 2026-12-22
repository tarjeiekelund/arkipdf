; Tillegg til ArkiPDF-installeren.
;
; Legger «ArkiPDF – slå sammen PDF-er» i «Send til»-menyen i Utforsker: marker
; flere PDF-er, høyreklikk og velg Send til → ArkiPDF – slå sammen PDF-er. Alle
; filene sendes til én ArkiPDF-prosess, som åpner sammenslåingen med dem.
;
; Legger også «Åpne i nytt ArkiPDF-vindu» i høyreklikkmenyen for PDF-er (i
; Windows 11 under «Vis flere alternativer»), uansett hvilket program som er
; standard for PDF. Fila åpnes i et eget vindu i stedet for som en fane.
; Word-, Excel- og PowerPoint-filer får «Gjør om til PDF med ArkiPDF» i den
; samme menyen. Filtypene er de samme som OFFICE_EXTENSIONS i platform.ts.
; Alle filene ArkiPDF kan åpne, får «Slå sammen med ArkiPDF» der. Windows starter
; programmet én gang per markert fil; appen samler dem (gatherMerge i merge.ts).
; Windows skjuler slike valg når mer enn 15 filer er markert; da virker «Send til».
; (Fila er lagret som UTF-8 med BOM, så NSIS leser æøå riktig.)

!define ARKIPDF_SENDTO "$APPDATA\Microsoft\Windows\SendTo\ArkiPDF – slå sammen PDF-er.lnk"
; Snarveien fra da appen het Blad.
!define OLD_SENDTO "$APPDATA\Microsoft\Windows\SendTo\Blad – slå sammen PDF-er.lnk"
!define ARKIPDF_VERB "Software\Classes\SystemFileAssociations\.pdf\shell\ArkiPDF.NyttVindu"

!macro ARKIPDF_OFFICE_ADD EXT
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.TilPdf" "" "Gjør om til PDF med ArkiPDF"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.TilPdf" "Icon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.TilPdf\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
!macroend

!macro ARKIPDF_OFFICE_REMOVE EXT
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.TilPdf"
!macroend

!macro ARKIPDF_OFFICE_ALL ACTION
  !insertmacro ARKIPDF_OFFICE_${ACTION} "docx"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "doc"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "docm"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "rtf"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "odt"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "xlsx"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "xls"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "xlsm"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "ods"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "pptx"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "ppt"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "pptm"
  !insertmacro ARKIPDF_OFFICE_${ACTION} "odp"
!macroend

!macro ARKIPDF_MERGE_ADD EXT
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.SlaaSammen" "" "Slå sammen med ArkiPDF"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.SlaaSammen" "Icon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.SlaaSammen\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" --merge "%1"'
!macroend

!macro ARKIPDF_MERGE_REMOVE EXT
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.${EXT}\shell\ArkiPDF.SlaaSammen"
!macroend

!macro ARKIPDF_MERGE_ALL ACTION
  !insertmacro ARKIPDF_MERGE_${ACTION} "pdf"
  !insertmacro ARKIPDF_MERGE_${ACTION} "jpg"
  !insertmacro ARKIPDF_MERGE_${ACTION} "jpeg"
  !insertmacro ARKIPDF_MERGE_${ACTION} "png"
  !insertmacro ARKIPDF_MERGE_${ACTION} "webp"
  !insertmacro ARKIPDF_MERGE_${ACTION} "gif"
  !insertmacro ARKIPDF_MERGE_${ACTION} "bmp"
  !insertmacro ARKIPDF_MERGE_${ACTION} "docx"
  !insertmacro ARKIPDF_MERGE_${ACTION} "doc"
  !insertmacro ARKIPDF_MERGE_${ACTION} "docm"
  !insertmacro ARKIPDF_MERGE_${ACTION} "rtf"
  !insertmacro ARKIPDF_MERGE_${ACTION} "odt"
  !insertmacro ARKIPDF_MERGE_${ACTION} "xlsx"
  !insertmacro ARKIPDF_MERGE_${ACTION} "xls"
  !insertmacro ARKIPDF_MERGE_${ACTION} "xlsm"
  !insertmacro ARKIPDF_MERGE_${ACTION} "ods"
  !insertmacro ARKIPDF_MERGE_${ACTION} "pptx"
  !insertmacro ARKIPDF_MERGE_${ACTION} "ppt"
  !insertmacro ARKIPDF_MERGE_${ACTION} "pptm"
  !insertmacro ARKIPDF_MERGE_${ACTION} "odp"
!macroend

; Programfila het blad.exe til og med 0.9.0. Installeren lukker bare et program med
; det nye navnet, så det gamle må lukkes her: ellers kan fila ikke slettes, og
; innstillingene ikke flyttes (se migrate.rs).
!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$INSTDIR\blad.exe"
    !insertmacro CheckIfAppIsRunning "blad.exe" "${PRODUCTNAME}"
  ${EndIf}
!macroend

; Snarveier brukeren har laget eller festet, som peker til blad.exe, får nytt mål.
; (Installeren tar selv Start-menyen, men skrivebordet bare når det er krysset av for det.)
!macro ARKIPDF_RETARGET LINK
  ${If} ${FileExists} "${LINK}"
    !insertmacro IsShortcutTarget "${LINK}" "$INSTDIR\blad.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro SetShortcutTarget "${LINK}" "$INSTDIR\${MAINBINARYNAME}.exe"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Delete "${OLD_SENDTO}"
  !insertmacro ARKIPDF_RETARGET "$DESKTOP\${PRODUCTNAME}.lnk"
  !insertmacro ARKIPDF_RETARGET "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${PRODUCTNAME}.lnk"
  CreateShortcut "${ARKIPDF_SENDTO}" "$INSTDIR\${MAINBINARYNAME}.exe" "--merge" "$INSTDIR\${MAINBINARYNAME}.exe" 0
  WriteRegStr HKCU "${ARKIPDF_VERB}" "" "Åpne i nytt ArkiPDF-vindu"
  WriteRegStr HKCU "${ARKIPDF_VERB}" "Icon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "${ARKIPDF_VERB}\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" --new-window "%1"'
  !insertmacro ARKIPDF_OFFICE_ALL ADD
  !insertmacro ARKIPDF_MERGE_ALL ADD
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "${ARKIPDF_SENDTO}"
  DeleteRegKey HKCU "${ARKIPDF_VERB}"
  !insertmacro ARKIPDF_OFFICE_ALL REMOVE
  !insertmacro ARKIPDF_MERGE_ALL REMOVE
!macroend
