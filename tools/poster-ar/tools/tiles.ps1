param([string]$In, [string]$OutPrefix, [int]$Cols = 2, [int]$Rows = 2, [int]$Q = 88)
Add-Type -AssemblyName System.Drawing
$src = New-Object System.Drawing.Bitmap($In)
$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ps = New-Object System.Drawing.Imaging.EncoderParameters(1)
$ps.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Q)
$tw = [int][math]::Ceiling($src.Width / $Cols); $th = [int][math]::Ceiling($src.Height / $Rows)
for ($r = 0; $r -lt $Rows; $r++) {
  for ($c = 0; $c -lt $Cols; $c++) {
    $x = $c * $tw; $y = $r * $th
    $w = [math]::Min($tw, $src.Width - $x); $h = [math]::Min($th, $src.Height - $y)
    $tile = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($tile)
    $g.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, $w, $h)), (New-Object System.Drawing.Rectangle($x, $y, $w, $h)), [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose()
    $out = "$OutPrefix-$r$c.jpg"
    $tile.Save($out, $enc, $ps); $tile.Dispose()
    "$out $x,$y $w x $h"
  }
}
"source " + $src.Width + " x " + $src.Height
$src.Dispose()
