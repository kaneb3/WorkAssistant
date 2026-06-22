import { execFile } from 'node:child_process'
import fs from 'node:fs'

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
  $ol = New-Object -ComObject Outlook.Application
} catch {
  Write-Output '{"error":"Could not connect to Outlook. Make sure classic Outlook is running."}'
  exit 0
}
try {
  $explorer = $ol.ActiveExplorer()
  if ($null -eq $explorer) {
    Write-Output '{"error":"No Outlook window is open."}'
    exit 0
  }
  $sel = $explorer.Selection
  $paths = @()
  foreach ($item in $sel) {
    if ($item.MessageClass -like 'IPM.Note*') {
      $p = Join-Path $env:TEMP ("wa_import_" + [guid]::NewGuid().ToString() + ".msg")
      $item.SaveAs($p, 3)
      $paths += $p
    }
  }
  $result = @{ paths = $paths } | ConvertTo-Json -Compress
  Write-Output $result
} catch {
  $msg = $_.Exception.Message -replace '"', "'"
  Write-Output ('{"error":"' + $msg + '"}')
}
`

const PS_MEETINGS_SCRIPT = `
$ErrorActionPreference = 'Stop'
function ToStr($value) {
  if ($null -eq $value) { return '' }
  return [string]$value
}
try {
  $ol = New-Object -ComObject Outlook.Application
} catch {
  Write-Output '{"error":"Could not connect to Outlook. Make sure classic Outlook is running."}'
  exit 0
}
try {
  $explorer = $ol.ActiveExplorer()
  if ($null -eq $explorer) {
    Write-Output '{"error":"No Outlook window is open."}'
    exit 0
  }
  $sel = $explorer.Selection
  $items = @()
  foreach ($item in $sel) {
    if ($item.MessageClass -like 'IPM.Appointment*') {
      $items += @{
        subject = ToStr $item.Subject
        organizer = ToStr $item.Organizer
        start_at = if ($item.Start) { [DateTime]$item.Start | Get-Date -Format o } else { '' }
        end_at = if ($item.End) { [DateTime]$item.End | Get-Date -Format o } else { '' }
        location = ToStr $item.Location
        body = ToStr $item.Body
      }
    }
  }
  $result = @{ items = $items } | ConvertTo-Json -Compress -Depth 4
  Write-Output $result
} catch {
  $msg = $_.Exception.Message -replace '"', "'"
  Write-Output ('{"error":"' + $msg + '"}')
}
`

export interface OutlookSelectionResult {
  paths: string[]
  error?: string
}

export interface OutlookMeetingSelectionResult {
  items: { subject: string; organizer: string; start_at: string; end_at: string; location: string; body: string }[]
  error?: string
}

export function getSelectedOutlookEmails(): Promise<OutlookSelectionResult> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
      { timeout: 30000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve({ paths: [], error: `PowerShell failed: ${err.message}` })
          return
        }
        try {
          const jsonLine = stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.startsWith('{'))
            .pop()
          if (!jsonLine) {
            resolve({ paths: [], error: 'No response from Outlook.' })
            return
          }
          const parsed = JSON.parse(jsonLine)
          if (parsed.error) {
            resolve({ paths: [], error: parsed.error })
            return
          }
          let paths: string[] = []
          if (Array.isArray(parsed.paths)) paths = parsed.paths
          else if (typeof parsed.paths === 'string' && parsed.paths) paths = [parsed.paths]
          resolve({ paths: paths.filter((p) => fs.existsSync(p)) })
        } catch (e) {
          resolve({ paths: [], error: `Could not parse Outlook response: ${String(e)}` })
        }
      }
    )
  })
}

export function getSelectedOutlookMeetings(): Promise<OutlookMeetingSelectionResult> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_MEETINGS_SCRIPT],
      { timeout: 30000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve({ items: [], error: `PowerShell failed: ${err.message}` })
          return
        }
        try {
          const jsonLine = stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.startsWith('{'))
            .pop()
          if (!jsonLine) {
            resolve({ items: [], error: 'No response from Outlook.' })
            return
          }
          const parsed = JSON.parse(jsonLine)
          if (parsed.error) {
            resolve({ items: [], error: parsed.error })
            return
          }
          const items: unknown[] = Array.isArray(parsed.items) ? parsed.items : []
          resolve({
            items: items
              .filter((item: any) => item?.start_at && item?.end_at)
              .map((item: any) => ({
                subject: String(item.subject ?? ''),
                organizer: String(item.organizer ?? ''),
                start_at: String(item.start_at),
                end_at: String(item.end_at),
                location: String(item.location ?? ''),
                body: String(item.body ?? '')
              }))
          })
        } catch (e) {
          resolve({ items: [], error: `Could not parse Outlook response: ${String(e)}` })
        }
      }
    )
  })
}

export function cleanupTempFiles(paths: string[]): void {
  for (const p of paths) {
    try {
      fs.unlinkSync(p)
    } catch {
      // best effort
    }
  }
}
