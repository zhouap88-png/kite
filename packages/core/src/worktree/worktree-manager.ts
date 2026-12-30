import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildAugmentedCliPath } from '../runtime/acp-runtime.js';
import type { MergePreflightResult } from '../types.js';

const execFileAsync = promisify(execFile);

const legacyPreview = /(?:^|\/)\.kite\/screenshots\/page-\d+\.png$/i;
const legacyTrace = /(?:^|\/)\.kite\/traces\/[^/]+\.jsonl$/i;

// Include staged additions and edits even if a user has since ignored the folder.
// Deletion of a previously committed file must remain possible.
async function pendingPrivateFile(cwd: string): Promise<string | undefined> {
  const { stdout } = await execFileAsync('git', [
    '--no-optional-locks', 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all',
    '--', ':(top,icase,glob)**/.kite/screenshots/page-*.png', ':(top,icase,glob)**/.kite/traces/*.jsonl',
  ], { cwd });
  for (const row of stdout.split('\0')) {
    if (row.slice(0, 2) === ' D' || row.slice(0, 2) === 'D ') continue;
    const file = row.slice(3);
    if (legacyPreview.test(file)) {
      return '发现旧版预览截图 .kite/screenshots/page-*.png，已暂停自动提交。请检查暂存区和工作区，将截图移出项目，或确认内容后手动提交。';
    }
    if (legacyTrace.test(file)) {
      return '发现旧版运行记录 .kite/traces/*.jsonl，可能包含项目内容，已暂停自动提交。请检查暂存区和工作区，将记录移出项目后重试。';
    }
  }
}

