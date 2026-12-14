param([string]$Src, [string]$Out)
$copy = Join-Path $env:TEMP ("poster-copy-" + [guid]::NewGuid().ToString() + ".pptx")
Copy-Item -LiteralPath $Src -Destination $copy
$app = New-Object -ComObject PowerPoint.Application
$pres = $app.Presentations.Open($copy, $true, $false, $false)
$W = $pres.PageSetup.SlideWidth; $H = $pres.PageSetup.SlideHeight
$list = New-Object System.Collections.ArrayList
function Add-Shape($s) {
  if ($s.Type -eq 6) { foreach ($c in $s.GroupItems) { Add-Shape $c }; return }
  $t = ""
  if ($s.HasTextFrame) { if ($s.TextFrame.HasText) { $t = $s.TextFrame.TextRange.Text } }
  $o = [ordered]@{ name = $s.Name; type = $s.Type; x = $s.Left / $W; y = $s.Top / $H; w = $s.Width / $W; h = $s.Height / $H; text = $t }
  [void]$list.Add($o)
}
foreach ($s in $pres.Slides(1).Shapes) { Add-Shape $s }
$pres.Close()
Remove-Item -LiteralPath $copy
$json = $list | ConvertTo-Json -Depth 3
[System.IO.File]::WriteAllText($Out, $json, (New-Object System.Text.UTF8Encoding($false)))
"shapes " + $list.Count
