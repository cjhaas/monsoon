import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import pkg from '../../package.json';
import { collectSmoke } from '../../tools/lib/smoke-run';
import { appManifest, installScript, powershellArgs, quote, smokeScript, smokeVerdict } from '../../tools/lib/windows';

describe('the packaged app’s package.json', () => {
  it('carries the name, version and main, and nothing else', () => {
    expect(appManifest(pkg)).toEqual({ name: 'monsoon', version: pkg.version, main: 'dist/shell/main.cjs' });
  });
});

describe('PowerShell for Windows', () => {
  const source = '\\\\wsl.localhost\\Ubuntu\\home\\x\\out\\Monsoon-win32-x64';

  it('quotes a profile path with a space, or a quote, as one literal', () => {
    expect(quote('C:\\Users\\Some User.DOMAIN\\Desktop')).toBe("'C:\\Users\\Some User.DOMAIN\\Desktop'");
    expect(quote("C:\\Users\\O'Brien $x")).toBe("'C:\\Users\\O''Brien $x'");
    expect(quote('a’b')).toBe('\'a’’b\'');
    expect(installScript('C:\\Users\\Some User.DOMAIN\\app')).toContain("$source = 'C:\\Users\\Some User.DOMAIN\\app'");
  });

  it('escapes a quote in the path the install copies from', () => {
    expect(installScript("C:\\Users\\O'Brien\\app")).toContain("$source = 'C:\\Users\\O''Brien\\app'");
  });

  it('copies beside the old game, and only then swaps the two', () => {
    const script = installScript(source);
    const at = (text: string) => {
      expect(script).toContain(text);
      return script.indexOf(text);
    };
    const copy = at('Copy-Item -LiteralPath $_.FullName -Destination $new ');
    // Before it, the only move is of an old copy back into an empty place.
    expect(script.slice(0, copy)).not.toMatch(/(Remove|Move)-Item -(Literal)?Path \$(target|old)\b|Rename-Item -(Literal)?Path \$target\b/);
    const aside = at('Rename-Item -LiteralPath $target ');
    const into = at('Rename-Item -LiteralPath $new ');
    expect(copy).toBeLessThan(aside);
    expect(aside).toBeLessThan(into);
    expect(script.lastIndexOf('Remove-Item -LiteralPath $old ')).toBeGreaterThan(into);
    expect(script).not.toMatch(/Remove-Item -LiteralPath \$target\b/);
  });

  it('gives the desktop shortcut the icon inside the installed folder, as one quoted path', () => {
    const script = installScript(source);
    expect(script).toContain("$link.IconLocation = (Join-Path $target 'resources\\app\\dist\\shell\\icon.ico') + ',0'");
    expect(script.indexOf('$link.IconLocation =')).toBeLessThan(script.indexOf('$link.Save()'));
  });

  it('takes every path literally, the one copied from included', () => {
    expect(installScript(source)).toContain('Get-ChildItem -LiteralPath $source -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName ');
    for (const script of [installScript(source), smokeScript()]) {
      expect(script).not.toMatch(/ -Path /);
      for (const line of script.split('\n')) {
        for (const [call] of line.matchAll(/\b(Test-Path|Remove-Item|Rename-Item|Copy-Item|Get-ChildItem) [^ ]+/g)) {
          expect(call).toMatch(/ -LiteralPath$/);
        }
      }
    }
  });

  it('swaps only a copy that has the exe and every file', () => {
    const script = installScript(source);
    const check = script.indexOf("if (-not (Test-Path -LiteralPath (Join-Path $new 'Monsoon.exe')) -or $got -ne $wanted) {");
    expect(check).toBeGreaterThan(script.indexOf('Copy-Item'));
    expect(check).toBeLessThan(script.indexOf('Rename-Item -LiteralPath $target '));
    expect(script).toContain('$wanted = @(Get-ChildItem -LiteralPath $source -Recurse -File -Force).Count');
    expect(script).toContain('$got = @(Get-ChildItem -LiteralPath $new -Recurse -File -Force).Count');
    expect(script.slice(check)).toMatch(/^[^\n]*\n  Write-Output "The copy is not whole: [^\n]*\n  exit 4\n\}/);
  });

  it('puts back a game left aside, and removes the old copy only beside a game', () => {
    const script = installScript(source);
    const back = script.indexOf('if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $target)) { Rename-Item -LiteralPath $old -NewName $name }');
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(script.indexOf('Remove-Item'));
    expect(back).toBeLessThan(script.indexOf('exit 3'));
    expect(script).toContain('if ((Test-Path -LiteralPath $old) -and (Test-Path -LiteralPath $target)) { Remove-Item -LiteralPath $old ');
    // Any other removal of the old copy comes after the new game is in place.
    const into = script.indexOf('Rename-Item -LiteralPath $new ');
    expect(script.slice(0, into).match(/Remove-Item -LiteralPath \$old /g)).toHaveLength(1);
  });

  it('removes a half-made copy from an earlier run before anything else can stop it', () => {
    const script = installScript(source);
    const stale = script.indexOf('if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }');
    expect(stale).toBeGreaterThan(0);
    expect(stale).toBeLessThan(script.indexOf('exit 3'));
  });

  it('puts the old game back when the new one cannot take its place', () => {
    expect(installScript(source)).toContain(
      'try { Rename-Item -LiteralPath $new -NewName $name }\n'
      + 'catch { if (Test-Path -LiteralPath $old) { Rename-Item -LiteralPath $old -NewName $name }; throw }',
    );
  });

  it('only warns when the old copy will not go, and goes on to the shortcut', () => {
    const script = installScript(source);
    const last = script.slice(script.indexOf('Rename-Item -LiteralPath $new '));
    expect(last).toMatch(/try \{ Remove-Item -LiteralPath \$old -Recurse -Force \}\n {2}catch \{ Write-Output "Warning: [^\n]*" \}\n\}/);
    expect(last).toContain('$link.Save()');
  });

  it('can be pointed at folders of its own, quoted', () => {
    const script = installScript(source, { target: "C:\\t\\O'Brien [1]", desktop: 'C:\\t\\desk' });
    expect(script).toContain("$target = 'C:\\t\\O''Brien [1]'");
    expect(script).toContain("$desktop = 'C:\\t\\desk'");
    expect(script).not.toContain('GetFolderPath');
  });

  it('asks Windows for the folders, and never for the one the saves are in', () => {
    const script = installScript(source);
    expect(script).toContain("GetFolderPath('LocalApplicationData')) 'Programs\\Monsoon'");
    expect(script).toContain("$desktop = [Environment]::GetFolderPath('Desktop')");
    expect(script).toContain("$shortcut = Join-Path $desktop 'Monsoon.lnk'");
    expect(script).not.toMatch(/'ApplicationData'|APPDATA|C:\\/i);
  });

  it('looks for a running game before removing anything', () => {
    const script = installScript(source);
    expect(script.indexOf('Get-Process')).toBeGreaterThan(0);
    expect(script.indexOf('Get-Process')).toBeLessThan(script.indexOf('Remove-Item'));
  });

  it('gives the smoke run’s folder to the exe in its own quotes, and only reads the saves', () => {
    const script = smokeScript();
    expect(script).toContain(`'--smoke', ('--smoke-out="{0}"' -f $out), ('--smoke-data="{0}"' -f $data)`);
    expect(script).toContain("$data = Join-Path $out 'user-data'");
    expect(script).not.toMatch(/(Remove|Set|Copy|Move|New)-Item[^\n]*\$saves/);
  });

  it('compares the saves folder before the run with after it', () => {
    const script = smokeScript();
    const at = (text: string) => {
      expect(script).toContain(text);
      return script.indexOf(text);
    };
    expect(at("$before = @(Get-Saves) -join ';'")).toBeLessThan(at('Start-Process'));
    expect(at("$after = @(Get-Saves) -join ';'")).toBeGreaterThan(at('WaitForExit'));
    at("Write-Output ('Real saves changed by the run: {0}; files there now: {1}' -f ($before -ne $after), @(Get-Saves).Count)");
    at("function Get-Saves { if (Test-Path -LiteralPath $saves) { Get-ChildItem -LiteralPath $saves -File | ForEach-Object { '{0} {1} {2}' -f $_.Name, $_.Length, $_.LastWriteTimeUtc.Ticks } } }");
  });

  it('removes the run’s folder when the script fails part-way', () => {
    const script = smokeScript();
    const opened = script.indexOf('\ntry {\n');
    expect(opened).toBeGreaterThan(0);
    expect(opened).toBeLessThan(script.indexOf('CreateDirectory($out)'));
    expect(script.indexOf('$done = $true')).toBeGreaterThan(script.indexOf('EXIT='));
    expect(script.slice(script.indexOf('} finally {'))).toMatch(
      /if \(-not \$done\) \{[\s\S]*Remove-Item -LiteralPath \$out -Recurse -Force/,
    );
  });

  it('prints an unexpected error as plain words, and ends with 1', () => {
    for (const script of [installScript(source), smokeScript()]) {
      expect(script.startsWith("$ErrorActionPreference = 'Stop'\n$ProgressPreference = 'SilentlyContinue'\ntry {\n")).toBe(true);
      expect(script.endsWith('\n} catch {\n  [Console]::Error.WriteLine($_.Exception.Message)\n  exit 1\n}')).toBe(true);
    }
    expect(powershellArgs('').join(' ')).toMatch(/^-NoProfile -NonInteractive -OutputFormat Text -EncodedCommand /);
  });

  it('is handed over encoded', () => {
    const args = powershellArgs('Write-Output 1');
    expect(Buffer.from(args.at(-1)!, 'base64').toString('utf16le')).toBe('Write-Output 1');
  });
});

describe('judging the Windows smoke run', () => {
  const passed = JSON.stringify({ ok: true });
  const output = (changed: string, exit = 0) => `Real saves changed by the run: ${changed}; files there now: 3\nOUT=x\nEXIT=${exit}`;

  const judge = (result: string, printed: string, left = false) => smokeVerdict(result, printed, left);

  it('passes a run that reports ok, ends with 0 and leaves the saves alone', () => {
    expect(judge(passed, output('False'))).toEqual({ problems: [], code: 0 });
  });

  it('fails a run that changed the real saves, or does not say', () => {
    expect(judge(passed, output('True'))).toEqual({ problems: ['The run changed the real saves folder.'], code: 1 });
    expect(judge(passed, 'EXIT=0')).toEqual({ problems: ['It is not known whether the run changed the real saves folder.'], code: 1 });
  });

  it('fails a run with no result, a failed result, another exit code or a folder left', () => {
    expect(judge('', output('False'))).toEqual({ problems: ['No smoke-result.json was written.'], code: 1 });
    expect(judge('{"ok":false}', output('False'))).toEqual({ problems: ['The smoke run reports a failure.'], code: 1 });
    expect(judge(passed, output('False', 1))).toEqual({ problems: ['The exe did not end with exit code 0.'], code: 1 });
    expect(judge(passed, output('False'), true)).toEqual({ problems: ['The temporary folder of the run could not be removed.'], code: 1 });
  });

  it('is what smoke-win.ts ends with', () => {
    const tool = readFileSync(new URL('../../tools/smoke-win.ts', import.meta.url), 'utf8');
    expect(tool).toContain('const verdict = smokeVerdict(result, output, left);');
    // The other exit is the one for a script that never got as far as a result.
    expect([...tool.matchAll(/process\.exit(?:Code)?\b.*$/gm)].map(([line]) => line)).toEqual([
      'process.exit(code || 1);', 'process.exit(verdict.code);',
    ]);
  });

  it('brings the files away and leaves no folder behind', () => {
    const root = mkdtempSync(join(tmpdir(), 'monsoon-collect-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    const [from, report] = [join(root, 'out'), join(root, 'report')];
    mkdirSync(join(from, 'user-data', 'Cache'), { recursive: true });
    mkdirSync(report);
    writeFileSync(join(from, 'user-data', 'Cache', 'data_0'), 'x');
    writeFileSync(join(from, 'smoke-result.json'), passed);
    expect(collectSmoke(from, report)).toEqual({ result: passed, stderr: '', left: false });
    expect(existsSync(from)).toBe(false);
    expect(readFileSync(join(report, 'smoke-result.json'), 'utf8')).toBe(passed);
  });
});
