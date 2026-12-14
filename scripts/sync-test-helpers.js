'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SYNC_SCRIPT = process.env.BLOG_TEST_SYNC_SCRIPT
  ? path.resolve(process.env.BLOG_TEST_SYNC_SCRIPT)
  : path.join(ROOT, 'scripts', 'sync-kbase.js');

// 通过 `node -r` 预加载时，仅对指定外部文件系统目标的首次写入/重命名注入故障，
// 让同步逻辑的错误处理与回滚路径（重新写回或移回备份）能够真实执行。
if (process.env.BLOG_SYNC_FAULT_PATH) {
  const faultTarget = path.resolve(process.env.BLOG_SYNC_FAULT_PATH);
  let triggered = false;

  const failIfTargeted = (targetPath) => {
    if (!triggered && targetPath && path.resolve(String(targetPath)) === faultTarget) {
      triggered = true;
      const error = new Error(`模拟外部文件系统故障：${faultTarget}`);
      error.code = 'EACCES';
      throw error;
    }
  };

  const wrapSync = (name, argIndex) => {
    const original = fs[name];
    if (typeof original !== 'function') return;
    fs[name] = function wrappedSync(...args) {
      failIfTargeted(args[argIndex]);
      return original.apply(this, args);
    };
  };

  wrapSync('renameSync', 1);
  wrapSync('copyFileSync', 1);
  wrapSync('cpSync', 1);
  wrapSync('writeFileSync', 0);

  if (fs.promises) {
    const wrapAsync = (name, argIndex) => {
      const original = fs.promises[name];
      if (typeof original !== 'function') return;
      fs.promises[name] = async function wrappedAsync(...args) {
        failIfTargeted(args[argIndex]);
        return original.apply(this, args);
      };
    };
    wrapAsync('rename', 1);
    wrapAsync('copyFile', 1);
    wrapAsync('cp', 1);
    wrapAsync('writeFile', 0);
  }
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (Buffer.isBuffer(content)) {
    fs.writeFileSync(file, content);
  } else {
    fs.writeFileSync(file, content, 'utf8');
  }
}

function withTempDir(prefix, fn) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(scratch);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function createSyncFixture(baseDir, name = '', options = {}) {
  const scope = name ? path.join(baseDir, name) : baseDir;
  const site = path.join(scope, 'site');
  const kbase = path.join(scope, 'kbase');
  const postsDir = path.join(site, 'posts', 'kbase');
  const indexFile = path.join(site, 'assets', 'data', 'articles.json');
  const syncScript = path.join(site, 'scripts', 'sync-kbase.js');
  const syncSource = options.syncScriptContent != null
    ? options.syncScriptContent
    : fs.readFileSync(options.syncScriptPath || SYNC_SCRIPT, 'utf8');

  writeFile(syncScript, syncSource);
  fs.mkdirSync(kbase, { recursive: true });

  return {
    site,
    kbase,
    postsDir,
    indexFile,
    writeKbase(relPath, content) {
      const target = path.join(kbase, relPath);
      writeFile(target, content);
      return target;
    },
    writeSite(relPath, content) {
      const target = path.join(site, relPath);
      writeFile(target, content);
      return target;
    },
    readIndex() {
      return JSON.parse(fs.readFileSync(indexFile, 'utf8'));
    },
    htmlFiles() {
      if (!fs.existsSync(postsDir)) return [];
      return fs.readdirSync(postsDir).filter((file) => file.endsWith('.html')).sort();
    },
    runSync({ expectedStatus = 0, faultTarget = '', env = {} } = {}) {
      const args = faultTarget ? ['-r', __filename, syncScript] : [syncScript];
      const childEnv = {
        ...process.env,
        KBASE_SOURCE: 'local',
        KBASE_LOCAL_PATH: kbase,
        KBASE_PUBLIC_DIR: 'public',
        NODE_PATH: path.join(ROOT, 'node_modules'),
        ...env
      };
      if (faultTarget) childEnv.BLOG_SYNC_FAULT_PATH = faultTarget;
      else delete childEnv.BLOG_SYNC_FAULT_PATH;

      const result = spawnSync(process.execPath, args, {
        cwd: site,
        encoding: 'utf8',
        env: childEnv
      });
      assert.ifError(result.error);
      if (expectedStatus !== null) {
        assert.strictEqual(result.status, expectedStatus, `同步退出码不符合预期：${result.stderr || result.stdout}`);
      }
      return result;
    }
  };
}

module.exports = {
  ROOT,
  SYNC_SCRIPT,
  createSyncFixture,
  withTempDir,
  writeFile
};
