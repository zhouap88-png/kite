import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface WorktreeInfo {
  worktreePath: string;
  branchName: string;
}

export class WorktreeManager {
  async isGitRepo(repoPath: string): Promise<boolean> {
    try {
      await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: repoPath });
      return true;
    } catch {
      return false;
    }
  }

  async getDefaultBranch(repoPath: string): Promise<string> {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: repoPath,
      });
      const branch = stdout.trim();
      return branch && branch !== 'HEAD' ? branch : 'main';
    } catch {
      return 'main';
    }
  }

  async ensureWorktree(
    repoPath: string,
    requirementId: string,
    slugTitle: string
  ): Promise<WorktreeInfo> {
    const safeId = requirementId.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const safeSlug = slugTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const branchName = safeSlug ? `req/${safeId}-${safeSlug}` : `req/${safeId}`;
    const worktreesRoot = path.join(repoPath, '.relay-worktrees');
    const worktreePath = path.join(worktreesRoot, safeId);

    if (fs.existsSync(worktreePath)) {
      return { worktreePath, branchName };
    }

    const isGit = await this.isGitRepo(repoPath);
    if (!isGit) {
      // Fallback for non-git folders: work directly in repoPath
      return { worktreePath: repoPath, branchName: 'local' };
    }

    if (!fs.existsSync(worktreesRoot)) {
      fs.mkdirSync(worktreesRoot, { recursive: true });
    }

    // Try creating a new branch; if it already exists, attach worktree to existing branch
    try {
      await execFileAsync('git', ['worktree', 'add', '-b', branchName, worktreePath], {
        cwd: repoPath,
      });
    } catch {
      await execFileAsync('git', ['worktree', 'add', worktreePath, branchName], {
        cwd: repoPath,
      });
    }

    return { worktreePath, branchName };
  }

  async getStatusSummary(workingDir: string): Promise<string> {
    try {
      const { stdout } = await execFileAsync('git', ['status', '--short'], { cwd: workingDir });
      return stdout.trim() || 'Working tree clean';
    } catch {
      return 'Not a git repository';
    }
  }

  async getDiff(workingDir: string): Promise<string> {
    if (!(await this.isGitRepo(workingDir))) {
      return '当前工作区不是 Git 仓库，无法生成代码变更 Diff。';
    }
    try {
      const [{ stdout: unstaged }, { stdout: staged }] = await Promise.all([
        execFileAsync('git', ['diff'], { cwd: workingDir, maxBuffer: 5 * 1024 * 1024 }),
        execFileAsync('git', ['diff', '--cached'], { cwd: workingDir, maxBuffer: 5 * 1024 * 1024 }),
      ]);
      const committed = await this.getCommittedBranchDiff(workingDir);
      const combined = [committed, staged.trim(), unstaged.trim()].filter(Boolean).join('\n\n');
      return combined || 'No uncommitted diff in current worktree.';
    } catch (err) {
      return `Unable to read git diff: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  // Commits made on a requirement branch since it forked from the branch checked out in the main worktree.
  private async getCommittedBranchDiff(workingDir: string): Promise<string> {
    try {
      const { stdout: list } = await execFileAsync('git', ['worktree', 'list', '--porcelain'], { cwd: workingDir });
      const mainBranch = /^branch refs\/heads\/(.+)$/m.exec(list.split('\n\n')[0])?.[1];
      const { stdout: current } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: workingDir });
      if (!mainBranch || current.trim() === mainBranch) return '';
      const { stdout: base } = await execFileAsync('git', ['merge-base', 'HEAD', mainBranch], { cwd: workingDir });
      const { stdout } = await execFileAsync('git', ['diff', base.trim(), 'HEAD'], {
        cwd: workingDir,
        maxBuffer: 5 * 1024 * 1024,
      });
      return stdout.trim();
    } catch {
      return '';
    }
  }

  async removeWorktree(repoPath: string, worktreePath: string): Promise<void> {
    if (!worktreePath || worktreePath === repoPath) return;
    if (!fs.existsSync(worktreePath)) return;
    await execFileAsync('git', ['worktree', 'remove', '--force', worktreePath], {
      cwd: repoPath,
    });
  }

  /**
   * Time-travel rollback: discards uncommitted modifications and untracked files
   * inside the isolated worktree so humans can let AI experiment safely.
   */
  async rollbackWorktree(workingDir: string): Promise<{ ok: boolean; message: string }> {
    const isGit = await this.isGitRepo(workingDir);
    if (!isGit) {
      return { ok: false, message: '当前目录不是 Git 仓库，无法执行回滚。' };
    }
    try {
      await execFileAsync('git', ['checkout', '--', '.'], { cwd: workingDir });
      await execFileAsync('git', ['clean', '-fd'], { cwd: workingDir });
      return { ok: true, message: '已回滚当前工作区的所有未提交改动。' };
    } catch (err) {
      return {
        ok: false,
        message: `回滚失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  /**
   * Captures a real Git HEAD SHA (committing WIP if dirty) before an Agent run
   * so we can time-travel restore to this exact point.
   */
  async captureCheckpoint(workingDir: string): Promise<string | null> {
    const isGit = await this.isGitRepo(workingDir);
    if (!isGit) return null;
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: workingDir,
      });
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  async restoreToCommit(
    workingDir: string,
    commitSha: string
  ): Promise<{ ok: boolean; message: string }> {
    const isGit = await this.isGitRepo(workingDir);
    if (!isGit) return { ok: false, message: '当前目录不是 Git 仓库' };
    try {
      await execFileAsync('git', ['reset', '--hard', commitSha], { cwd: workingDir });
      await execFileAsync('git', ['clean', '-fd'], { cwd: workingDir });
      return { ok: true, message: `已精确回退到快照 ${commitSha}` };
    } catch (err) {
      return {
        ok: false,
        message: `快照回退失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async createPullRequest(
    workingDir: string,
    title: string,
    body: string
  ): Promise<{ ok: boolean; prUrl?: string; message: string }> {
    const isGit = await this.isGitRepo(workingDir);
    if (!isGit) return { ok: false, message: '当前目录不是 Git 仓库' };

    let remoteUrl = '';
    try {
      const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], {
        cwd: workingDir,
      });
      remoteUrl = stdout.trim();
    } catch {
      return { ok: false, message: '当前仓库未配置 origin 远程地址，可直接使用「本地合并主分支」。' };
    }

    const isGitHub = /github\.com/i.test(remoteUrl);
    if (isGitHub) {
      try {
        await execFileAsync('git', ['push', '-u', 'origin', 'HEAD'], { cwd: workingDir });
        const { stdout } = await execFileAsync(
          'gh',
          ['pr', 'create', '--title', title, '--body', body],
          { cwd: workingDir }
        );
        const prUrl = stdout.trim().split('\n').pop()?.trim();
        return { ok: true, prUrl, message: prUrl ? `已创建 GitHub PR：${prUrl}` : 'PR 创建成功' };
      } catch (err) {
        const stderr = (err as { stderr?: string } | null)?.stderr?.trim();
        const raw = stderr || (err instanceof Error ? err.message : String(err));
        const urlInErr = raw.match(/https?:\/\/github\.com\/[^\s]+/);
        if (/already exists/i.test(raw) && urlInErr) {
          return {
            ok: true,
            prUrl: urlInErr[0],
            message: `该分支已存在 PR：${urlInErr[0]}`,
          };
        }
        return {
          ok: false,
          message: `创建 GitHub PR 失败：${raw.slice(0, 260)}`,
        };
      }
    }

    // Non-GitHub (GitLab / self-hosted): try glab first, then zero-dependency GitLab push option
    try {
      const { stdout } = await execFileAsync(
        'glab',
        ['mr', 'create', '--title', title, '--description', body, '--yes'],
        { cwd: workingDir }
      );
      const prUrl = stdout.trim().split('\n').find((l) => l.startsWith('http'));
      return { ok: true, prUrl, message: prUrl ? `已创建 MR：${prUrl}` : 'MR 创建成功' };
    } catch {
      try {
        const safeTitle = title.replace(/\r?\n/g, ' ').slice(0, 180);
        const safeDesc = body.replace(/\r?\n/g, ' ').slice(0, 400);
        const { stdout, stderr } = await execFileAsync(
          'git',
          [
            'push',
            '-u',
            'origin',
            'HEAD',
            '-o',
            'merge_request.create',
            '-o',
            `merge_request.title=${safeTitle}`,
            ...(safeDesc ? ['-o', `merge_request.description=${safeDesc}`] : []),
          ],
          { cwd: workingDir }
        );
        const combined = `${stdout}\n${stderr}`;
        const urlMatch = combined.match(/https?:\/\/[^\s]+merge_requests\/\d+/);
        const prUrl = urlMatch?.[0];
        return {
          ok: true,
          prUrl,
          message: prUrl
            ? `已通过 git push 自动创建 GitLab MR（无需 glab）：${prUrl}`
            : '已推送分支至 origin（若分支有新提交，GitLab 已自动创建 MR）',
        };
      } catch (err) {
        return {
          ok: false,
          message: `推送并创建 GitLab MR 失败：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
  }

  async mergeBranchToDefault(
    repoPath: string,
    branchName: string,
    defaultBranch: string
  ): Promise<{ ok: boolean; message: string }> {
    const isGit = await this.isGitRepo(repoPath);
    if (!isGit) return { ok: false, message: '主仓库不是有效的 Git 目录' };
    try {
      const { stdout: statusOut } = await execFileAsync('git', ['status', '--porcelain'], {
        cwd: repoPath,
      });
      if (statusOut.trim()) {
        return {
          ok: false,
          message: '主工作区存在未提交改动，请先提交或暂存主分支变更后再合并。',
        };
      }
      await execFileAsync('git', ['checkout', defaultBranch], { cwd: repoPath });
      const { stdout } = await execFileAsync(
        'git',
        ['merge', '--no-ff', branchName, '-m', `merge: ${branchName}`],
        { cwd: repoPath }
      );
      const summary = stdout.trim().split('\n')[0] || `已合并 ${branchName} 到 ${defaultBranch}`;
      return { ok: true, message: `已将 ${branchName} 合并回 ${defaultBranch}（${summary}）` };
    } catch (err) {
      return {
        ok: false,
        message: `本地合并失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async fetchPrComments(
    workingDir: string
  ): Promise<{ ok: boolean; comments: Array<{ author: string; body: string }>; message: string }> {
    try {
      const { stdout } = await execFileAsync('gh', ['pr', 'view', '--json', 'comments'], {
        cwd: workingDir,
      });
      const parsed = JSON.parse(stdout) as {
        comments?: Array<{ author?: { login?: string }; body?: string }>;
      };
      const comments = (parsed.comments ?? [])
        .filter((c) => c.body?.trim())
        .map((c) => ({ author: c.author?.login ?? 'reviewer', body: c.body!.trim() }));
      return { ok: true, comments, message: `已拉取 ${comments.length} 条 PR 评审评论` };
    } catch (err) {
      return {
        ok: false,
        comments: [],
        message: `拉取 PR 评论失败（需已关联 gh PR）：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}

export function resolveSafePath(rootDir: string, relativeOrAbsPath: string): string {
  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.isAbsolute(relativeOrAbsPath)
    ? path.resolve(relativeOrAbsPath)
    : path.resolve(resolvedRoot, relativeOrAbsPath);
  if (!isWithin(resolvedRoot, candidate) || !isWithin(realpathOfExisting(resolvedRoot), realpathOfExisting(candidate))) {
    throw new Error(`Path escapes worktree sandbox: ${relativeOrAbsPath}`);
  }
  return candidate;
}

// `.git` stays read-only for agents: a written hook or config would run code on the human's next git command.
export function isProtectedWritePath(rootDir: string, absPath: string): boolean {
  return path
    .relative(path.resolve(rootDir), absPath)
    .split(path.sep)
    .some((segment) => segment.toLowerCase() === '.git');
}

function isWithin(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${path.sep}`);
}

// Resolves symlinks on the longest existing prefix so not-yet-created files can still be checked.
function realpathOfExisting(target: string): string {
  let existing = target;
  const pending: string[] = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) return target;
    pending.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(fs.realpathSync(existing), ...pending);
}
