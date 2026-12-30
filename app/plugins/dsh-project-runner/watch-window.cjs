// Preloaded only in the package manager for Windows desktop projects without
// a first-frame callback. Follow this launch's descendants, never window titles.
const { spawn } = require('node:child_process');
const { join } = require('node:path');

if (process.platform === 'win32' && process.env.DSH_WINDOW_RUN_ID) {
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    Add-Type -Name Window -Namespace Runner -MemberDefinition @'
      [System.Runtime.InteropServices.DllImport("user32.dll")]
      public static extern bool IsIconic(System.IntPtr window);
'@
    $root = Get-Process -Id ${process.pid}
    while (!$root.HasExited) {
      $tree = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name |
        Group-Object -Property ParentProcessId -AsHashTable -AsString
      $queue = [Collections.Generic.Queue[int]]::new()
      $queue.Enqueue($root.Id)
      while ($queue.Count) {
        foreach ($child in $tree[[string]$queue.Dequeue()]) {
          if ($child.ProcessId -eq $PID) { continue }
          $queue.Enqueue($child.ProcessId)
          if ($child.Name -match '^(cmd|conhost|node|powershell|pwsh|cargo|rustc|msedgewebview2)\.exe$') { continue }
          $app = Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
          if (!$app) { continue }
          $window = $app.MainWindowHandle
          if ($window -ne 0 -and ![Runner.Window]::IsIconic($window) -and $app.Responding) {
            Write-Output 'visible'
            exit
          }
        }
      }
      Start-Sleep -Milliseconds 600
    }
  `;
  const watcher = spawn(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  watcher.on('error', () => {}); // A failed probe must never signal success.
  watcher.stdout.setEncoding('utf8');
  let output = '';
  watcher.stdout.on('data', chunk => { output += chunk; });
  watcher.stdout.on('end', () => {
    if (output.trim() === 'visible') console.log('[dsh-window-ready]', process.env.DSH_WINDOW_RUN_ID, '-');
  });
  watcher.unref();
  watcher.stdout.unref();
}
