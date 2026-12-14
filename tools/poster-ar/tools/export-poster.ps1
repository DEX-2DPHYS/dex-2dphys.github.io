param([string]$Src, [string]$Out, [int]$W = 2896, [int]$H = 4096)
$copy = Join-Path $env:TEMP ("poster-copy-" + [guid]::NewGuid().ToString() + ".pptx")
Copy-Item -LiteralPath $Src -Destination $copy
$app = New-Object -ComObject PowerPoint.Application
$pres = $app.Presentations.Open($copy, $true, $false, $false)
"slides " + $pres.Slides.Count + "  size " + $pres.PageSetup.SlideWidth + " x " + $pres.PageSetup.SlideHeight + " pt"
$pres.Slides(1).Export([string]$Out, "PNG", $W, $H)
$pres.Close()
Remove-Item -LiteralPath $copy
"wrote " + $Out
