'use strict';
/**
 * Bigfoot Hybrid RAG — Persistent Electron Main Process Bridge Manager
 *
 * Manages a persistent Python child process running `backend.rag.bridge`
 * communicating over stdio JSON Lines.
 *
 * Security & Concurrency Guarantees:
 * - Exactly one persistent Python process running across the application lifecycle.
 * - Single-line JSON request/response multiplexing with correlation IDs.
 * - Stderr is captured to a bounded diagnostic ring buffer without leaking to stdout or renderer.
 * - Operates with shell: false, strict argument arrays, and explicit operation allowlisting.
 * - Zero API keys, secrets, or network endpoints are exposed to the Python process.
 * - Local Qwen3 generation is NEVER performed by Python. Electron Main coordinates
 *   retrieval through this bridge, executes generation via `runtime.exclusive()`,
 *   and validates citations back through this bridge.
 */

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Explicit allowlist of permissible bridge operations */
const ALLOWED_OPERATIONS = new Set([
  'health',
  'readiness',
  'index_document',
  'list_documents',
  'delete_document',
  'search',
  'prepare_answer',
  'finalize_answer',
  'shutdown',
]);

const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const DEFAULT_STARTUP_TIMEOUT_MS = 15000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 4000;
const MAX_STDOUT_LINE_BYTES = 16 * 1024 * 1024; // 16 MB max line guard
const MAX_STDERR_BUFFER_LINES = 100;
const MAX_RESTARTS_IN_WINDOW = 3;
const RESTART_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