async function stageTaskEdits(cwd: string): Promise<void> {
  const before = await pendingPrivateFile(cwd);
  if (before) throw new Error(before);
  await execFileAsync('git', ['add', '-A'], { cwd });
  // An older client could have finished writing the file during staging.
  const after = await pendingPrivateFile(cwd);
  if (after) throw new Error(after);
}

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

  async getRemoteUrl(repoPath: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], { cwd: repoPath });
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  requirementBranchName(requirementId: string, slugTitle: string): string {
    const safeId = requirementId.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const safeSlug = slugTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    return safeSlug ? `req/${safeId}-${safeSlug}` : `req/${safeId}`;
  }

  async ensureWorktree(
    repoPath: string,
    requirementId: string,
    slugTitle: string,
    opts: { branchName?: string; startPoint?: string } = {}
  ): Promise<WorktreeInfo> {
    const safeId = requirementId.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const branchName = opts.branchName ?? this.requirementBranchName(requirementId, slugTitle);
    const worktreesRoot = path.join(repoPath, '.relay-worktrees');
    const worktreePath = path.join(worktreesRoot, safeId);

    if (fs.existsSync(worktreePath)) {
      await this.excludeFromStatus(repoPath, '.kite/traces/');
      if (opts.startPoint) await this.fastForwardTo(worktreePath, opts.startPoint);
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
    await this.excludeFromStatus(repoPath, '.relay-worktrees/');
    await this.excludeFromStatus(repoPath, '.kite/traces/');
    await execFileAsync('git', ['worktree', 'prune'], { cwd: repoPath }).catch(() => {});

    // Try creating a new branch; if it already exists, attach worktree to existing branch
    try {
      await execFileAsync(
        'git',
        ['worktree', 'add', '-b', branchName, worktreePath, ...(opts.startPoint ? [opts.startPoint] : [])],
        { cwd: repoPath }
      );
    } catch {
      await execFileAsync('git', ['worktree', 'add', worktreePath, branchName], {
        cwd: repoPath,
      });
      if (opts.startPoint) await this.fastForwardTo(worktreePath, opts.startPoint);
    }

    return { worktreePath, branchName };
  }

  /**
   * Creates an isolated Git worktree branched from `sourceWorkDir`'s HEAD (or `repoPath` HEAD),
   * copying any uncommitted modified, added, deleted, or untracked working-tree changes into the
   * new worktree while leaving `sourceWorkDir` completely untouched (Antigravity Fork semantics).
   */
  async forkWorktree(
    repoPath: string,
    newRequirementId: string,
    slugTitle: string,
    sourceWorkDir?: string | null
  ): Promise<WorktreeInfo & { copiedDirtyFiles: number }> {
    const isGit = await this.isGitRepo(repoPath);
    if (!isGit) {
      return { worktreePath: repoPath, branchName: 'local', copiedDirtyFiles: 0 };
    }

    const effectiveSource =
      sourceWorkDir && fs.existsSync(sourceWorkDir) && (await this.isGitRepo(sourceWorkDir))
        ? sourceWorkDir
        : repoPath;

    let startPoint = 'HEAD';
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: effectiveSource });
      if (stdout.trim()) startPoint = stdout.trim();
    } catch {
      startPoint = 'HEAD';
    }

    const info = await this.ensureWorktree(repoPath, newRequirementId, slugTitle, { startPoint });

    let copiedDirtyFiles = 0;
    if (path.resolve(effectiveSource) !== path.resolve(info.worktreePath)) {
      try {
        const { stdout: statusOut } = await execFileAsync(
          'git',
          ['status', '--porcelain', '-z', '-uall'],
          { cwd: effectiveSource, maxBuffer: 8 * 1024 * 1024 }
        );
        const tokens = statusOut.split('\0');
        const isIgnoredInternal = (relPath: string): boolean => {
          const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
          return (
            !norm ||
            norm === '.git' ||
            norm.startsWith('.git/') ||
            norm.startsWith('node_modules/') ||
            norm.startsWith('.relay-worktrees/') ||
            norm.startsWith('.kite/traces/') ||
            legacyPreview.test(norm) ||
            legacyTrace.test(norm)
          );
        };

        for (let i = 0; i < tokens.length; i++) {
          const entry = tokens[i];
          if (!entry || entry.length < 4) continue;
          const xy = entry.slice(0, 2);
          const relPath = entry.slice(3);
          const isRenameOrCopy = xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C';
          const origRelPath = isRenameOrCopy && i + 1 < tokens.length ? tokens[++i] : null;

          if (origRelPath && (xy[0] === 'R' || xy[1] === 'R') && !isIgnoredInternal(origRelPath)) {
            const origSrc = path.resolve(effectiveSource, origRelPath);
            const origDst = path.resolve(info.worktreePath, origRelPath);
            if (!fs.existsSync(origSrc) && fs.existsSync(origDst)) {
              fs.rmSync(origDst, { force: true });
            }
          }

          if (isIgnoredInternal(relPath)) continue;
          const srcFull = path.resolve(effectiveSource, relPath);
          const dstFull = path.resolve(info.worktreePath, relPath);
          // Guard against path traversal outside worktree
          if (
            !dstFull.startsWith(path.resolve(info.worktreePath) + path.sep)
          ) {
            continue;
          }

          if (fs.existsSync(srcFull)) {
            const stat = fs.lstatSync(srcFull);
            if (stat.isFile()) {
              fs.mkdirSync(path.dirname(dstFull), { recursive: true });
              fs.copyFileSync(srcFull, dstFull);
              copiedDirtyFiles += 1;
            } else if (stat.isSymbolicLink()) {
              const linkTarget = fs.readlinkSync(srcFull);
              fs.mkdirSync(path.dirname(dstFull), { recursive: true });
              fs.rmSync(dstFull, { force: true });
              fs.symlinkSync(linkTarget, dstFull);
              copiedDirtyFiles += 1;
            }
          } else if (fs.existsSync(dstFull)) {
            fs.rmSync(dstFull, { force: true });
            copiedDirtyFiles += 1;
          }
        }
      } catch {
        // Best-effort dirty working tree sync; base commit is already guaranteed by git worktree add
      }
    }

    return { ...info, copiedDirtyFiles };
  }

  /**
   * Builds the worktree a dispatched task runs in. The requirement branch on the remote wins, so a second
   * person continues the first person's work; otherwise it starts from the sender's pushed baseline.
   * Throws with a human-readable reason on failure.
   */
  async prepareDispatchWorktree(input: {
    repoPath: string;
    requirementId: string;
    title: string;
    baseBranch: string;
    baseCommit?: string | null;
    requirementBranch?: string | null;
  }): Promise<WorktreeInfo & { headCommit: string; continuedFromRemote: boolean }> {
    const { repoPath, requirementId, title, baseBranch, baseCommit, requirementBranch } = input;
    if (!(await this.isGitRepo(repoPath))) throw new Error(`${repoPath} 不是 Git 仓库`);
    const hasOrigin = (await this.getRemoteUrl(repoPath)) !== null;
    if (hasOrigin) {
      try {
        await execFileAsync('git', ['fetch', '--quiet', 'origin'], { cwd: repoPath });
      } catch (err) {
        throw new Error(`拉取远程仓库失败：${gitErrorText(err)}`);
      }
    }

    const branchName =
      requirementBranch ??
      (baseBranch.startsWith('req/') ? baseBranch : this.requirementBranchName(requirementId, title));
    const remoteReqBranch = hasOrigin && (await this.refExists(repoPath, `refs/remotes/origin/${branchName}`));
    let startPoint: string;
    if (remoteReqBranch) {
      startPoint = `origin/${branchName}`;
    } else if (baseCommit) {
      if (!(await this.refExists(repoPath, `${baseCommit}^{commit}`))) {
        throw new Error(`拉取后仍找不到基线提交 ${baseCommit}，请确认发起方已推送 ${baseBranch}`);
      }
      startPoint = baseCommit;
    } else if (hasOrigin && (await this.refExists(repoPath, `refs/remotes/origin/${baseBranch}`))) {
      startPoint = `origin/${baseBranch}`;
    } else {
      startPoint = (await this.refExists(repoPath, baseBranch)) ? baseBranch : 'HEAD';
    }

    const info = await this.ensureWorktree(repoPath, requirementId, title, { branchName, startPoint });
    if (remoteReqBranch) {
      await execFileAsync('git', ['branch', '--set-upstream-to', `origin/${branchName}`], {
        cwd: info.worktreePath,
      }).catch(() => {});
    }
    const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: info.worktreePath });
    return { ...info, headCommit: stdout.trim(), continuedFromRemote: remoteReqBranch };
  }

  /** Commits everything in the requirement worktree and pushes it; the remote branch must end up equal to local HEAD. */
  async commitAndPush(
    worktreePath: string,
    branchName: string,
    message: string
  ): Promise<{ ok: true; headCommit: string; committed: boolean } | { ok: false; reason: string }> {
    if ((await this.getRemoteUrl(worktreePath)) === null) {
      return { ok: false, reason: '仓库没有配置 origin 远程，无法推送需求分支' };
    }
    let committed = false;
    try {
      const { stdout: status } = await execFileAsync('git', ['status', '--porcelain'], { cwd: worktreePath });
      if (status.trim()) {
        await stageTaskEdits(worktreePath);
        await execFileAsync('git', ['commit', '--quiet', '-m', message], { cwd: worktreePath });
        committed = true;
      }
    } catch (err) {
      return { ok: false, reason: `提交本机改动失败：${gitErrorText(err)}` };
    }
    try {
      await execFileAsync('git', ['push', '--quiet', '-u', 'origin', `HEAD:refs/heads/${branchName}`], {
        cwd: worktreePath,
        timeout: 5 * 60_000,
      });
    } catch (err) {
      return { ok: false, reason: `推送 ${branchName} 失败：${gitErrorText(err)}` };
    }
    const { stdout: head } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: worktreePath });
    const remoteHead = await this.lsRemoteHead(worktreePath, branchName);
    if (remoteHead !== head.trim()) {
      return { ok: false, reason: `推送后远程 ${branchName} 是 ${remoteHead ?? '（不存在）'}，与本机 ${head.trim()} 不一致` };
    }
    return { ok: true, headCommit: head.trim(), committed };
  }

  /** Summarises the requirement branch on this machine; the diff is against where the branch forked from the default branch. */
  async collectBranchReport(
    worktreePath: string,
    branchName: string,
    defaultBranch: string,
    maxDiffBytes = 200_000
  ): Promise<{
    baseCommit: string | null;
    localHead: string | null;
    remoteHead: string | null;
    unpushedCount: number;
    dirtyCount: number;
    merged: boolean;
    diffStat: string;
    diff: string;
  }> {
    const git = async (args: string[]): Promise<string | null> => {
      try {
        const { stdout } = await execFileAsync('git', args, { cwd: worktreePath, maxBuffer: 20 * 1024 * 1024 });
        return stdout;
      } catch {
        return null;
      }
    };
    await git(['fetch', '--quiet', 'origin']);
    const localHead = (await git(['rev-parse', 'HEAD']))?.trim() || null;
    const remoteHead = (await git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branchName}`]))?.trim() || null;
    const defaultRef = (await git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${defaultBranch}`]))
      ? `origin/${defaultBranch}`
      : defaultBranch;
    const baseCommit = (await git(['merge-base', 'HEAD', defaultRef]))?.trim() || null;
    const porcelain = (await git(['status', '--porcelain'])) ?? '';
    const untracked = porcelain
      .split('\n')
      .filter((l) => l.startsWith('??'))
      .map((l) => l.slice(3));
    const dirtyCount = porcelain.split('\n').filter((l) => l.trim()).length;
    const unpushedCount = remoteHead
      ? Number((await git(['rev-list', '--count', `${remoteHead}..HEAD`]))?.trim() ?? 0) || 0
      : Number((await git(['rev-list', '--count', baseCommit ? `${baseCommit}..HEAD` : 'HEAD']))?.trim() ?? 0) || 0;
    const merged =
      remoteHead !== null &&
      defaultRef.startsWith('origin/') &&
      (await git(['merge-base', '--is-ancestor', remoteHead, defaultRef])) !== null &&
      remoteHead !== baseCommit;
    let diffStat = baseCommit ? ((await git(['diff', '--stat', baseCommit])) ?? '').trim() : '';
    let diff = baseCommit ? ((await git(['diff', baseCommit])) ?? '') : '';
    if (untracked.length > 0) {
      const note = `未跟踪的新文件（未计入 diff）：\n${untracked.map((f) => `  ${f}`).join('\n')}`;
      diffStat = [diffStat, note].filter(Boolean).join('\n');
    }
    if (Buffer.byteLength(diff) > maxDiffBytes) {
      diff = `${Buffer.from(diff).subarray(0, maxDiffBytes).toString('utf-8')}\n… diff 超过 ${Math.round(maxDiffBytes / 1000)}KB，已截断`;
    }
    return { baseCommit, localHead, remoteHead, unpushedCount, dirtyCount, merged, diffStat, diff };
  }

  /**
   * Hub-side read-only copy of a remote repo: one bare clone per remote, one detached worktree per requirement.
   * Nothing here is ever committed or pushed.
   */
  async ensureReadOnlyMirror(input: {
    mirrorsRoot: string;
    remoteUrl: string;
    mirrorKey: string;
    checkoutKey: string;
    refs: string[];
  }): Promise<{ path: string; ref: string; commit: string }> {
    const safe = (s: string) => s.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const gitDir = path.join(input.mirrorsRoot, `${safe(input.mirrorKey)}.git`);
    const wtPath = path.join(input.mirrorsRoot, `${safe(input.mirrorKey)}.trees`, safe(input.checkoutKey));
    fs.mkdirSync(input.mirrorsRoot, { recursive: true });
    try {
      if (!fs.existsSync(gitDir)) {
        await execFileAsync('git', ['clone', '--quiet', '--bare', input.remoteUrl, gitDir], { timeout: 10 * 60_000 });
      }
      await execFileAsync(
        'git',
        ['--git-dir', gitDir, 'fetch', '--quiet', '--prune', 'origin', '+refs/heads/*:refs/heads/*'],
        { timeout: 5 * 60_000 }
      );
    } catch (err) {
      throw new Error(`Hub 拉取只读镜像失败：${gitErrorText(err)}`);
    }
    let ref: string | null = null;
    for (const candidate of input.refs) {
      try {
        await execFileAsync('git', ['--git-dir', gitDir, 'rev-parse', '--verify', '--quiet', `refs/heads/${candidate}^{commit}`]);
        ref = candidate;
        break;
      } catch {
        // try next
      }
    }
    if (!ref) throw new Error(`远程仓库没有这些分支：${input.refs.join(', ')}`);
    const { stdout } = await execFileAsync('git', ['--git-dir', gitDir, 'rev-parse', `refs/heads/${ref}`]);
    const commit = stdout.trim();
    if (!fs.existsSync(wtPath)) {
      await execFileAsync('git', ['--git-dir', gitDir, 'worktree', 'prune']).catch(() => {});
      await execFileAsync('git', ['--git-dir', gitDir, 'worktree', 'add', '--quiet', '--detach', wtPath, commit]);
    } else {
      await execFileAsync('git', ['checkout', '--quiet', '--detach', '--force', commit], { cwd: wtPath });
      await execFileAsync('git', ['clean', '-fdq'], { cwd: wtPath });
    }
    return { path: wtPath, ref, commit };
  }

  private async lsRemoteHead(repoPath: string, branchName: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync('git', ['ls-remote', 'origin', `refs/heads/${branchName}`], {
        cwd: repoPath,
      });
      return stdout.split(/\s+/)[0]?.trim() || null;
    } catch {
      return null;
    }
  }

  async checkBranchPushed(
    repoPath: string,
    branch: string
  ): Promise<{ pushed: boolean; commit: string | null; reason?: string }> {
    let commit: string;
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--verify', `${branch}^{commit}`], {
        cwd: repoPath,
      });
      commit = stdout.trim();
    } catch {
      return { pushed: false, commit: null, reason: `本机没有分支 ${branch}` };
    }
    if ((await this.getRemoteUrl(repoPath)) === null) {
      return { pushed: false, commit, reason: '仓库没有配置 origin 远程，同事无法拿到代码' };
    }
    try {
      await execFileAsync(
        'git',
        ['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`],
        { cwd: repoPath }
      );
    } catch {
      return { pushed: false, commit, reason: `远程还没有分支 ${branch}，请先推送` };
    }
    try {
      await execFileAsync('git', ['merge-base', '--is-ancestor', commit, `origin/${branch}`], {
        cwd: repoPath,
      });
      return { pushed: true, commit };
    } catch {
      const { stdout } = await execFileAsync(
        'git',
        ['rev-list', '--count', `origin/${branch}..${commit}`],
        { cwd: repoPath }
      ).catch(() => ({ stdout: '?' }));
      return { pushed: false, commit, reason: `本机 ${branch} 有 ${stdout.trim()} 个提交还没推送` };
    }
  }

  private async refExists(repoPath: string, ref: string): Promise<boolean> {
    try {
      await execFileAsync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: repoPath });
      return true;
    } catch {
      return false;
    }
  }

  private async fastForwardTo(worktreePath: string, startPoint: string): Promise<void> {
    // Keeps local work: a diverged branch is left as-is and the caller reports the actual HEAD.
    await execFileAsync('git', ['merge', '--ff-only', '--quiet', startPoint], { cwd: worktreePath }).catch(
      () => {}
    );
  }

  private async excludeFromStatus(repoPath: string, pattern: string): Promise<void> {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--git-path', 'info/exclude'], {
        cwd: repoPath,
      });
      const excludePath = path.resolve(repoPath, stdout.trim());
      const current = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf-8') : '';
      if (current.split(/\r?\n/).includes(pattern)) return;
      fs.mkdirSync(path.dirname(excludePath), { recursive: true });
      fs.appendFileSync(excludePath, `${current && !current.endsWith('\n') ? '\n' : ''}${pattern}\n`);
    } catch {
      // best effort
    }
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
      const mergeBase = await this.getRequirementMergeBase(workingDir);
      let trackedDiff = '';
      if (mergeBase) {
        const { stdout } = await execFileAsync('git', ['diff', mergeBase], {
          cwd: workingDir,
          maxBuffer: 5 * 1024 * 1024,
        });
        trackedDiff = stdout.trim();
      } else {
        const [{ stdout: unstaged }, { stdout: staged }] = await Promise.all([
          execFileAsync('git', ['diff'], { cwd: workingDir, maxBuffer: 5 * 1024 * 1024 }),
          execFileAsync('git', ['diff', '--cached'], { cwd: workingDir, maxBuffer: 5 * 1024 * 1024 }),
        ]);
        trackedDiff = [staged.trim(), unstaged.trim()].filter(Boolean).join('\n\n');
      }
      const untrackedDiff = await this.getUntrackedFilesDiff(workingDir);
      const combined = [trackedDiff, untrackedDiff].filter(Boolean).join('\n\n');
      return combined || 'No uncommitted diff in current worktree.';
    } catch (err) {
      return `Unable to read git diff: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  private async getRequirementMergeBase(workingDir: string): Promise<string | null> {
    try {
      const { stdout: list } = await execFileAsync('git', ['worktree', 'list', '--porcelain'], {
        cwd: workingDir,
      });
      const mainBranch = /^branch refs\/heads\/(.+)$/m.exec(list.split('\n\n')[0])?.[1];
      const { stdout: current } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: workingDir,
      });
      if (!mainBranch || current.trim() === mainBranch) return null;
      const { stdout: base } = await execFileAsync('git', ['merge-base', 'HEAD', mainBranch], {
        cwd: workingDir,
      });
      return base.trim() || null;
    } catch {
      return null;
    }
  }

  private async getUntrackedFilesDiff(workingDir: string): Promise<string> {
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['ls-files', '--others', '--exclude-standard'],
        { cwd: workingDir }
      );
      const relFiles = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('.kite/traces/') && !s.startsWith('.relay-worktrees/'))
        .slice(0, 20);

      const chunks: string[] = [];
      for (const rel of relFiles) {
        try {
          const abs = resolveSafePath(workingDir, rel);
          const stat = fs.statSync(abs);
          if (!stat.isFile() || stat.size > 32 * 1024) continue;
          const raw = fs.readFileSync(abs);
          if (raw.includes(0)) continue; // skip binary
          const text = raw.toString('utf-8');
          const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
          const body = text.length === 0 ? '' : lines.map((l) => `+${l}`).join('\n');
          const count = text.length === 0 ? 0 : lines.length;
          chunks.push(
            [
              `diff --git a/${rel} b/${rel}`,
              'new file mode 100644',
              '--- /dev/null',
              `+++ b/${rel}`,
              `@@ -0,0 +1,${count} @@`,
              ...(body ? [body] : []),
            ].join('\n')
          );
        } catch {
          // skip unreadable untracked file
        }
      }
      return chunks.join('\n');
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
   * Discards modifications to a single file inside `workingDir` without affecting sibling files.
   */
  async discardFileChanges(
    workingDir: string,
    filePath: string
  ): Promise<{ ok: boolean; message: string }> {
    if (!(await this.isGitRepo(workingDir))) {
      return { ok: false, message: '当前目录不是 Git 仓库，无法回滚文件。' };
    }
    try {
      const absTarget = resolveSafePath(workingDir, filePath);
      if (isProtectedWritePath(workingDir, absTarget)) {
        return { ok: false, message: '禁止操作受保护的 .git 路径' };
      }
      const relPath = path.relative(path.resolve(workingDir), absTarget);
      if (!relPath || relPath.startsWith('..')) {
        return { ok: false, message: `非法相对路径: ${filePath}` };
      }

      let trackedInHead = false;
      try {
        await execFileAsync('git', ['ls-files', '--error-unmatch', '--', relPath], {
          cwd: workingDir,
        });
        trackedInHead = true;
      } catch {
        trackedInHead = false;
      }

      if (!trackedInHead) {
        if (fs.existsSync(absTarget)) {
          fs.rmSync(absTarget, { force: true });
        }
        return { ok: true, message: `已移除未跟踪新文件 ${relPath}` };
      }

      const { stdout: statusOut } = await execFileAsync(
        'git',
        ['status', '--porcelain', '--', relPath],
        { cwd: workingDir }
      );
      if (statusOut.trim()) {
        await execFileAsync('git', ['checkout', 'HEAD', '--', relPath], { cwd: workingDir });
        return { ok: true, message: `已回滚文件 ${relPath} 的未提交改动` };
      }

      const mergeBase = await this.getRequirementMergeBase(workingDir);
      if (mergeBase) {
        try {
          await execFileAsync('git', ['cat-file', '-e', `${mergeBase}:${relPath}`], {
            cwd: workingDir,
          });
          await execFileAsync('git', ['checkout', mergeBase, '--', relPath], { cwd: workingDir });
          return { ok: true, message: `已将 ${relPath} 恢复至分支基线版本` };
        } catch {
          await execFileAsync('git', ['rm', '-f', '--', relPath], { cwd: workingDir });
          return { ok: true, message: `已移除本分支新增文件 ${relPath}` };
        }
      }

      return { ok: true, message: `文件 ${relPath} 无需回滚` };
    } catch (err) {
      return {
        ok: false,
        message: `单文件回滚失败：${err instanceof Error ? err.message : String(err)}`,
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

  /** Read Git's own checkout registration before relying on the task's stored path. */
  private async inspectTaskCheckout(
    repoPath: string,
    worktreePath: string,
    branchName: string
  ): Promise<{ ok: true; uncommittedFiles: number } | { ok: false; message: string }> {
    try {
      const { stdout: listing } = await execFileAsync(
        'git', ['worktree', 'list', '--porcelain', '-z'], { cwd: repoPath }
      );
      const entry = listing.split('\0\0').find((item) =>
        item.split('\0').includes('branch refs/heads/' + branchName)
      );
      const registered = entry?.split('\0', 1)[0]?.slice('worktree '.length);
      // Git expands Windows short paths (ADMINI~1). Node's non-native realpath can keep them.
      const worktreeRoot = fs.realpathSync.native(worktreePath);
      if (!registered || path.relative(fs.realpathSync.native(registered), worktreeRoot)) {
        return { ok: false, message: '独立工作区或当前分支与任务不符，请先核对目录和分支。' };
      }

      // A moved checkout can leave a stale registration even if another repo has taken its place.
      if (repoPath !== worktreePath) {
        const [repoGit, checkoutGit] = await Promise.all([repoPath, worktreePath].map(commonGitDirectory));
        if (path.relative(repoGit, checkoutGit)) {
          return { ok: false, message: '独立工作区已指向其他仓库，请先核对目录和分支。' };
        }
      }

      const { stdout } = await execFileAsync(
        'git',
        ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'],
        { cwd: worktreePath, maxBuffer: 5 * 1024 * 1024 }
      );
      const records = stdout.split('\0');
      if (records.find((line) => line.startsWith('# branch.head ')) !== '# branch.head ' + branchName) {
        return { ok: false, message: '独立工作区的当前分支与任务不符，请先核对分支。' };
      }
      let uncommittedFiles = 0;
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (!record || record.startsWith('# ')) continue;
        uncommittedFiles++;
        if (record.startsWith('2 ')) i++; // A rename occupies two NUL records.
      }
      if (uncommittedFiles) {
        const message = await pendingPrivateFile(worktreePath);
        if (message) return { ok: false, message };
      }
      return { ok: true, uncommittedFiles };
    } catch {
      return { ok: false, message: '无法读取独立工作区状态，请检查目录和 Git 后刷新。' };
    }
  }

  private async commitTaskEdits(workingDir: string, title: string): Promise<void> {
    await stageTaskEdits(workingDir);
    await execFileAsync(
      'git', ['commit', '--quiet', '-m', title.replace(/\r?\n/g, ' ').slice(0, 120)], { cwd: workingDir }
    );
  }

  async createPullRequest(
    workingDir: string,
    title: string,
    body: string,
    target?: { repoPath: string; branchName: string }
  ): Promise<{ ok: boolean; prUrl?: string; message: string }> {
    const isGit = await this.isGitRepo(workingDir);
    if (!isGit) return { ok: false, message: '当前目录不是 Git 仓库' };

    const branchName = target?.branchName ?? await this.getDefaultBranch(workingDir);
    const checkout = await this.inspectTaskCheckout(target?.repoPath ?? workingDir, workingDir, branchName);
    if (!checkout.ok) return checkout;

    let remoteUrl = '';
    try {
      const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], {
        cwd: workingDir,
      });
      remoteUrl = stdout.trim();
    } catch {
      return { ok: false, message: '当前仓库未配置 origin 远程地址，可直接使用「本地合并主分支」。' };
    }

    if (branchName.startsWith('req/') && checkout.uncommittedFiles > 0) {
      try {
        await this.commitTaskEdits(workingDir, title);
      } catch {
        return { ok: false, message: '工作区改动提交失败，未推送。请检查 Git 状态和提交配置。' };
      }
    }

    const cliEnv = { ...process.env, PATH: buildAugmentedCliPath() };
    const isGitHub = /github\.com/i.test(remoteUrl);
    if (isGitHub) {
      try {
        await execFileAsync('git', ['push', '-u', 'origin', 'HEAD'], {
          cwd: workingDir,
          env: cliEnv,
        });
        // Check if an open PR already exists for this branch before calling `gh pr create`
        const existingPr = await execFileAsync(
          'gh',
          ['pr', 'view', '--json', 'url,state'],
          { cwd: workingDir, env: cliEnv, timeout: 6000 }
        )
          .then(({ stdout }) => JSON.parse(stdout) as { url?: string; state?: string })
          .catch(() => null);
        if (existingPr?.url && existingPr.state === 'OPEN') {
          return {
            ok: true,
            prUrl: existingPr.url,
            message: `该分支已存在打开的 PR：${existingPr.url}`,
          };
        }

        const { stdout } = await execFileAsync(
          'gh',
          ['pr', 'create', '--title', title, '--body', body],
          { cwd: workingDir, env: cliEnv }
        );
        const prUrl = stdout.trim().split('\n').pop()?.trim();
        return { ok: true, prUrl, message: prUrl ? `已创建 GitHub PR：${prUrl}` : 'PR 创建成功' };
      } catch (err) {
        const code = (err as { code?: string } | null)?.code;
        if (code === 'ENOENT') {
          return {
            ok: false,
            message: '未在本机检测到 GitHub CLI (`gh`)。请执行 `brew install gh && gh auth login`，或直接使用「合并主分支」。',
          };
        }
        const stderr = (err as { stderr?: string } | null)?.stderr?.trim() ?? '';
        // Strip Node's `Command failed: gh pr create --title ... --body <4000 chars>` argv echo!
        const rawErr =
          stderr ||
          (err instanceof Error
            ? err.message.replace(/^Command failed:\s*gh\s+pr\s+create[\s\S]*$/i, 'gh pr create 执行失败')
            : String(err));
        const urlInErr = rawErr.match(/https?:\/\/github\.com\/[^\s]+/);
        if (/already exists/i.test(rawErr) && urlInErr) {
          return {
            ok: true,
            prUrl: urlInErr[0],
            message: `该分支已存在 PR：${urlInErr[0]}`,
          };
        }
        if (/auth login|not logged into/i.test(rawErr)) {
          return {
            ok: false,
            message: 'GitHub CLI (`gh`) 尚未登录，请在终端执行 `gh auth login` 后重试。',
          };
        }
        const firstLine = rawErr.split(/\r?\n/).find((l) => l.trim().length > 0) ?? rawErr;
        return {
          ok: false,
          message: `创建 GitHub PR 失败：${firstLine.slice(0, 200)}`,
        };
      }
    }

    // Non-GitHub (GitLab / self-hosted): try glab first, then zero-dependency GitLab push option
    try {
      const { stdout } = await execFileAsync(
        'glab',
        ['mr', 'create', '--title', title, '--description', body, '--yes'],
        { cwd: workingDir, env: cliEnv }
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

  async checkMergeClean(
    repoPath: string,
    branchName: string,
    defaultBranch: string,
    worktreePath?: string
  ): Promise<MergePreflightResult> {
    const isGit = await this.isGitRepo(repoPath);
    if (!isGit) {
      return { ok: false, clean: false, conflictingFiles: [], message: '不是有效的 Git 仓库' };
    }
    if (!(await this.refExists(repoPath, `refs/heads/${branchName}`))) {
      return { ok: false, clean: false, conflictingFiles: [], message: `分支 ${branchName} 不存在` };
    }

    const unavailable: MergePreflightResult = {
      ok: false,
      clean: false,
      conflictingFiles: [],
      message: '无法完成合并预检，请核对目标分支后刷新。',
    };
    let uncommittedFiles = 0;
    if (worktreePath && worktreePath !== repoPath) {
      const checkout = await this.inspectTaskCheckout(repoPath, worktreePath, branchName);
      if (!checkout.ok) return { ...checkout, clean: false, conflictingFiles: [] };
      uncommittedFiles = checkout.uncommittedFiles;
    }

    const cleanMessage = uncommittedFiles
      ? `已提交部分预检通过，另有 ${uncommittedFiles} 个未提交文件不在预检范围内`
      : `合并预检通过 · 可无冲突合入 ${defaultBranch}`;

    try {
      await execFileAsync('git', ['merge-base', '--is-ancestor', branchName, defaultBranch], {
        cwd: repoPath,
      });
      if (uncommittedFiles > 0) {
        return {
          ok: true,
          clean: true,
          alreadyMerged: false,
          uncommittedFiles,
          conflictingFiles: [],
          message: `独立工作区有 ${uncommittedFiles} 个未提交文件（点合并或提 PR 时将自动提交）`,
        };
      }
      return {
        ok: true,
        clean: true,
        alreadyMerged: true,
        conflictingFiles: [],
        message: '已包含在主分支中（无未合入变更）',
      };
    } catch (err) {
      // Only status 1 means the branch is not yet merged. A missing ref is an error.
      if ((err as { code?: number })?.code !== 1) return unavailable;
    }

    // Modern Git (>= 2.38): in-memory 3-way merge without touching index or working tree
    try {
      await execFileAsync(
        'git',
        ['merge-tree', '--write-tree', '--name-only', defaultBranch, branchName],
        { cwd: repoPath }
      );
      return {
        ok: true,
        clean: true,
        conflictingFiles: [],
        uncommittedFiles,
        message: cleanMessage,
      };
    } catch (err) {
      const stdout = (err as { stdout?: string } | null)?.stdout ?? '';
      const stderr = (err as { stderr?: string } | null)?.stderr ?? '';
      if (!/unknown option.*write-tree/i.test(stderr)) {
        // A conflict emits a tree ID. Git can also exit 1 for invalid refs without a tree.
        if ((err as { code?: number })?.code !== 1 || !stdout.trim()) return unavailable;
        const files = new Set<string>();
        const lines = stdout.split(/\r?\n/);
        // In `--write-tree --name-only`, line 0 is tree OID; lines before the first blank line are conflicted paths
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i]!.trim();
          if (!line) break;
          if (!line.startsWith('CONFLICT ') && !line.startsWith('Auto-merging ')) {
            files.add(line);
          }
        }
        for (const line of lines) {
          const m = /Merge conflict in (.+)$/.exec(line.trim());
          if (m?.[1]) files.add(m[1].trim());
        }
        const conflictingFiles = Array.from(files);
        return {
          ok: true,
          clean: false,
          conflictingFiles,
          uncommittedFiles,
          message:
            conflictingFiles.length > 0
              ? `存在 ${conflictingFiles.length} 个合并冲突文件`
              : '存在合并冲突',
        };
      }
    }

    // Fallback for older Git (< 2.38): 3-argument merge-tree
    try {
      const { stdout: baseOut } = await execFileAsync(
        'git',
        ['merge-base', defaultBranch, branchName],
        { cwd: repoPath }
      );
      const { stdout: treeOut } = await execFileAsync(
        'git',
        ['merge-tree', baseOut.trim(), defaultBranch, branchName],
        { cwd: repoPath, maxBuffer: 5 * 1024 * 1024 }
      );
      const hasConflict = treeOut.includes('<<<<<<<') || /^changed in both$/m.test(treeOut);
      return {
        ok: true,
        clean: !hasConflict,
        conflictingFiles: [],
        uncommittedFiles,
        message: hasConflict ? '检测到合并冲突' : cleanMessage,
      };
    } catch (err) {
      return {
        ok: false,
        clean: false,
        conflictingFiles: [],
        message: `合并预检失败：${gitErrorText(err)}`,
      };
    }
  }

  async mergeBranchToDefault(
    repoPath: string,
    branchName: string,
    defaultBranch: string,
    worktreePath?: string,
    commitTitle?: string
  ): Promise<{ ok: boolean; message: string }> {
    const isGit = await this.isGitRepo(repoPath);
    if (!isGit) return { ok: false, message: '主仓库不是有效的 Git 目录' };
    try {
      if (!(await this.refExists(repoPath, 'refs/heads/' + defaultBranch))) {
        return { ok: false, message: '目标分支不存在，请核对本地主分支。' };
      }
      const { stdout: statusOut } = await execFileAsync('git', ['status', '--porcelain'], {
        cwd: repoPath,
      });
      if (statusOut.trim()) {
        return {
          ok: false,
          message: '主工作区存在未提交改动，请先提交或暂存主分支变更后再合并。',
        };
      }
      if (worktreePath && worktreePath !== repoPath) {
        const checkout = await this.inspectTaskCheckout(repoPath, worktreePath, branchName);
        if (!checkout.ok) return checkout;
        if (checkout.uncommittedFiles > 0) {
          await this.commitTaskEdits(worktreePath, commitTitle || `feat: ${branchName}`);
        }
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

async function commonGitDirectory(cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', '--git-common-dir'], { cwd });
  return fs.realpathSync.native(path.resolve(cwd, stdout.replace(/\r?\n$/, '')));
}

function gitErrorText(err: unknown): string {
  const stderr = (err as { stderr?: string } | null)?.stderr?.trim();
  return (stderr || (err instanceof Error ? err.message : String(err))).slice(0, 300);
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
