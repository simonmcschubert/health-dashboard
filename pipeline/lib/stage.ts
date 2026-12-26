import { existsSync, linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

// Keep the previous downloads and output usable until every new file has
// been written and checked. Each rename is atomic on the data filesystem.
export async function stageFiles(root: string, build: (stage: (path: string) => string) => Promise<void>) {
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, '.refresh-'));
  const files = new Map<string, string>();
  function stage(path: string) {
    if (!files.has(path)) files.set(path, join(dir, String(files.size)));
    return files.get(path)!;
  }

  const replaced: { path: string; backup: string | null }[] = [];
  try {
    await build(stage);
    for (const [path, staged] of files) {
      // A hard link retains the old contents without copying large downloads.
      const backup = existsSync(path) ? staged + '.old' : null;
      if (backup) linkSync(path, backup);
      renameSync(staged, path);
      replaced.push({ path, backup });
    }
  } catch (error) {
    for (const { path, backup } of replaced.reverse()) {
      if (backup) renameSync(backup, path);
      else unlinkSync(path);
    }
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
