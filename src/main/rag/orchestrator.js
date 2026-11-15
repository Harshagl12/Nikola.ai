'use strict';
/**
 * Bigfoot Hybrid RAG — Safe Qwen3 Generation Orchestrator
 *
 * Coordinates the multi-step Hybrid RAG question-answering workflow:
 * 1. Validates and bounds the user query.
 * 2. Requests evidence retrieval and prompt construction from the Python bridge (`prepare_answer`).
 * 3. Inspects evidence sufficiency; returns immediate grounded abstention if evidence is insufficient
 *    without invoking Qwen3.
 * 4. Acquires exclusive runtime access through `runtime.exclusive()`, preserving local AI inference
 *    concurrency guarantees.
 * 5. Executes chat completion against the loopback `llama-server` using the protected session key.
 *    - Strict text-only generation: zero computer tools, shell, or file tools.
 *    - Untrusted evidence boundary: retrieved text cannot trigger agent actions.
 * 6. Sends the raw generation and authentic source metadata to Python (`finalize_answer`).
 * 7. Python validates citation tags against real sources, cleans hallucinated citations, and returns
 *    the final response.
 * 8. Returns structured answer and citation metadata to the caller.
 *
 * Security Boundary:
 * - Python NEVER receives Qwen3 API keys, ports, or endpoints.
 * - The renderer NEVER receives Qwen3 credentials, internal server URLs, or raw stack traces.
 */

const { localPost } = require('../llm/localhttp');
const { readStream } = require('../llm/local');

const MAX_QUERY_LENGTH = 2000;
const DEFAULT_MAX_GENERATION_TOKENS = 1024;
const DEFAULT_GENERATION_TIMEOUT_MS = 120000;
const DEFAULT_STALL_MS = 120000;

