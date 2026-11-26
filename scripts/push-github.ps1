$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

function Invoke-CheckedGit {
  param([string[]]$Arguments)
  & git @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Lenh Git that bai. Chua xac nhan up thanh cong."
  }
}

# Ignore rules do not protect files already tracked or staged by Git.
$protectedPaths = @(
  'apps-script/**', '**/*.gs', '**/.env', '**/.env.*', '**/mat_khau.txt',
  '**/*.pem', '**/*.p12', 'key firebase/**', 'cauhinh.json',
  '.netlify/**', '.private-migration/**', '.wrangler/**', '.cloudflare-public-env/**',
  '.cloudflare-artifacts/**', '.test-tools/**', 'output/**', 'tmp/**', 'dist/**', 'dist-check/**'
) | ForEach-Object { ":(top,glob,icase)$_" }
$protectedPaths += ':(top,exclude,literal).env.example'

function Assert-SafeChanges {
  param([string[]]$Arguments)
  $unsafe = @(Invoke-CheckedGit -Arguments ($Arguments + @('--name-only', '--no-renames', '--diff-filter=ACMRT', '--') + $protectedPaths) | Where-Object { $_ })
  if ($unsafe.Count) {
    $unsafe | Sort-Object -Unique | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
    throw "Co tep rieng hoac tep sinh tu dong trong noi dung chuan bi day. Kiem tra cac duong dan tren."
  }
}

Write-Host ""
Write-Host "=== KHO HOC LIEU - UP LEN GITHUB ===" -ForegroundColor Cyan
Write-Host "Thu muc: $repoRoot"
Write-Host ""

try {
  $null = Invoke-CheckedGit -Arguments @('rev-parse', '--is-inside-work-tree')
  $branch = (Invoke-CheckedGit -Arguments @('branch', '--show-current')).Trim()
  if (-not $branch) { throw "Chua xac dinh duoc nhanh Git hien tai." }
  $remoteRef = "refs/remotes/origin/$branch"
  $baseHead = Invoke-CheckedGit -Arguments @('rev-parse', 'HEAD')
  Invoke-CheckedGit -Arguments @('fetch', 'origin')
  & git merge-base --is-ancestor $remoteRef $baseHead
  if ($LASTEXITCODE -ne 0) { throw "GitHub co thay doi moi. Can doi chieu ma truoc khi up; file nay khong tu ghi de." }
  $reviewedTree = Invoke-CheckedGit -Arguments @('write-tree')
  Assert-SafeChanges -Arguments @('diff', '--cached')
  Assert-SafeChanges -Arguments @('log', "$remoteRef..$baseHead", '--format=', '--diff-merges=separate', '--full-history')
  $staged = @(Invoke-CheckedGit -Arguments @('diff', '--cached', '--name-status', '--no-renames'))
  $pending = @(Invoke-CheckedGit -Arguments @('log', '--oneline', "$remoteRef..$baseHead"))
  if (!$staged.Count -and !$pending.Count) {
    Write-Host "Chua co tep staged hay commit de day. Chon tep cu the bang git add -- <duong-dan>."
    exit 0
  }

  Write-Host "Nhanh: $branch" -ForegroundColor Cyan
  if ($staged.Count) {
    Write-Host "Tep da chon cho commit:" -ForegroundColor Yellow
    $staged | ForEach-Object { Write-Host "  $_" }
  }
  if ($pending.Count) {
    Write-Host "Commit se day kem:" -ForegroundColor Yellow
    $pending | ForEach-Object { Write-Host "  $_" }
  }
  if ((Read-Host "Go Y roi Enter de tiep tuc up len GitHub") -notin @('Y', 'y')) {
    Write-Host "Da huy. Chua thay doi gi tren GitHub." -ForegroundColor Yellow
    exit 0
  }

  $headToPush = $baseHead
  if ($staged.Count) {
    $defaultMessage = "Update app $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
    $message = Read-Host "Nhap noi dung commit, hoac Enter de dung: $defaultMessage"
    if ([string]::IsNullOrWhiteSpace($message)) { $message = $defaultMessage }
    $currentBranch = Invoke-CheckedGit -Arguments @('branch', '--show-current')
    if ($currentBranch -ne $branch -or (Invoke-CheckedGit -Arguments @('rev-parse', 'HEAD')) -ne $baseHead -or (Invoke-CheckedGit -Arguments @('write-tree')) -ne $reviewedTree) {
      throw "Nhanh, commit hoac danh sach staged da doi. Chay lai de xem noi dung moi."
    }
    Invoke-CheckedGit -Arguments @('commit', '-m', $message)
    $headToPush = Invoke-CheckedGit -Arguments @('rev-parse', 'HEAD')
    if ((Invoke-CheckedGit -Arguments @('rev-parse', "$headToPush^{tree}")) -ne $reviewedTree -or (Invoke-CheckedGit -Arguments @('rev-parse', "$headToPush^")) -ne $baseHead) {
      throw "Commit moi khong khop noi dung da duyet. Kiem tra lai truoc khi day."
    }
  }
  Assert-SafeChanges -Arguments @('log', "$remoteRef..$headToPush", '--format=', '--diff-merges=separate', '--full-history')

  Write-Host "Dang day len GitHub nhanh $branch..." -ForegroundColor Cyan
  Invoke-CheckedGit -Arguments @('push', 'origin', "${headToPush}:refs/heads/$branch")
  Write-Host "Xong. Da day commit $headToPush len GitHub." -ForegroundColor Green
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