class RAGBridgeError extends Error {
  constructor(message, code = 'BRIDGE_ERROR', details = null) {
    super(message);
    this.name = 'RAGBridgeError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Resolves a usable Python executable for the RAG bridge.
 *
 * Resolution Order:
 * 1. Explicit `customPath` or `process.env.PYTHON_PATH` if configured and valid.
 * 2. Project virtual environment (.venv / venv).
 * 3. Standard Windows or Unix Python installations.
 * 4. Fallback to system `python`.
 */
function resolvePythonExecutable({ customPath, cwd } = {}) {
  const envVal = process.env.PYTHON_PATH && process.env.PYTHON_PATH !== 'undefined' ? process.env.PYTHON_PATH : null;
  const explicit = customPath || envVal;
  if (explicit && typeof explicit === 'string' && explicit.trim()) {
    const trimmed = explicit.trim();
    if (fs.existsSync(trimmed)) return trimmed;
    // Named command on PATH like 'python3'
    return trimmed;
  }

  const root = cwd || path.resolve(__dirname, '../../..');
  const isWin = process.platform === 'win32';

  // Check for bundled Python in packaged app resources
  if (process.resourcesPath) {
    const bundledPython = isWin
      ? path.join(process.resourcesPath, 'python', 'python.exe')
      : path.join(process.resourcesPath, 'python', 'bin', 'python3');
    try {
      if (fs.existsSync(bundledPython)) return bundledPython;
    } catch {}
  }

  // Check project virtual environment or bundled vendor runtime
  const venvCandidates = isWin
    ? [
        path.join(root, '.venv', 'Scripts', 'python.exe'),
        path.join(root, 'venv', 'Scripts', 'python.exe'),
        path.join(root, 'vendor', 'python', 'python.exe'),
      ]
    : [
        path.join(root, '.venv', 'bin', 'python'),
        path.join(root, 'venv', 'bin', 'python'),
        path.join(root, 'vendor', 'python', 'bin', 'python3'),
      ];

  for (const candidate of venvCandidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {}
  }

  // Windows standard paths
  if (isWin) {
    const winCandidates = [
      'C:\\Program Files\\Python313\\python.exe',
      'C:\\Program Files\\Python312\\python.exe',
      'C:\\Program Files\\Python311\\python.exe',
      'C:\\Program Files\\Python310\\python.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python313', 'python.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe'),
    ];
    for (const candidate of winCandidates) {
      try {
        if (candidate && fs.existsSync(candidate)) return candidate;
      } catch {}
    }
  }

  return 'python';
}

/**
 * Resolves the persistent RAG database path inside Electron's userData directory.
 */
function resolveDatabasePath({ customDbPath, appPathFn } = {}) {
  if (customDbPath && typeof customDbPath === 'string') {
    const p = path.resolve(customDbPath);
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return p;
  }

  let userData = null;
  if (typeof appPathFn === 'function') {
    userData = appPathFn('userData');
  } else {
    try {
      const electron = require('electron');
      if (electron && electron.app && typeof electron.app.getPath === 'function') {
        userData = electron.app.getPath('userData');
      }
    } catch {}
  }

  if (!userData) {
    const appData = process.env.APPDATA || path.join(os.homedir(), '.config');
    userData = path.join(appData, 'Bigfoot');
  }

  const ragDir = path.join(userData, 'rag');
  if (!fs.existsSync(ragDir)) {
    fs.mkdirSync(ragDir, { recursive: true });
  }

  return path.join(ragDir, 'hybrid_rag.db');
}

class RAGBridge {
  /**
   * @param {Object} [options]
   * @param {string} [options.pythonPath] Custom Python executable path
   * @param {string} [options.dbPath] Custom SQLite database path
   * @param {string} [options.cwd] Working directory (defaults to project root)
   * @param {Object} [options.logger] Logger instance (info, warn, error, debug)
   * @param {Function} [options.spawnFn] Spawn function for dependency injection
   * @param {Function} [options.appPathFn] Electron app.getPath function for dependency injection
   * @param {number} [options.requestTimeoutMs] Default timeout per request
   * @param {number} [options.startupTimeoutMs] Default timeout for startup health check
   * @param {number} [options.shutdownTimeoutMs] Default timeout for graceful shutdown
   */
  constructor(options = {}) {
    let defaultCwd = path.resolve(__dirname, '../../..');
    try {
      const electron = require('electron');
      if (electron && electron.app && electron.app.isPackaged && process.resourcesPath) {
        const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked');
        if (fs.existsSync(unpacked)) defaultCwd = unpacked;
      }
    } catch {}
    this.cwd = options.cwd || defaultCwd;
    this.pythonPath = resolvePythonExecutable({ customPath: options.pythonPath, cwd: this.cwd });
    this.dbPath = resolveDatabasePath({ customDbPath: options.dbPath, appPathFn: options.appPathFn });
    this.logger = options.logger || null;
    this.spawnFn = options.spawnFn || spawn;

    this.requestTimeoutMs = options.requestTimeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;
    this.startupTimeoutMs = options.startupTimeoutMs || DEFAULT_STARTUP_TIMEOUT_MS;
    this.shutdownTimeoutMs = options.shutdownTimeoutMs || DEFAULT_SHUTDOWN_TIMEOUT_MS;

    // Process & State
    this.proc = null;
    this.state = 'stopped'; // 'stopped' | 'starting' | 'running' | 'stopping' | 'error'
    this.startupPromise = null;
    this.shutdownPromise = null;

    // Protocol & Multiplexing
    this.requestSeq = 0;
    this.pendingRequests = new Map(); // id -> { resolve, reject, timer, op }
    this.stdoutBuffer = '';
    this.stderrBuffer = []; // ring buffer of recent stderr lines
    this.restarts = []; // timestamps of crashes/restarts

    // Serialized stdin write queue to ensure atomicity
    this._writeQueue = Promise.resolve();
  }

  /**
   * Current lifecycle state.
   */
  getState() {
    return this.state;
  }

  /**
   * Diagnostic ring buffer containing the most recent stderr lines from Python.
   */
  getRecentStderr() {
    return [...this.stderrBuffer];
  }

