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
    projectCommandNotice: windows
      ? 'Windows 通过 cmd.exe 以当前用户权限执行项目检查和钩子。请先审阅脚本。'
      : mac
        ? '请先审阅项目检查和钩子。macOS 可限制部分内置命令的写入范围。'
        : '请先审阅项目检查和钩子，它们将以当前用户权限运行。',
    checkLocation: windows ? '通过 cmd.exe 以当前用户权限' : mac ? '在这台 Mac 上' : '在本机',
  };
}

export const desktop = desktopLabels(window.relayApi?.platform ?? 'darwin');