class RAGOrchestrator {
  /**
   * @param {Object} options
   * @param {import('./bridge').RAGBridge} options.bridge Persistent Python RAG bridge instance
   * @param {import('../local/runtime').LocalRuntime} [options.runtime] Local Qwen3 runtime instance
   * @param {Object} [options.logger] Optional logger
   * @param {Function} [options.localPostFn] Dependency injection for local HTTP requests
   * @param {number} [options.defaultTimeoutMs] Default generation timeout
   */
  constructor({ bridge, runtime = null, logger = null, localPostFn = null, defaultTimeoutMs = DEFAULT_GENERATION_TIMEOUT_MS } = {}) {
    if (!bridge) {
      throw new Error('RAGOrchestrator requires a valid RAGBridge instance');
    }
    this.bridge = bridge;
    this.runtime = runtime;
    this.logger = logger;
    this.localPostFn = localPostFn || localPost;
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  /**
   * Answer a user question grounded in indexed documents.
   *
   * @param {string} query User question
   * @param {Object} [options]
   * @param {number} [options.limit] Number of search chunks to retrieve
   * @param {number} [options.maxTokens] Max tokens to generate
   * @param {number} [options.timeoutMs] Generation timeout
   * @param {number} [options.stallMs] Watchdog stall timeout
   * @param {AbortSignal} [options.signal] Cancellation signal
   * @returns {Promise<{ ok: boolean, can_answer: boolean, answer: string, citations: Array, sources: Array, error?: string, raw_answer?: string, retrieval_mode?: string, truncated?: boolean }>}
   */
  async ask(query, options = {}) {
    // 1. Validate & bound query
    if (typeof query !== 'string' || !query.trim()) {
      return {
        ok: false,
        error: 'Question must be a non-empty string.',
        can_answer: false,
        answer: null,
        citations: [],
        sources: [],
      };
    }

    const sanitizedQuery = query.trim().slice(0, MAX_QUERY_LENGTH);
    const maxTokens = Math.min(2048, Math.max(1, Number(options.maxTokens) || DEFAULT_MAX_GENERATION_TOKENS));
    const timeoutMs = options.timeoutMs || this.defaultTimeoutMs;
    const stallMs = options.stallMs || Math.max(timeoutMs, DEFAULT_STALL_MS);

    this._log('info', `[Query] length=${sanitizedQuery.length} preview="${sanitizedQuery.slice(0, 80)}..."`);

    let prepResult = null;
    const prepStart = Date.now();

    // 2. Request evidence retrieval and bounded prompt construction from Python bridge
    try {
      prepResult = await this.bridge.request('prepare_answer', {
        query: sanitizedQuery,
        limit: options.limit,
      });
    } catch (err) {
      this._log('error', `Bridge prepare_answer failed: ${err.message}`);
      return {
        ok: false,
        error: `Retrieval failed: ${err.message}`,
        can_answer: false,
        answer: null,
        citations: [],
        sources: [],
      };
    }

    const prepDurationMs = Date.now() - prepStart;
    this._log(
      'info',
      `[Retrieval] mode=${prepResult.retrieval_mode || 'none'} docs=${prepResult.document_count ?? 'N/A'} bm25_candidates=${prepResult.keyword_count ?? 'N/A'} semantic_candidates=${prepResult.semantic_count ?? 'N/A'} fused_chunks=${prepResult.chunk_count ?? (prepResult.sources ? prepResult.sources.length : 0)} duration=${prepDurationMs}ms`
    );
    this._log(
      'info',
      `[Context] estimated_tokens=${prepResult.total_estimated_tokens || 0} truncated=${Boolean(prepResult.truncated)}`
    );

    // 3. Grounded Abstention: Do NOT invoke Qwen3 if Python determines evidence is insufficient
    if (!prepResult.can_answer) {
      this._log('info', `[Abstention] grounded abstention: ${prepResult.abstention_reason}`);
      return {
        ok: true,
        can_answer: false,
        answer: prepResult.abstention_reason || "I couldn't find sufficient information in the indexed documents to answer this confidently.",
        raw_answer: null,
        citations: [],
        sources: prepResult.sources || [],
        retrieval_mode: prepResult.retrieval_mode || 'none',
        truncated: Boolean(prepResult.truncated),
      };
    }

    // 4. Verify Local Qwen3 Runtime Availability
    if (!this.runtime) {
      this._log('warn', '[Runtime] Local AI runtime instance is null/missing');
      return {
        ok: false,
        error: 'The local AI runtime is not available. Please start the local runtime in Settings > Models.',
        can_answer: true,
        answer: null,
        citations: [],
        sources: prepResult.sources || [],
      };
    }

    const status = typeof this.runtime.status === 'function' ? this.runtime.status() : null;
    if (status && status.state === 'none') {
      this._log('warn', '[Runtime] Model state is none (not installed)');
      return {
        ok: false,
        error: 'No local AI model is installed. Please download a model in Settings > Models.',
        can_answer: true,
        answer: null,
        citations: [],
        sources: prepResult.sources || [],
      };
    }

    // 5. Exclusive Qwen3 Generation via runtime.exclusive()
    let rawAnswer = '';
    let ttftMs = null;
    let genDurationMs = null;
    try {
      const exclusiveRunner = this.runtime.exclusive || this.runtime.use;
      const lockStart = Date.now();
      rawAnswer = await exclusiveRunner.call(this.runtime, async (endpoint) => {
        const lockAcquiredMs = Date.now() - lockStart;
        if (!endpoint || !endpoint.baseUrl) {
          throw new Error('Local AI endpoint is not ready');
        }

        this._log('info', `[Runtime] exclusive lock acquired in ${lockAcquiredMs}ms, model=${endpoint.model}, baseUrl=${endpoint.baseUrl}`);

        // Invalidate slot holds so custom RAG prompt does not contaminate agent instructions cache
        this.runtime.slotHolds = null;

        const messages = [
          { role: 'system', content: prepResult.system_prompt },
          { role: 'user', content: prepResult.user_prompt },
        ];

        const requestBody = {
          model: endpoint.model,
          messages,
          temperature: 0.0,
          top_p: 0.8,
          max_tokens: maxTokens,
          stream: true,
          stream_options: { include_usage: true },
          return_progress: true,
        };

        const genStartTime = Date.now();
        this._log('info', `[Generation] starting at ${new Date(genStartTime).toISOString()}, stream=true, stallMs=${stallMs}, max_tokens=${maxTokens}`);

        const res = await this.localPostFn(`${endpoint.baseUrl}/v1/chat/completions`, {
          key: endpoint.apiKey,
          signal: options.signal,
          waiting: () => Boolean(this.runtime && this.runtime.preparing),
          body: requestBody,
          stallMs,
        });

        if (!res.ok) {
          let errorDetail = '';
          try {
            const errJson = await res.json();
            errorDetail = (errJson.error && errJson.error.message) || JSON.stringify(errJson.error);
          } catch {}
          if (res.status === 400 && (errorDetail.includes('context') || errorDetail.includes('maximum context length') || errorDetail.includes('too large'))) {
            const err = new Error('The document context is too large for the local AI model. Try asking a more specific question.');
            err.code = 'CONTEXT_TOO_LARGE';
            throw err;
          }
          throw new Error(`Local model generation failed (${res.status})${errorDetail ? `: ${errorDetail}` : ''}`);
        }

        let firstTokenTime = null;
        let answerText = '';

        if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
          const streamData = await readStream(
            res,
            (accumulatedText) => {
              if (firstTokenTime === null) {
                firstTokenTime = Date.now();
                ttftMs = firstTokenTime - genStartTime;
                this._log('info', `[Generation] time-to-first-token: ${ttftMs}ms`);
              }
              answerText = accumulatedText;
            },
            (progress) => {
              this._log('debug', `[Generation] prompt progress: ${JSON.stringify(progress)}`);
            }
          );
          const choice = streamData.choices && streamData.choices[0];
          const content = choice && choice.message && choice.message.content;
          answerText = typeof content === 'string' ? content : answerText;
        } else {
          // Fallback for mocked non-stream test responses
          const data = await res.json().catch(() => ({}));
          const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
          answerText = typeof content === 'string' ? content : '';
          firstTokenTime = Date.now();
          ttftMs = firstTokenTime - genStartTime;
        }

        genDurationMs = Date.now() - genStartTime;
        this._log('info', `[Generation] completed in ${genDurationMs}ms (ttft=${ttftMs}ms, raw_length=${answerText.length})`);
        return answerText;
      });
    } catch (err) {
      this._log('error', `Qwen3 generation failed: ${err.message}`);

      let userError = `Generation error: ${err.message}`;
      if (err.stalled || (err.message && err.message.includes('stopped making progress'))) {
        userError = 'Generation timeout: The local AI stopped responding during prompt evaluation or generation.';
      } else if (err.code === 'CONTEXT_TOO_LARGE' || (err.message && err.message.includes('context is too large'))) {
        userError = 'The document context is too large for the local AI model. Try asking a more specific question.';
      } else if (err.code === 'RUNTIME_BUSY' || (err.message && err.message.includes('busy'))) {
        userError = 'The local AI is currently busy with another task. Please try again in a moment.';
      } else if (err.message && (err.message.includes('not ready') || err.message.includes('ECONNREFUSED') || err.message.includes('not running'))) {
        userError = 'The local AI is not running. Please start the local runtime in Settings > Models.';
      }

      return {
        ok: false,
        error: userError,
        can_answer: true,
        answer: null,
        citations: [],
        sources: prepResult.sources || [],
      };
    }

    if (!rawAnswer || !rawAnswer.trim()) {
      return {
        ok: false,
        error: 'Local AI generated an empty response.',
        can_answer: true,
        answer: null,
        citations: [],
        sources: prepResult.sources || [],
      };
    }

    // 6. Finalize answer and validate citations through Python bridge
    let finalizeResult = null;
    const citeStart = Date.now();
    try {
      finalizeResult = await this.bridge.request('finalize_answer', {
        raw_answer: rawAnswer,
        sources: prepResult.sources || [],
      });
    } catch (err) {
      this._log('error', `Bridge finalize_answer failed: ${err.message}`);
      // Fallback: return raw answer if citation validation bridge call fails
      return {
        ok: true,
        can_answer: true,
        answer: rawAnswer,
        raw_answer: rawAnswer,
        citations: [],
        invalid_citations: [],
        sources: prepResult.sources || [],
        retrieval_mode: prepResult.retrieval_mode,
        truncated: Boolean(prepResult.truncated),
        warning: `Citation validation unavailable: ${err.message}`,
      };
    }

    const citeDurationMs = Date.now() - citeStart;
    this._log(
      'info',
      `[Citations] validated in ${citeDurationMs}ms: valid=${(finalizeResult.valid_citations || []).length}, invalid=${(finalizeResult.invalid_citations || []).length}`
    );

    // 7. Return structured, verified response
    return {
      ok: true,
      can_answer: true,
      answer: finalizeResult.answer,
      raw_answer: rawAnswer,
      citations: finalizeResult.valid_citations || [],
      invalid_citations: finalizeResult.invalid_citations || [],
      sources: prepResult.sources || [],
      retrieval_mode: prepResult.retrieval_mode,
      truncated: Boolean(prepResult.truncated),
    };
  }

  _log(level, msg) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level](`[RAGOrchestrator] ${msg}`);
    }
  }
}

module.exports = {
  RAGOrchestrator,
  MAX_QUERY_LENGTH,
  DEFAULT_MAX_GENERATION_TOKENS,
  DEFAULT_GENERATION_TIMEOUT_MS,
};