  /**
   * Start the persistent Python bridge process.
   * If already running, returns immediately.
   * If starting, returns the active startup promise.
   */
  async start() {
    if (this.state === 'running' && this.proc && !this.proc.killed) {
      return;
    }

    if (this.state === 'starting' && this.startupPromise) {
      return this.startupPromise;
    }

    if (this.state === 'stopping') {
      if (this.shutdownPromise) await this.shutdownPromise;
    }

    this.state = 'starting';
    this.stdoutBuffer = '';

    this.startupPromise = new Promise((resolve, reject) => {
      let startupTimer = null;
      let completed = false;

      const finishStartup = (err) => {
        if (completed) return;
        completed = true;
        if (startupTimer) clearTimeout(startupTimer);
        this.startupPromise = null;

        if (err) {
          this.state = 'error';
          this._cleanupProcess();
          reject(err);
        } else {
          this.state = 'running';
          this._log('info', `RAG Python bridge process started successfully (PID: ${this.proc ? this.proc.pid : 'unknown'})`);
          resolve();
        }
      };

      startupTimer = setTimeout(() => {
        finishStartup(new RAGBridgeError(`Bridge startup timed out after ${this.startupTimeoutMs}ms`, 'STARTUP_TIMEOUT'));
      }, this.startupTimeoutMs);

      try {
        let modelDir = process.env.BIGFOOT_EMBEDDING_MODEL_DIR;
        if (!modelDir) {
          try {
            const electron = require('electron');
            if (electron && electron.app && electron.app.isPackaged && process.resourcesPath) {
              const resModel = path.join(process.resourcesPath, 'embeddings', 'all-MiniLM-L6-v2');
              if (fs.existsSync(resModel)) modelDir = resModel;
            }
          } catch {}
        }
        if (!modelDir) {
          modelDir = path.join(this.cwd, 'vendor', 'embeddings', 'all-MiniLM-L6-v2');
        }

        const spawnArgs = ['-m', 'backend.rag.bridge', '--db-path', this.dbPath];
        if (modelDir && fs.existsSync(modelDir)) {
          spawnArgs.push('--model-dir', modelDir);
        }

        const spawnEnv = {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUNBUFFERED: '1',
          BIGFOOT_RAG_DB_PATH: this.dbPath,
          ...(modelDir ? { BIGFOOT_EMBEDDING_MODEL_DIR: modelDir } : {}),
        };

        this._log('info', `Spawning Python bridge: ${this.pythonPath} ${spawnArgs.join(' ')} (cwd: ${this.cwd})`);

        this.proc = this.spawnFn(this.pythonPath, spawnArgs, {
          cwd: this.cwd,
          shell: false,
          windowsHide: true,
          env: spawnEnv,
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        this.proc.on('error', (err) => {
          this._log('error', `Process error: ${err.message}`);
          if (this.state === 'starting') {
            finishStartup(new RAGBridgeError(`Failed to spawn Python process: ${err.message}`, 'SPAWN_ERROR', err));
          } else {
            this._handleProcessExit('error', err);
          }
        });

        this.proc.on('exit', (code, signal) => {
          this._log('warn', `Process exited with code ${code}, signal ${signal}`);
          if (this.state === 'starting') {
            const stderrSummary = this.stderrBuffer.slice(-5).join('\n');
            finishStartup(new RAGBridgeError(
              `Python bridge exited prematurely with code ${code}${stderrSummary ? `: ${stderrSummary}` : ''}`,
              'PREMATURE_EXIT'
            ));
          } else {
            this._handleProcessExit(code, signal);
          }
        });

        this.proc.stdout.setEncoding('utf8');
        this.proc.stdout.on('data', (chunk) => this._onStdoutData(chunk));

        this.proc.stderr.setEncoding('utf8');
        this.proc.stderr.on('data', (chunk) => this._onStderrData(chunk));

        // Perform initial health check to confirm server loop readiness
        this._rawRequest('health', {}, { timeoutMs: Math.min(5000, this.startupTimeoutMs) })
          .then((res) => {
            if (res && res.status === 'ok') {
              finishStartup(null);
            } else {
              finishStartup(new RAGBridgeError('Health check returned unexpected payload during startup', 'STARTUP_FAILED', res));
            }
          })
          .catch((err) => {
            finishStartup(new RAGBridgeError(`Startup health check failed: ${err.message}`, 'STARTUP_FAILED', err));
          });
      } catch (err) {
        finishStartup(new RAGBridgeError(`Failed to initiate bridge spawn: ${err.message}`, 'SPAWN_ERROR', err));
      }
    });

    return this.startupPromise;
  }

  /**
   * Dispatch an operation to the persistent Python bridge.
   *
   * @param {string} operation Operation name (must be in ALLOWED_OPERATIONS)
   * @param {Object} [payload={}] Operation parameters
   * @param {Object} [options={}]
   * @param {number} [options.timeoutMs] Per-request timeout
   * @returns {Promise<any>} Response result payload
   */
  async request(operation, payload = {}, options = {}) {
    if (!ALLOWED_OPERATIONS.has(operation)) {
      throw new RAGBridgeError(`Operation '${operation}' is not permitted by bridge security policy`, 'FORBIDDEN_OPERATION');
    }

    if (this.state === 'stopping') {
      throw new RAGBridgeError('Bridge is stopping and cannot accept requests', 'BRIDGE_STOPPING');
    }

    // Auto-start or recover if stopped or in error state
    if (this.state === 'stopped' || this.state === 'error') {
      this._checkRestartLimit();
      await this.start();
    } else if (this.state === 'starting' && this.startupPromise) {
      await this.startupPromise;
    }

    return this._rawRequest(operation, payload, options);
  }

  /**
   * Health check convenience method.
   */
  async health() {
    return this.request('health');
  }

  /**
   * Readiness check convenience method.
   */
  async readiness(params = {}) {
    return this.request('readiness', params);
  }

  /**
   * Graceful stop with bounded timeout fallback.
   */
  async stop() {
    if (this.state === 'stopped' && !this.proc) {
      return;
    }

    if (this.state === 'stopping' && this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.state = 'stopping';

    this.shutdownPromise = new Promise((resolve) => {
      let shutdownTimer = null;

      const finishShutdown = () => {
        if (shutdownTimer) clearTimeout(shutdownTimer);
        this._cleanupProcess();
        this.state = 'stopped';
        this.shutdownPromise = null;
        resolve();
      };

      shutdownTimer = setTimeout(() => {
        this._log('warn', 'Graceful shutdown timed out; killing Python process forcibly');
        finishShutdown();
      }, this.shutdownTimeoutMs);

      if (!this.proc || this.proc.killed) {
        finishShutdown();
        return;
      }

      // Try explicit graceful shutdown request over stdio
      this._rawRequest('shutdown', {}, { timeoutMs: 2000 })
        .then(() => {
          setTimeout(finishShutdown, 100);
        })
        .catch(() => {
          // If stdio shutdown request fails, terminate process directly
          finishShutdown();
        });
    });

    return this.shutdownPromise;
  }

  // --- Internal Protocol Handling ---

  /**
   * Low-level JSON-lines request dispatch.
   */
  _rawRequest(operation, payload = {}, options = {}) {
    return new Promise((resolve, reject) => {
      if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) {
        reject(new RAGBridgeError('Bridge process stdin is not writable', 'STDIN_CLOSED'));
        return;
      }

      const id = `req-${++this.requestSeq}-${crypto.randomBytes(4).toString('hex')}`;
      const timeoutMs = options.timeoutMs || this.requestTimeoutMs;

      let timer = null;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pendingRequests.delete(id);
          reject(new RAGBridgeError(`Request '${operation}' (ID: ${id}) timed out after ${timeoutMs}ms`, 'TIMEOUT'));
        }, timeoutMs);
      }

      this.pendingRequests.set(id, {
        resolve,
        reject,
        timer,
        op: operation,
      });

      const message = JSON.stringify({ id, op: operation, params: payload }) + '\n';

      // Atomic write sequence to prevent interleaved writes
      this._writeQueue = this._writeQueue.then(() => {
        return new Promise((writeResolve) => {
          if (!this.proc || !this.proc.stdin || !this.proc.stdin.writable) {
            this.pendingRequests.delete(id);
            if (timer) clearTimeout(timer);
            reject(new RAGBridgeError('Bridge process stdin unavailable for write', 'STDIN_CLOSED'));
            writeResolve();
            return;
          }

          this.proc.stdin.write(message, 'utf8', (err) => {
            if (err) {
              this.pendingRequests.delete(id);
              if (timer) clearTimeout(timer);
              reject(new RAGBridgeError(`Failed writing to bridge stdin: ${err.message}`, 'STDIN_WRITE_ERROR', err));
            }
            writeResolve();
          });
        });
      });
    });
  }

