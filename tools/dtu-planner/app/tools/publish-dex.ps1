# Copy MindPlanner (DTU Planner until 2026-12-28; the DEX folder keeps the name dtu-planner) into a DEX repository checkout:
#   tools/dtu-planner/app    the desktop source (mirroring deletions)
#   tools/dtu-planner/phone  the phone app (phone/ + shared/model.js), served as a web page
# Use a clean worktree of origin/main, not the Dropbox checkout (that one may sit on another branch):
#   git -C <dex> worktree add -b dtu-planner-<ver> <scratch> origin/main
#   powershell -File tools\publish-dex.ps1 <scratch>            (desktop release: then tag dtu-planner-v<version>)
#   powershell -File tools\publish-dex.ps1 <scratch> -PhoneOnly (phone page only: commit + push, no tag, no build)
param([Parameter(Mandatory = $true)][string]$Dex, [switch]$PhoneOnly)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $Dex 'tools\manifest.json'))) { throw "not a DEX checkout: $Dex" }

# phone app: the page and the shared data model next to it
$ph = Join-Path $Dex 'tools\dtu-planner\phone'
robocopy (Join-Path $src 'phone') $ph /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed for phone ($LASTEXITCODE)" }
Copy-Item (Join-Path $src 'shared\model.js') (Join-Path $ph 'model.js') -Force
"copied the phone app to $ph"
if ($PhoneOnly) { "next: commit and push to main (no tag: the desktop app is unchanged)"; $global:LASTEXITCODE = 0; return }

$dst = Join-Path $Dex 'tools\dtu-planner\app'
New-Item -ItemType Directory $dst -Force | Out-Null
foreach ($d in 'main', 'renderer', 'shared', 'assets', 'phone') {
  robocopy (Join-Path $src $d) (Join-Path $dst $d) /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $d ($LASTEXITCODE)" }
}
New-Item -ItemType Directory (Join-Path $dst 'tools') -Force | Out-Null
foreach ($f in 'build-exe.ps1', 'publish-dex.ps1', 'phone-dev-server.js', 'make-phone-icons.js') { Copy-Item (Join-Path $src "tools\$f") (Join-Path $dst 'tools') -Force }
foreach ($f in 'package.json', 'LICENSE', 'README.md', 'DESIGN.md', 'NEXT-RELEASE.md') { Copy-Item (Join-Path $src $f) (Join-Path $dst $f) -Force }
$v = (Get-Content (Join-Path $src 'package.json') -Raw | ConvertFrom-Json).version
"copied MindPlanner $v to $dst"
"next: commit, push to main, then: git tag dtu-planner-v$v; git push origin dtu-planner-v$v"
$global:LASTEXITCODE = 0
