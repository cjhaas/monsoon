// The strings the Windows tools are made of: the app's own package.json, and the
// PowerShell that installs it, makes its shortcut and runs its smoke run. Pure.

import { WINDOWS_ICON } from '../../src/shell/icon-file.ts';

/** The only package.json the built app carries. */
export function appManifest(source: { name: string; version: string; main: string }) {
  const { name, version, main } = source;
  return { name, version, main };
}

/** A PowerShell literal string. PowerShell takes curly single quotes as quotes too. */
export function quote(text: string): string {
  return `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;
}

const PREAMBLE = [`$ErrorActionPreference = 'Stop'`, `$ProgressPreference = 'SilentlyContinue'`];

/** An error nothing else caught is printed as its own words, not as PowerShell's XML. */
function guarded(lines: string[]): string {
  return [...PREAMBLE, 'try {', ...lines, '} catch {', '  [Console]::Error.WriteLine($_.Exception.Message)', '  exit 1', '}'].join('\n');
}

const INSTALL_FOLDER = `$target = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\\Monsoon'`;

/** The shortcut's icon, within the installed folder. */
const INSTALLED_ICON = `resources\\app\\dist\\shell\\${WINDOWS_ICON}`;

/** Where to install, for a trial run on folders of its own. Left out, Windows is asked. */
export interface Places {
  target: string;
  desktop: string;
}

/** `source` is the app folder as Windows sees it. */
export function installScript(source: string, places?: Places): string {
  return guarded([
    `$source = ${quote(source)}`,
    places ? `$target = ${quote(places.target)}` : INSTALL_FOLDER,
    `$desktop = ${places ? quote(places.desktop) : `[Environment]::GetFolderPath('Desktop')`}`,
    `if (Get-Process -Name 'Monsoon' -ErrorAction SilentlyContinue) {`,
    `  Write-Output 'Monsoon is running. Close the game, then run the install again.'`,
    `  exit 2`,
    `}`,
    `$new = "$target.new"`,
    `$old = "$target.old"`,
    `$name = [IO.Path]::GetFileName($target)`,
    // An earlier run stopped between its two renames: the old game is put back first.
    `if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $target)) { Rename-Item -LiteralPath $old -NewName $name }`,
    `if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }`,
    `if (-not (Test-Path -LiteralPath (Join-Path $source 'Monsoon.exe'))) {`,
    `  Write-Output "There is no Monsoon.exe in $source. Run npm run package:win first."`,
    `  exit 3`,
    `}`,
    // Copied beside the old game first, so that a copy that fails leaves the old one be.
    // Every path is taken literally: [ and ] are otherwise read as a pattern.
    `[IO.Directory]::CreateDirectory($new) | Out-Null`,
    `Get-ChildItem -LiteralPath $source -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $new -Recurse -Force }`,
    `$wanted = @(Get-ChildItem -LiteralPath $source -Recurse -File -Force).Count`,
    `$got = @(Get-ChildItem -LiteralPath $new -Recurse -File -Force).Count`,
    `if (-not (Test-Path -LiteralPath (Join-Path $new 'Monsoon.exe')) -or $got -ne $wanted) {`,
    `  Write-Output "The copy is not whole: $got of $wanted files are in $new. The installed game was left as it was."`,
    `  exit 4`,
    `}`,
    `if ((Test-Path -LiteralPath $old) -and (Test-Path -LiteralPath $target)) { Remove-Item -LiteralPath $old -Recurse -Force }`,
    `if (Test-Path -LiteralPath $target) { Rename-Item -LiteralPath $target -NewName ([IO.Path]::GetFileName($old)) }`,
    `try { Rename-Item -LiteralPath $new -NewName $name }`,
    `catch { if (Test-Path -LiteralPath $old) { Rename-Item -LiteralPath $old -NewName $name }; throw }`,
    // The new game is in place by now, so what is left of the old one is only clutter.
    `if (Test-Path -LiteralPath $old) {`,
    `  try { Remove-Item -LiteralPath $old -Recurse -Force }`,
    `  catch { Write-Output "Warning: the old copy in $old could not be removed: $($_.Exception.Message)" }`,
    `}`,
    `$files = Get-ChildItem -LiteralPath $target -Recurse -File -Force`,
    `$size = ($files | Measure-Object -Property Length -Sum).Sum / 1MB`,
    `Write-Output ('Copied {0} files, {1:N0} MB, from {2} to {3}' -f $files.Count, $size, $source, $target)`,
    `$shortcut = Join-Path $desktop 'Monsoon.lnk'`,
    `$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)`,
    `$link.TargetPath = Join-Path $target 'Monsoon.exe'`,
    `$link.WorkingDirectory = $target`,
    `$link.IconLocation = (Join-Path $target ${quote(INSTALLED_ICON)}) + ',0'`,
    `$link.Save()`,
    // Read back from the file, not from what was just set.
    `$made = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)`,
    `Write-Output "Shortcut: $shortcut"`,
    `Write-Output "  starts: $($made.TargetPath)"`,
    `Write-Output "  in folder: $($made.WorkingDirectory)"`,
    `Write-Output "  icon: $($made.IconLocation)"`,
  ]);
}

/** How long the exe is waited for: longer than its own limit, so that it can report. */
export const SMOKE_WAIT_MS = 120_000;

/**
 * Runs the installed exe with `--smoke` into a folder under the Windows temporary folder,
 * with its user data inside that folder. The last lines printed are `OUT=<folder>` and
 * `EXIT=<code>`; the caller takes what it wants from the folder and removes it.
 */
export function smokeScript(): string {
  return guarded([
    INSTALL_FOLDER,
    `$exe = Join-Path $target 'Monsoon.exe'`,
    `if (-not (Test-Path -LiteralPath $exe)) { Write-Output "Not installed: there is no $exe."; exit 3 }`,
    `$out = Join-Path ([IO.Path]::GetTempPath()) 'monsoon-smoke-out'`,
    `if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }`,
    `$p = $null`,
    `$done = $false`,
    // The folder is for the caller to empty, so it stays only when the script gets to its end.
    `try {`,
    `[IO.Directory]::CreateDirectory($out) | Out-Null`,
    `$data = Join-Path $out 'user-data'`,
    `[IO.Directory]::CreateDirectory($data) | Out-Null`,
    `$saves = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Monsoon\\saves'`,
    `function Get-Saves { if (Test-Path -LiteralPath $saves) { Get-ChildItem -LiteralPath $saves -File | ForEach-Object { '{0} {1} {2}' -f $_.Name, $_.Length, $_.LastWriteTimeUtc.Ticks } } }`,
    `$before = @(Get-Saves) -join ';'`,
    // Start-Process joins its arguments with spaces and quotes none, so the path carries its own quotes.
    `$p = Start-Process -FilePath $exe -ArgumentList '--smoke', ('--smoke-out="{0}"' -f $out), ('--smoke-data="{0}"' -f $data) -WorkingDirectory $target -PassThru ` +
      `-RedirectStandardOutput (Join-Path $out 'stdout.txt') -RedirectStandardError (Join-Path $out 'stderr.txt')`,
    // Without the handle taken here, ExitCode is empty once the process has ended.
    `$null = $p.Handle`,
    `if (-not $p.WaitForExit(${SMOKE_WAIT_MS})) { Stop-Process -Id $p.Id -Force; Write-Output 'The exe did not finish and was stopped.' }`,
    `$after = @(Get-Saves) -join ';'`,
    `Write-Output "Real saves folder: $saves"`,
    `Write-Output ('Real saves changed by the run: {0}; files there now: {1}' -f ($before -ne $after), @(Get-Saves).Count)`,
    `Write-Output "OUT=$out"`,
    `Write-Output "EXIT=$($p.ExitCode)"`,
    `$done = $true`,
    `} finally {`,
    `  if (-not $done) {`,
    `    if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force; $null = $p.WaitForExit(10000) }`,
    `    Remove-Item -LiteralPath $out -Recurse -Force -ErrorAction SilentlyContinue`,
    `  }`,
    `}`,
  ]);
}

/** What is wrong with a Windows smoke run, and the exit code that says so. */
export function smokeVerdict(result: string, output: string, left: boolean): { problems: string[]; code: 0 | 1 } {
  const problems: string[] = [];
  let ok = false;
  try {
    ok = (JSON.parse(result) as { ok?: unknown }).ok === true;
  } catch {
    // No file, or not a whole one.
  }
  if (!ok) problems.push(result === '' ? 'No smoke-result.json was written.' : 'The smoke run reports a failure.');
  if (!/^EXIT=0$/m.test(output)) problems.push('The exe did not end with exit code 0.');
  if (/^Real saves changed by the run: True;/m.test(output)) problems.push('The run changed the real saves folder.');
  else if (!/^Real saves changed by the run: False;/m.test(output)) {
    problems.push('It is not known whether the run changed the real saves folder.');
  }
  if (left) problems.push('The temporary folder of the run could not be removed.');
  return { problems, code: problems.length === 0 ? 0 : 1 };
}

/** powershell.exe's arguments. Encoded, so that no quoting is done on the way there. */
export function powershellArgs(script: string): string[] {
  return ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}
