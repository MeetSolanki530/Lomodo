# Opens Word files with the real Word, without a window, and says what it finds: word.ps1 <folder>. It makes a PDF of each to look at.
param([string]$Folder)
$before = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object Id)
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  foreach ($file in Get-ChildItem -LiteralPath $Folder -Filter *.docx) {
    try {
      # Not repaired: a file with a mistake fails here.
      $doc = $word.Documents.Open($file.FullName, $false, $true, $false, '', '', $false, '', '', 0, 0, $false, $false, 0, $true)
      $styles = ($doc.Paragraphs | ForEach-Object { $_.Style.NameLocal } | Select-Object -Unique) -join ', '
      "ok   $($file.Name): $($doc.ComputeStatistics(2)) pages, $($doc.Paragraphs.Count) paragraphs, $($doc.Tables.Count) tables, $($doc.Lists.Count) lists, $($doc.OMaths.Count) formulas, $($doc.Hyperlinks.Count) links; $styles"
      $doc.ExportAsFixedFormat([IO.Path]::ChangeExtension($file.FullName, '.pdf'), 17)
      $doc.Close($false)
    } catch { "FAIL $($file.Name): $($_.Exception.Message)" }
  }
} finally {
  $word.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
}
Start-Sleep -Milliseconds 800
"Word of before still runs: $(@(Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $before -contains $_.Id }).Count) of $($before.Count)"
