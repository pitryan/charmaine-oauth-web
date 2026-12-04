param(
  [Parameter(Mandatory)][ValidateSet('bootstrap', 'deploy')][string]$Action,
  [Parameter(Mandatory)][string]$ProjectRef
)
$ErrorActionPreference = 'Stop'
$stagingRef = 'vaadbtzszqdirjbptrnd'
if ($ProjectRef -cne $stagingRef) { throw 'Only the reviewed staging ref is allowed.' }
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$branch = & git -C $repoRoot branch --show-current
if ($LASTEXITCODE -ne 0 -or $branch -cne 'constellia/multi-persona-v1') { throw 'Wrong branch.' }
# Inventory only. Every subsequent hosted command uses an explicit exact ref.
$inventory = & supabase projects list --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Project inventory failed.' }
$project = @($inventory | Where-Object { $_.id -ceq $stagingRef })
if ($project.Count -ne 1 -or $project[0].name -cne 'constellia-mentis-staging' -or $project[0].status -cne 'ACTIVE_HEALTHY') {
  throw 'Staging identity or readiness mismatch.'
}
$scratch = Join-Path $PSScriptRoot '.work'
New-Item -ItemType Directory -Path $scratch -Force | Out-Null
if ($Action -eq 'bootstrap') {
  $bundle = Join-Path $scratch 'bootstrap.sql'
  & deno run --allow-read --allow-write=$scratch (Join-Path $PSScriptRoot 'build.ts') $stagingRef $bundle
  if ($LASTEXITCODE -ne 0) { throw 'Offline bootstrap build failed.' }
  & supabase db query --remote=$stagingRef --file $bundle --yes --output json
  if ($LASTEXITCODE -ne 0) { throw 'Staging bootstrap failed; inspect before retry.' }
} else {
  # Separate scratch config; no project link or production deployment workflow.
  $projectDir = Join-Path $scratch 'runtime'
  $functionDir = Join-Path $projectDir 'supabase/functions/charmaine-mcp'
  New-Item -ItemType Directory -Path $functionDir -Force | Out-Null
  Set-Content -LiteralPath (Join-Path $projectDir 'supabase/config.toml') -Value 'project_id = "constellia-mentis-staging"'
  Get-ChildItem -LiteralPath (Join-Path $repoRoot 'supabase/functions/charmaine-mcp') -File |
    Where-Object { $_.Extension -in @('.ts', '.json', '.lock') } |
    Copy-Item -Destination $functionDir -Force
  & supabase functions deploy charmaine-mcp --remote=$stagingRef --workdir $projectDir --use-api --no-verify-jwt --yes
  if ($LASTEXITCODE -ne 0) { throw 'Staging function deployment failed.' }
}
