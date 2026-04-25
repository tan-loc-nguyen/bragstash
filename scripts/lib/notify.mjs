import { execFile } from 'node:child_process';

const TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent('ToastText02')
$n = $t.GetElementsByTagName('text')
$n.Item(0).AppendChild($t.CreateTextNode($env:BRAGSTASH_NOTIFY_TITLE)) > $null
$n.Item(1).AppendChild($t.CreateTextNode($env:BRAGSTASH_NOTIFY_MESSAGE)) > $null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('bragstash').Show([Windows.UI.Notifications.ToastNotification]::new($t))
`;

// Text travels as arguments or environment variables, never spliced into a script.
export function notifyCommand(platform, title, message) {
  if (platform === 'darwin') {
    return {
      cmd: 'osascript',
      args: ['-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title (item 2 of argv)', '-e', 'end run', message, title],
    };
  }
  if (platform === 'win32') {
    return {
      cmd: 'powershell',
      args: ['-NoProfile', '-NonInteractive', '-Command', TOAST],
      env: { BRAGSTASH_NOTIFY_TITLE: title, BRAGSTASH_NOTIFY_MESSAGE: message },
    };
  }
  return { cmd: 'notify-send', args: [title, message] };
}

function defaultExec({ cmd, args, env }) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { env: { ...process.env, ...env }, timeout: 15000, windowsHide: true }, (err) => (err ? reject(err) : resolve()));
  });
}

// Best effort: a missing notifier or a failed toast must never fail the run.
export async function notify(title, message, { platform = process.platform, exec = defaultExec } = {}) {
  try {
    await exec(notifyCommand(platform, title, message));
  } catch { /* skipped silently */ }
}