  /**
   * Handle incoming stdout chunks from Python.
   */
  _onStdoutData(chunk) {
    this.stdoutBuffer += chunk;

    if (this.stdoutBuffer.length > MAX_STDOUT_LINE_BYTES) {
      this._log('error', 'Stdout line buffer exceeded maximum limit. Discarding buffer.');
      this.stdoutBuffer = '';
      return;
    }

    let newlineIndex;
    while ((newlineIndex = this.stdoutBuffer.indexOf('\n')) !== -1) {
      const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);

      if (!line) continue;

      let response;
      try {
        response = JSON.parse(line);
      } catch (err) {
        this._log('warn', `Received non-JSON line on stdout: ${line.slice(0, 120)}`);
        continue;
      }

      const reqId = response.id;
      if (!reqId || !this.pendingRequests.has(reqId)) {
        // Unknown or untracked response ID
        continue;
      }

      const pending = this.pendingRequests.get(reqId);
      this.pendingRequests.delete(reqId);
      if (pending.timer) clearTimeout(pending.timer);

      if (response.ok) {
        pending.resolve(response.result);
      } else {
        const errInfo = response.error || {};
        pending.reject(new RAGBridgeError(
          errInfo.message || 'Bridge reported error',
          errInfo.code || 'BRIDGE_ERROR',
          errInfo
        ));
      }
    }
  }

  /**
   * Handle incoming stderr diagnostic messages from Python.
   */
  _onStderrData(chunk) {
    const lines = chunk.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      this.stderrBuffer.push(line);
      if (this.stderrBuffer.length > MAX_STDERR_BUFFER_LINES) {
        this.stderrBuffer.shift();
      }

      this._log('debug', `[Python stderr] ${line}`);
    }
  }

  /**
   * Handle unexpected process termination and crash recovery.
   */
  _handleProcessExit(code, signal) {
    if (this.state === 'stopping' || this.state === 'stopped') {
      return;
    }

    this._log('error', `Python bridge process crashed unexpectedly (code: ${code}, signal: ${signal})`);
    this.state = 'error';

    // Record crash timestamp for bounded restart tracking
    this.restarts.push(Date.now());

    // Reject all outstanding requests
    const errorMsg = `RAG Python bridge process terminated unexpectedly (exit code ${code})`;
    for (const [id, pending] of this.pendingRequests.entries()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(new RAGBridgeError(errorMsg, 'PROCESS_CRASHED', { code, signal }));
    }
    this.pendingRequests.clear();

    this._cleanupProcess();
  }

  /**
   * Check bounded restart limits.
   */
  _checkRestartLimit() {
    const now = Date.now();
    this.restarts = this.restarts.filter((t) => now - t < RESTART_WINDOW_MS);
    if (this.restarts.length >= MAX_RESTARTS_IN_WINDOW) {
      throw new RAGBridgeError(
        `RAG bridge exceeded maximum crash recovery attempts (${MAX_RESTARTS_IN_WINDOW} crashes in ${RESTART_WINDOW_MS / 1000}s)`,
        'CRASH_LIMIT_EXCEEDED'
      );
    }
  }

  /**
   * Force cleanup child process handles.
   */
  _cleanupProcess() {
    if (this.proc) {
      try {
        this.proc.removeAllListeners();
        if (this.proc.stdin && !this.proc.stdin.destroyed) this.proc.stdin.end();
        if (this.proc.stdout) this.proc.stdout.removeAllListeners();
        if (this.proc.stderr) this.proc.stderr.removeAllListeners();
        this.proc.kill('SIGTERM');
      } catch {}
      this.proc = null;
    }
    this.stdoutBuffer = '';
  }

  _log(level, message) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level](`[RAGBridge] ${message}`);
    }
  }
}

module.exports = {
  RAGBridge,
  RAGBridgeError,
  ALLOWED_OPERATIONS,
  resolvePythonExecutable,
  resolveDatabasePath,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_STARTUP_TIMEOUT_MS,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
};
