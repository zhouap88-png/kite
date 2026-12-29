export function desktopLabels(platform: NodeJS.Platform) {
  const mac = platform === 'darwin';
  const windows = platform === 'win32';
  return {
    mac,
    windows,
    search: mac ? '⌘K' : 'Ctrl+K',
    paste: mac ? '⌘V' : 'Ctrl+V',
    send: mac ? '⌘+Enter' : 'Ctrl+Enter',
    fileManager: mac ? '访达' : windows ? '文件资源管理器' : '文件管理器',
    install: windows ? '下载 Windows 安装包' : '立即下载并更新',
    checkLocation: windows ? '通过 Windows 命令提示符（cmd.exe）' : mac ? '在这台 Mac 上' : '在本机',
  };
}

export const desktop = desktopLabels(window.relayApi?.platform ?? 'darwin');
