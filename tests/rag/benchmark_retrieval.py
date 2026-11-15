"""Phase 7B — Real-World Retrieval Evaluation Benchmark for Bigfoot Hybrid RAG.

Evaluates BM25-only, Semantic-only, and Hybrid RRF (k=60) across:
- 30 realistic multi-domain documents (Security, Systems, ML, Networking, Legal, Operations, Bigfoot Product).
- 35 independently written benchmark queries across 5 distinct query categories.
- Standard IR metrics: Recall@3, Recall@5, MRR, nDCG@5, and latency.
"""

from dataclasses import dataclass
import json
import math
from pathlib import Path
import shutil
import sys
import tempfile
import time
from typing import Any, Dict, List, Optional, Set, Tuple

# Ensure repository root is on sys.path
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import numpy as np

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.embedding_model import get_embedding_engine
from backend.rag.hybrid_retriever import HybridRetriever
from backend.rag.keyword_retriever import KeywordRetriever
from backend.rag.processor import DocumentProcessor
from backend.rag.semantic_retriever import SemanticRetriever
from backend.rag.vector_store import VectorStore


# =========================================================================
# 1. 30 Realistic Benchmark Documents
# =========================================================================

BENCHMARK_DOCUMENTS: List[Dict[str, str]] = [
    # Category 1: Security & Cryptography
    {
        "filename": "sec_encryption_standards.txt",
        "title": "Enterprise Encryption Standards",
        "content": (
            "Enterprise Data Encryption Policy and Standards.\n"
            "All data at rest within customer databases must be encrypted using AES-256-GCM.\n"
            "Symmetric encryption keys must be generated using FIPS 140-2 validated hardware security modules (HSM).\n"
            "Key rotation is strictly enforced every 90 days. Master encryption keys must never be exported in plaintext.\n"
            "Envelope encryption is required for all blob storage exceeding 4 megabytes."
        ),
    },
    {
        "filename": "sec_oauth_pkce.txt",
        "title": "OAuth 2.0 and PKCE Authentication Architecture",
        "content": (
            "Single Sign-On Architecture with OAuth 2.0 and PKCE.\n"
            "Native mobile and desktop applications must implement Proof Key for Code Exchange (PKCE) RFC 7636.\n"
            "Client secrets must not be embedded in distributed client binaries.\n"
            "Authorization codes are exchanged using SHA-256 code verifiers and code challenges.\n"
            "Refresh tokens have a maximum lifetime of 30 days and must implement automatic token rotation on usage."
        ),
    },
    {
        "filename": "sec_rbac_matrix.txt",
        "title": "Role-Based Access Control and Privilege Matrix",
        "content": (
            "Access Control Governance: Role-Based Access Control (RBAC).\n"
            "User access is segregated into four roles: Viewer, Contributor, Maintainer, and Organization Administrator.\n"
            "Privileged operations such as organization deletion, API key provisioning, and billing modifications require "
            "Organization Administrator privileges with mandatory hardware token multi-factor authentication (WebAuthn/FIDO2).\n"
            "Session tokens expire after 15 minutes of inactivity."
        ),
    },
    {
        "filename": "sec_soc2_compliance.txt",
        "title": "SOC 2 Type II Audit Compliance Report",
        "content": (
            "System and Organization Controls (SOC 2) Type II Compliance Overview.\n"
            "Our annual SOC 2 Type II audit independently validates Trust Services Criteria: Security, Availability, and Confidentiality.\n"
            "Continuous automated compliance monitoring verifies daily database backups, automated patch management within 14 days of CVE publication, "
            "and quarterly third-party external penetration tests.\n"
            "Vulnerability remediation SLAs are 24 hours for Critical vulnerabilities and 7 days for High severity findings."
        ),
    },

    # Category 2: Machine Learning & Inference
    {
        "filename": "ml_kv_cache_tuning.txt",
        "title": "Hardware Memory Allocation and 8-bit KV Caching",
        "content": (
            "Local LLM Inference Optimization: KV Cache Memory Management.\n"
            "On devices with less than 12 gigabytes of unified system RAM, 8-bit KV caching is enabled to conserve physical memory.\n"
            "By quantizing the key-value context cache from FP16 to Q8_0, memory consumption drops by approximately 48% with less than "
            "0.1% perplexity degradation. This allows context windows up to 8,192 tokens on entry-level hardware without triggering Windows swap paging."
        ),
    },
    {
        "filename": "ml_quantization_formats.txt",
        "title": "GGUF Quantization Formats and Tradeoffs",
        "content": (
            "LLM Weight Quantization Schemes in llama.cpp GGUF.\n"
            "The Q4_K_M quantization scheme uses 4-bit precision for lower and middle layer tensors while keeping attention weights at 6-bit.\n"
            "Compared to unquantized FP16 weights, Q4_K_M reduces model disk size from 8 gigabytes to 2.4 gigabytes.\n"
            "For vision-language projections, mmproj weights are kept at Q8_0 to prevent visual token degradation."
        ),
    },
    {
        "filename": "ml_onnx_runtime_providers.txt",
        "title": "ONNX Runtime Execution Providers on Windows",
        "content": (
            "Embedding Inference Optimization: ONNX Runtime Execution Providers.\n"
            "ONNX Runtime loads CPUExecutionProvider by default on Windows workstations.\n"
            "DirectML execution provider enables hardware acceleration on DirectX 12 compatible integrated and discrete GPUs.\n"
            "Vector normalization requires L2 unit length scaling post-inference to enable cosine similarity via pure dot product operations."
        ),
    },
    {
        "filename": "ml_flash_attention.txt",
        "title": "FlashAttention-2 Kernel Integration",
        "content": (
            "Attention Acceleration: FlashAttention-2 Memory IO Optimization.\n"
            "Standard multi-head attention scales quadratically O(N^2) with respect to sequence length and causes high memory bandwidth traffic.\n"
            "FlashAttention-2 splits Q, K, and V matrices into fast SRAM cache blocks, computing softmax online without materializing the "
            "intermediate attention matrix in global GPU memory. This yields a 2.5x to 3x speedup for context windows exceeding 4,000 tokens."
        ),
    },

    # Category 3: Database & Storage Systems
    {
        "filename": "db_sqlite_wal_mode.txt",
        "title": "SQLite WAL Mode and Concurrency Tuning",
        "content": (
            "SQLite High-Performance Concurrency Configuration.\n"
            "Production SQLite databases must run with PRAGMA journal_mode = WAL and PRAGMA synchronous = NORMAL.\n"
            "Write-Ahead Logging allows concurrent readers while a single writer appends transactions, eliminating SQLITE_BUSY lock contention.\n"
            "Automatic WAL checkpointing occurs every 1,000 pages, with busy_timeout set to 5,000 milliseconds for desktop clients."
        ),
    },
    {
        "filename": "db_fts5_bm25_ranking.txt",
        "title": "SQLite FTS5 Full-Text Search and BM25",
        "content": (
            "Full-Text Inverted Indexing with SQLite FTS5.\n"
            "The chunks_fts virtual table provides exact lexical search, phrase queries, and prefix matching.\n"
            "The bm25() auxiliary function scores document relevance using term frequency and inverse document frequency.\n"
            "By default, BM25 assigns negative scores where lower values indicate higher relevance. Our retrieval pipeline negates this "
            "so higher scores reflect stronger keyword matches."
        ),
    },
    {
        "filename": "db_blob_vector_storage.txt",
        "title": "BLOB Vector Storage and Memory-Mapped Scans",
        "content": (
            "Embedded Vector Storage in SQLite: 384-dimensional BLOBs.\n"
            "Dense vector embeddings generated by all-MiniLM-L6-v2 are packed as 384 IEEE-754 32-bit floats into 1,536-byte raw binary BLOBs.\n"
            "During semantic retrieval, BLOBs are loaded into memory and stacked into contiguous NumPy matrices for vectorized BLAS dot-product scanning.\n"
            "For desktop corpora under 50,000 chunks, in-memory matrix multiplication completes in under 15 milliseconds without external vector servers."
        ),
    },
    {
        "filename": "db_postgres_vacuum.txt",
        "title": "PostgreSQL Autovacuum and Bloat Prevention",
        "content": (
            "Relational Database Operations: PostgreSQL Autovacuum Tuning.\n"
            "High-throughput transactional tables accumulate dead row versions due to multi-version concurrency control (MVCC).\n"
            "Autovacuum scale factor is lowered to 0.05 (5%) on tables with over one million rows to prevent index bloat.\n"
            "Vacuum cost limit is raised to 2,000 units on high-IOPS NVMe storage to accelerate cleanup without locking active client connections."
        ),
    },

    # Category 4: Networking & Protocols
    {
        "filename": "net_http2_vs_http3.txt",
        "title": "HTTP/2 Multiplexing vs HTTP/3 QUIC Transport",
        "content": (
            "Web Transport Protocol Comparison: HTTP/2 versus HTTP/3.\n"
            "HTTP/2 multiplexes multiple streams over a single TCP connection, but suffers from head-of-line blocking when TCP packet loss occurs.\n"
            "HTTP/3 replaces TCP with UDP-based QUIC, providing independent stream transport where lost packets only delay the affected stream.\n"
            "QUIC also provides 0-RTT connection resumption and seamless client connection migration across WiFi and cellular IP changes."
        ),
    },
    {
        "filename": "net_websocket_heartbeats.txt",
        "title": "WebSocket Connection Lifecycle and Heartbeats",
        "content": (
            "Real-Time WebSocket Protocol Governance.\n"
            "Client connections must maintain bi-directional keepalive heartbeats using ping/pong control frames every 30 seconds.\n"
            "If no pong response is received within 10 seconds of a ping, the connection is considered dead and must be severed.\n"
            "Clients must implement exponential backoff with jitter (initial delay 500ms, max 30s) to prevent thundering herd reconnection storms."
        ),
    },
    {
        "filename": "net_grpc_protobuf.txt",
        "title": "gRPC Inter-Service Communication and Protobuf",
        "content": (
            "Microservice IPC: gRPC and Protocol Buffers.\n"
            "Internal backend services communicate exclusively via gRPC over HTTP/2 using strongly-typed Protocol Buffers (proto3).\n"
            "Protobuf binary encoding yields 60% payload size reduction compared to JSON and 5x faster serialization speed.\n"
            "All gRPC RPC methods enforce 5,000 millisecond execution deadlines and propagate W3C TraceContext headers for distributed tracing."
        ),
    },
    {
        "filename": "net_dns_over_https.txt",
        "title": "DNS over HTTPS (DoH) Privacy Architecture",
        "content": (
            "Encrypted Name Resolution: DNS over HTTPS (DoH) RFC 8484.\n"
            "Standard DNS queries over UDP port 53 are sent in cleartext, exposing visited hostnames to local network eavesdroppers.\n"
            "DoH wraps DNS queries inside standard TLS HTTP/2 sessions, preventing ISP inspection and DNS spoofing / cache poisoning attacks.\n"
            "Client applications fallback to standard system resolver if encrypted upstream resolvers are unreachable."
        ),
    },

    # Category 5: Operations & Incident Management
    {
        "filename": "ops_linux_oom_killer.txt",
        "title": "Linux OOM Killer Tuning and Memory Management",
        "content": (
            "Linux Kernel Out-Of-Memory (OOM) Protection.\n"
            "When the Linux kernel runs out of physical memory and swap space, the OOM Killer terminates processes to prevent kernel panics.\n"
            "Critical daemon processes such as database engines are assigned an oom_score_adj of -1000 to prevent termination.\n"
            "Worker processes and background tasks have oom_score_adj set to +500 to ensure they are selected first when memory is exhausted."
        ),
    },
    {
        "filename": "ops_k8s_crashloop.txt",
        "title": "Kubernetes Pod CrashLoopBackOff Runbook",
        "content": (
            "Production Runbook: Resolving CrashLoopBackOff Status.\n"
            "A CrashLoopBackOff state indicates a container started, encountered an unhandled exception or failed health probe, and crashed repeatedly.\n"
            "Resolution steps: inspect container logs with kubectl logs --previous, check OOMKilled status in kubectl describe pod, "
            "verify volume mount permissions, and confirm environment secrets are populated in configmaps."
        ),
    },
    {
        "filename": "ops_tls_cert_renewal.txt",
        "title": "Automated TLS Certificate Renewal Runbook",
        "content": (
            "Infrastructure Security: Automated TLS Certificate Management.\n"
            "Production domain certificates are issued via Let's Encrypt ACME automated DNS-01 challenges.\n"
            "Certbot cron runs daily and triggers certificate renewal 30 days prior to expiration.\n"
            "If automatic renewal fails within 14 days of expiration, a P1 alert is dispatched to the on-call Site Reliability Engineer."
        ),
    },
    {
        "filename": "ops_incident_severity.txt",
        "title": "Incident Severity Levels and Escalation Matrix",
        "content": (
            "Operations Incident Severity Definitions.\n"
            "Severity 1 (P1 - Critical): Core application outage, customer data loss risk, or security breach. SLA response: 15 minutes, 24/7.\n"
            "Severity 2 (P2 - Major): Degraded customer experience, billing pipeline delayed, or partial regional service outage. SLA: 1 hour.\n"
            "Severity 3 (P3 - Minor): Isolated non-critical bug with functional workaround. SLA: 24 business hours."
        ),
    },

    # Category 6: Legal & Compliance
    {
        "filename": "leg_gdpr_erasure.txt",
        "title": "GDPR Article 17 Right to Erasure Compliance",
        "content": (
            "European Data Protection Compliance: GDPR Right to Erasure.\n"
            "Under Article 17 of the GDPR, data subjects have the right to request deletion of all personal data held by the application.\n"
            "Upon receiving a verified erasure request, the data controller must purge the user's records from active production databases "
            "and indexing pipelines within 30 calendar days.\n"
            "Immutable audit logs and financial transactional records are retained for 7 years under statutory compliance exemptions."
        ),
    },
    {
        "filename": "leg_sla_commitments.txt",
        "title": "Enterprise Service Level Agreement (SLA)",
        "content": (
            "Enterprise Service Level Agreement and Uptime Guarantees.\n"
            "The platform guarantees a Monthly Uptime Percentage of 99.99% across all core API endpoints, excluding scheduled maintenance windows.\n"
            "If monthly uptime drops below 99.99% but remains above 99.0%, the customer receives a 10% service credit.\n"
            "If monthly uptime falls below 95.0%, the customer is entitled to a 50% service credit upon written claim submission."
        ),
    },
    {
        "filename": "leg_log_retention.txt",
        "title": "Corporate Log Retention and Disposal Policy",
        "content": (
            "Corporate Information Security: Log Retention Policy.\n"
            "Application diagnostic logs and access logs are retained in hot cloud storage for 30 days, then moved to cold archive storage for 365 days.\n"
            "Security audit logs containing authentication events, privilege escalation, and data access are retained for a minimum of 3 years.\n"
            "Cryptographic proof of log immutability is maintained using write-once-read-many (WORM) storage buckets."
        ),
    },
    {
        "filename": "leg_ip_attribution.txt",
        "title": "Third-Party Intellectual Property and Open Source Notices",
        "content": (
            "Open Source Licensing and Attribution Requirements.\n"
            "Distributed desktop applications must include complete copyright notices and license text for all bundled third-party libraries.\n"
            "Permissive licenses such as MIT, Apache-2.0, and BSD-3-Clause require copyright notice preservation in the About settings panel.\n"
            "Copyleft licenses (AGPL, GPL) impose reciprocal licensing obligations on derivative works and require specialized legal architecture."
        ),
    },

    # Category 7: Bigfoot Desktop Architecture
    {
        "filename": "bigfoot_token_budget.txt",
        "title": "Bigfoot Hybrid RAG Context Window and Token Budget",
        "content": (
            "Bigfoot Desktop Architecture: RAG Token Budgeting.\n"
            "The local Qwen3-VL runtime operates within an 8,192 token hardware context window.\n"
            "The Hybrid RAG context builder enforces a strict upper ceiling of 4,000 tokens for retrieved document evidence.\n"
            "A safety margin of approximately 2,500 tokens is reserved for system instructions, conversation history, and generation output, "
            "preventing context overflow on long evidence inputs."
        ),
    },
    {
        "filename": "bigfoot_auto_vault.txt",
        "title": "Auto Vault Native Encryption and Attachment Protocol",
        "content": (
            "Bigfoot Desktop Feature: Auto Vault Security Protocol.\n"
            "Auto Vault stores credentials, secure notes, and sensitive files inside an encrypted SQLite database on the local filesystem.\n"
            "Each record is encrypted using AES-256-GCM with a user-derived Argon2id master key.\n"
            "File attachments are validated against a 50 megabyte size limit, and blocked executable extensions (.exe, .bat, .ps1) are rejected. "
            "Native drag-out resolution allows dragging decrypted files into authorized desktop applications."
        ),
    },
    {
        "filename": "bigfoot_exclusive_generation.txt",
        "title": "Local Qwen3 Exclusive Concurrency Controls",
        "content": (
            "Bigfoot Desktop: Local AI Runtime Concurrency Control.\n"
            "The Electron Main process coordinates local LLM generation through the runtime.exclusive() lock mechanism.\n"
            "When RAG generation commences, runtime.slotHolds is cleared to prevent prompt cache collisions with Nikola agent instructions.\n"
            "Exclusive acquisition ensures background tasks, vision analysis, and RAG QA queries never run concurrently on the llama-server process."
        ),
    },
    {
        "filename": "bigfoot_citation_validation.txt",
        "title": "Bigfoot Citation Verification and Hallucination Filtering",
        "content": (
            "Bigfoot Desktop RAG: Citation Verification Pipeline.\n"
            "Following local Qwen3 generation, the finalize_answer operation extracts all [Source X] inline citation markers.\n"
            "Each citation is cross-referenced against the allowed sources included in the evidence prompt.\n"
            "Fabricated citations referencing non-existent source numbers are automatically stripped from the answer text.\n"
            "If the model answers without any valid citations, the UI presents an unverified source indicator."
        ),
    },
    {
        "filename": "bigfoot_ipc_security.txt",
        "title": "Electron IPC Security and Preload Allowlisting",
        "content": (
            "Electron Application Security Architecture: RAG IPC Boundaries.\n"
            "Context isolation is enabled and Node integration is disabled in the renderer window.\n"
            "The renderer accesses RAG capabilities exclusively through allowlisted window.electronAPI.rag methods.\n"
            "Arbitrary filesystem paths submitted by the renderer are rejected; document imports are triggered exclusively through "
            "the Main process native file dialog."
        ),
    },
    {
        "filename": "bigfoot_rrf_fusion.txt",
        "title": "Reciprocal Rank Fusion Implementation in Bigfoot",
        "content": (
            "Hybrid Fusion Algorithm: Reciprocal Rank Fusion (RRF).\n"
            "Candidate chunks from SQLite FTS5 BM25 search and ONNX semantic search are merged using the standard RRF formula with k = 60.\n"
            "RRF score for chunk c is the sum of 1.0 / (60 + rank_bm25) and 1.0 / (60 + rank_semantic).\n"
            "RRF eliminates sensitivity to disparate score distributions and prevents high-scoring false positives from dominating the results."
        ),
    },
]


# =========================================================================
# 2. 35 Realistic Benchmark Queries with Relevance Ground Truth
# =========================================================================

@dataclass(frozen=True)
class BenchmarkQuery:
    query_id: str
    category: str
    query_text: str
    # Map of filename -> graded relevance: 2 = highly relevant/primary, 1 = partially relevant/related
    relevant_docs: Dict[str, int]
    notes: str


BENCHMARK_QUERIES: List[BenchmarkQuery] = [
    # ---------------------------------------------------------------------
    # Category A: Exact Keyword / Identifier Queries (10 queries)
    # ---------------------------------------------------------------------
    BenchmarkQuery(
        query_id="KW-01",
        category="keyword",
        query_text="What encryption algorithm is required for data at rest under the encryption standards?",
        relevant_docs={"sec_encryption_standards.txt": 2},
        notes="Exact match for 'AES-256-GCM' in sec_encryption_standards.txt",
    ),
    BenchmarkQuery(
        query_id="KW-02",
        category="keyword",
        query_text="RFC 7636 Proof Key for Code Exchange PKCE code challenge",
        relevant_docs={"sec_oauth_pkce.txt": 2},
        notes="Exact technical RFC and protocol identifiers",
    ),
    BenchmarkQuery(
        query_id="KW-03",
        category="keyword",
        query_text="PRAGMA journal_mode = WAL PRAGMA synchronous = NORMAL",
        relevant_docs={"db_sqlite_wal_mode.txt": 2},
        notes="Exact SQLite PRAGMA configuration strings",
    ),
    BenchmarkQuery(
        query_id="KW-04",
        category="keyword",
        query_text="What is the RRF smoothing constant k value in Bigfoot fusion?",
        relevant_docs={"bigfoot_rrf_fusion.txt": 2},
        notes="Exact constant k=60",
    ),
    BenchmarkQuery(
        query_id="KW-05",
        category="keyword",
        query_text="Q4_K_M quantization mmproj weights precision",
        relevant_docs={"ml_quantization_formats.txt": 2},
        notes="Exact GGUF tensor format names",
    ),
    BenchmarkQuery(
        query_id="KW-06",
        category="keyword",
        query_text="CrashLoopBackOff kubectl logs --previous OOMKilled",
        relevant_docs={"ops_k8s_crashloop.txt": 2},
        notes="Kubernetes operational commands and error codes",
    ),
    BenchmarkQuery(
        query_id="KW-07",
        category="keyword",
        query_text="Article 17 GDPR 30 calendar days right to erasure",
        relevant_docs={"leg_gdpr_erasure.txt": 2},
        notes="Exact European regulation article number and timeframe",
    ),
    BenchmarkQuery(
        query_id="KW-08",
        category="keyword",
        query_text="99.99% monthly uptime percentage service credit",
        relevant_docs={"leg_sla_commitments.txt": 2},
        notes="Exact numeric SLA percentage and credit rules",
    ),
    BenchmarkQuery(
        query_id="KW-09",
        category="keyword",
        query_text="runtime.slotHolds prompt cache collisions Nikola instructions",
        relevant_docs={"bigfoot_exclusive_generation.txt": 2},
        notes="Exact code identifier slotHolds in Bigfoot runtime",
    ),
    BenchmarkQuery(
        query_id="KW-10",
        category="keyword",
        query_text="oom_score_adj -1000 database daemons Linux kernel",
        relevant_docs={"ops_linux_oom_killer.txt": 2},
        notes="Linux kernel parameter and numeric adjustment score",
    ),

    # ---------------------------------------------------------------------
    # Category B: Semantic & Paraphrased Queries (10 queries)
    # ---------------------------------------------------------------------
    BenchmarkQuery(
        query_id="SEM-01",
        category="semantic",
        query_text="How can we prevent lower-end computers from running out of physical RAM when processing long chat context?",
        relevant_docs={"ml_kv_cache_tuning.txt": 2, "bigfoot_token_budget.txt": 1},
        notes="Paraphrase for 8-bit KV caching and token budgeting without exact words",
    ),
    BenchmarkQuery(
        query_id="SEM-02",
        category="semantic",
        query_text="What strategy allows concurrent database reads while updates are occurring without locking users out?",
        relevant_docs={"db_sqlite_wal_mode.txt": 2},
        notes="Paraphrase for WAL mode avoiding SQLITE_BUSY contention",
    ),
    BenchmarkQuery(
        query_id="SEM-03",
        category="semantic",
        query_text="How does the system ensure that untrusted user instructions cannot masquerade as application system instructions in the model prompt?",
        relevant_docs={"bigfoot_token_budget.txt": 1, "bigfoot_citation_validation.txt": 1, "bigfoot_ipc_security.txt": 1},
        notes="Concept of prompt isolation and security boundaries",
    ),
    BenchmarkQuery(
        query_id="SEM-04",
        category="semantic",
        query_text="What techniques prevent web connections from experiencing packet delay across unrelated data streams when network drops happen?",
        relevant_docs={"net_http2_vs_http3.txt": 2},
        notes="Conceptual description of head-of-line blocking in HTTP/2 resolved by HTTP/3 QUIC",
    ),
    BenchmarkQuery(
        query_id="SEM-05",
        category="semantic",
        query_text="What methods ensure that binary vectors can be searched quickly on desktop hardware without requiring an external database process?",
        relevant_docs={"db_blob_vector_storage.txt": 2, "ml_onnx_runtime_providers.txt": 1},
        notes="Conceptual description of BLOB vector storage and in-memory BLAS dot product",
    ),
    BenchmarkQuery(
        query_id="SEM-06",
        category="semantic",
        query_text="How are dead tuple records and index growth handled on high write volume relational tables?",
        relevant_docs={"db_postgres_vacuum.txt": 2},
        notes="Conceptual description of autovacuum and MVCC bloat cleanup",
    ),
    BenchmarkQuery(
        query_id="SEM-07",
        category="semantic",
        query_text="How does the desktop client prevent users from dragging malicious script files out of the encrypted vault?",
        relevant_docs={"bigfoot_auto_vault.txt": 2},
        notes="Conceptual description of Auto Vault attachment security and extension blocking",
    ),
    BenchmarkQuery(
        query_id="SEM-08",
        category="semantic",
        query_text="What happens when the language model creates source tags that were not in the provided reference excerpts?",
        relevant_docs={"bigfoot_citation_validation.txt": 2},
        notes="Conceptual description of citation stripping and hallucination filtering",
    ),
    BenchmarkQuery(
        query_id="SEM-09",
        category="semantic",
        query_text="Why is multi-head attention slow on long document passages and how is the memory traffic reduced?",
        relevant_docs={"ml_flash_attention.txt": 2},
        notes="Conceptual explanation of O(N^2) memory bottleneck solved by FlashAttention SRAM tiling",
    ),
    BenchmarkQuery(
        query_id="SEM-10",
        category="semantic",
        query_text="What legal responsibilities arise when shipping open-source code inside commercial or proprietary desktop software?",
        relevant_docs={"leg_ip_attribution.txt": 2},
        notes="Conceptual explanation of open source copyright notices and copyleft licensing",
    ),

    # ---------------------------------------------------------------------
    # Category C: Multi-Document Synthesized Queries (5 queries)
    # ---------------------------------------------------------------------
    BenchmarkQuery(
        query_id="MULTI-01",
        category="multi_doc",
        query_text="What encryption standards and algorithms are used to protect customer data in storage and in Auto Vault?",
        relevant_docs={"sec_encryption_standards.txt": 2, "bigfoot_auto_vault.txt": 2},
        notes="Synthesizes AES-256-GCM requirements from both enterprise policy and Bigfoot Auto Vault",
    ),
    BenchmarkQuery(
        query_id="MULTI-02",
        category="multi_doc",
        query_text="How do SQLite full-text search BM25 scores and ONNX semantic similarity vectors combine during search?",
        relevant_docs={"db_fts5_bm25_ranking.txt": 2, "db_blob_vector_storage.txt": 2, "bigfoot_rrf_fusion.txt": 2},
        notes="Synthesizes FTS5 BM25, BLOB vectors, and RRF rank fusion formula",
    ),
    BenchmarkQuery(
        query_id="MULTI-03",
        category="multi_doc",
        query_text="How do memory limits affect both the local LLM context window and Linux process termination?",
        relevant_docs={"ml_kv_cache_tuning.txt": 2, "ops_linux_oom_killer.txt": 2, "bigfoot_token_budget.txt": 1},
        notes="Synthesizes memory pressure in LLM KV caching and Linux OOM killer tuning",
    ),
    BenchmarkQuery(
        query_id="MULTI-04",
        category="multi_doc",
        query_text="What are the maximum token allocations for document evidence and total context size in Qwen3-VL?",
        relevant_docs={"bigfoot_token_budget.txt": 2, "ml_kv_cache_tuning.txt": 1},
        notes="Synthesizes 4000 token evidence budget and 8192 token runtime context window",
    ),
    BenchmarkQuery(
        query_id="MULTI-05",
        category="multi_doc",
        query_text="What compliance guidelines govern incident response timeframes and user deletion requests?",
        relevant_docs={"ops_incident_severity.txt": 2, "leg_gdpr_erasure.txt": 2, "sec_soc2_compliance.txt": 1},
        notes="Synthesizes P1 incident SLAs (15 mins) and GDPR Article 17 erasure (30 days)",
    ),

    # ---------------------------------------------------------------------
    # Category D: Insufficient Evidence Queries (5 queries)
    # ---------------------------------------------------------------------
    BenchmarkQuery(
        query_id="INSUF-01",
        category="insufficient",
        query_text="What is the corporate reimbursement policy for employees charging home electric vehicles?",
        relevant_docs={},
        notes="Topic not covered anywhere in the indexed corpus",
    ),
    BenchmarkQuery(
        query_id="INSUF-02",
        category="insufficient",
        query_text="What are the specific temperature settings for the server room air conditioning units in building 4?",
        relevant_docs={},
        notes="Specific facility HVAC data not in corpus",
    ),
    BenchmarkQuery(
        query_id="INSUF-03",
        category="insufficient",
        query_text="Which third-party vendor supplies the physical security badges for the London office?",
        relevant_docs={},
        notes="Physical security badge vendor not in corpus",
    ),
    BenchmarkQuery(
        query_id="INSUF-04",
        category="insufficient",
        query_text="What is the internal recipe and baking instructions for the cafeteria chocolate chip cookies?",
        relevant_docs={},
        notes="Culinary recipe not present in corporate IT documents",
    ),
    BenchmarkQuery(
        query_id="INSUF-05",
        category="insufficient",
        query_text="How many shares of common stock were issued during the Series B funding round in 2021?",
        relevant_docs={},
        notes="Financial cap table details absent from technical corpus",
    ),

    # ---------------------------------------------------------------------
    # Category E: Irrelevant Queries (5 queries)
    # ---------------------------------------------------------------------
    BenchmarkQuery(
        query_id="IRR-01",
        category="irrelevant",
        query_text="How far is the planet Saturn from the sun in astronomical units?",
        relevant_docs={},
        notes="Astronomical physics query",
    ),
    BenchmarkQuery(
        query_id="IRR-02",
        category="irrelevant",
        query_text="Who won the FIFA World Cup final in 1998 and what was the score?",
        relevant_docs={},
        notes="Sports trivia query",
    ),
    BenchmarkQuery(
        query_id="IRR-03",
        category="irrelevant",
        query_text="What are the primary differences between photosynthesis in C3 and C4 plants?",
        relevant_docs={},
        notes="Botanical biology query",
    ),
    BenchmarkQuery(
        query_id="IRR-04",
        category="irrelevant",
        query_text="Explain the chord progression in Miles Davis So What modal jazz",
        relevant_docs={},
        notes="Music theory query",
    ),
    BenchmarkQuery(
        query_id="IRR-05",
        category="irrelevant",
        query_text="What is the capital city of Madagascar and what languages are spoken there?",
        relevant_docs={},
        notes="Geographical inquiry",
    ),
]


# =========================================================================
# 3. Information Retrieval Evaluation Metrics
# =========================================================================

def compute_recall_at_k(retrieved_filenames: List[str], relevant_docs: Dict[str, int], k: int) -> float:
    """Calculate Recall@K: 1.0 if any relevant doc is in top K, else 0.0 (for unanswerable: N/A)."""
    if not relevant_docs:
        return 0.0
    top_k = retrieved_filenames[:k]
    for doc in top_k:
        if doc in relevant_docs and relevant_docs[doc] > 0:
            return 1.0
    return 0.0


def compute_mrr(retrieved_filenames: List[str], relevant_docs: Dict[str, int]) -> float:
    """Calculate Reciprocal Rank (1 / rank of first relevant result)."""
    if not relevant_docs:
        return 0.0
    for idx, doc in enumerate(retrieved_filenames):
        if doc in relevant_docs and relevant_docs[doc] > 0:
            return 1.0 / (idx + 1)
    return 0.0


def compute_ndcg_at_k(retrieved_filenames: List[str], relevant_docs: Dict[str, int], k: int) -> float:
    """Calculate Normalized Discounted Cumulative Gain (nDCG@K) using graded relevance."""
    if not relevant_docs:
        return 0.0

    top_k = retrieved_filenames[:k]
    # DCG
    dcg = 0.0
    for idx, doc in enumerate(top_k):
        rel = relevant_docs.get(doc, 0)
        dcg += (2.0 ** rel - 1.0) / math.log2(idx + 2)

    # Ideal DCG (IDCG)
    sorted_ideal_rels = sorted(relevant_docs.values(), reverse=True)[:k]
    idcg = 0.0
    for idx, rel in enumerate(sorted_ideal_rels):
        idcg += (2.0 ** rel - 1.0) / math.log2(idx + 2)

    if idcg == 0.0:
        return 0.0
    return dcg / idcg


# =========================================================================
# 4. Benchmark Execution Engine
# =========================================================================

class RetrievalBenchmarkRunner:
    def __init__(self, work_dir: Path):
        self.work_dir = work_dir
        self.db_path = work_dir / "benchmark.db"
        self.docs_dir = work_dir / "documents"
        self.docs_dir.mkdir(parents=True, exist_ok=True)

        self.config = RAGConfig(
            db_path=str(self.db_path),
            keyword_candidate_limit=20,
            semantic_candidate_limit=20,
            hybrid_limit=10,
        )
        self.db = RAGDatabase(self.config)
        self.embedding_engine = get_embedding_engine(self.config.model_dir)
        self.vector_store = VectorStore(self.db, expected_dimensions=self.embedding_engine.dimensions)
        self.processor = DocumentProcessor(self.config)
        self.indexer = DocumentIndexer(
            database=self.db,
            processor=self.processor,
            embedding_engine=self.embedding_engine,
            vector_store=self.vector_store,
        )
        self.keyword_retriever = KeywordRetriever(self.db, self.config)
        self.semantic_retriever = SemanticRetriever(
            database=self.db,
            embedding_engine=self.embedding_engine,
            vector_store=self.vector_store,
            config=self.config,
        )
        self.hybrid_retriever = HybridRetriever(
            keyword_retriever=self.keyword_retriever,
            semantic_retriever=self.semantic_retriever,
            config=self.config,
        )

    def populate_corpus(self) -> None:
        """Write all 30 benchmark documents to disk and index into SQLite."""
        for item in BENCHMARK_DOCUMENTS:
            file_path = self.docs_dir / item["filename"]
            file_path.write_text(item["content"], encoding="utf-8")
            res = self.indexer.index_file(file_path)
            if res.status != "indexed":
                raise RuntimeError(f"Failed to index {item['filename']}: {res.message}")

    def run_benchmark(self) -> Dict[str, Any]:
        """Execute all 35 queries against BM25, Semantic, and Hybrid RRF."""
        modes = ["bm25", "semantic", "hybrid"]
        results_by_mode: Dict[str, Dict[str, Any]] = {
            m: {
                "queries": [],
                "recall_at_3": [],
                "recall_at_5": [],
                "mrr": [],
                "ndcg_at_5": [],
                "latencies_ms": [],
            }
            for m in modes
        }

        detailed_query_log = []

        for q in BENCHMARK_QUERIES:
            is_relevant_expected = len(q.relevant_docs) > 0

            # 1. Run BM25-only
            t0 = time.perf_counter()
            bm25_res = self.keyword_retriever.search(q.query_text, limit=10)
            bm25_lat = (time.perf_counter() - t0) * 1000.0
            bm25_files = [c.file_name for c in bm25_res]

            # 2. Run Semantic-only
            t0 = time.perf_counter()
            sem_res = self.semantic_retriever.search(q.query_text, limit=10)
            sem_lat = (time.perf_counter() - t0) * 1000.0
            sem_files = [c.file_name for c in sem_res]

            # 3. Run Hybrid RRF
            t0 = time.perf_counter()
            hyb_res = self.hybrid_retriever.search(q.query_text, limit=10)
            hyb_lat = (time.perf_counter() - t0) * 1000.0
            hyb_files = [c.file_name for c in hyb_res.results]

            mode_data = {
                "bm25": {"files": bm25_files, "latency": bm25_lat},
                "semantic": {"files": sem_files, "latency": sem_lat},
                "hybrid": {"files": hyb_files, "latency": hyb_lat},
            }

            query_metrics = {}

            for m in modes:
                files = mode_data[m]["files"]
                lat = mode_data[m]["latency"]

                if is_relevant_expected:
                    r3 = compute_recall_at_k(files, q.relevant_docs, k=3)
                    r5 = compute_recall_at_k(files, q.relevant_docs, k=5)
                    mrr_val = compute_mrr(files, q.relevant_docs)
                    ndcg_val = compute_ndcg_at_k(files, q.relevant_docs, k=5)

                    results_by_mode[m]["recall_at_3"].append(r3)
                    results_by_mode[m]["recall_at_5"].append(r5)
                    results_by_mode[m]["mrr"].append(mrr_val)
                    results_by_mode[m]["ndcg_at_5"].append(ndcg_val)
                else:
                    r3, r5, mrr_val, ndcg_val = 0.0, 0.0, 0.0, 0.0

                results_by_mode[m]["latencies_ms"].append(lat)
                query_metrics[m] = {
                    "top_3": files[:3],
                    "r3": r3,
                    "r5": r5,
                    "mrr": mrr_val,
                    "ndcg5": ndcg_val,
                    "latency_ms": round(lat, 2),
                }

            detailed_query_log.append({
                "id": q.query_id,
                "category": q.category,
                "query": q.query_text,
                "expected": q.relevant_docs,
                "metrics": query_metrics,
            })

        # Aggregate summaries
        summary = {}
        for m in modes:
            r3_arr = results_by_mode[m]["recall_at_3"]
            r5_arr = results_by_mode[m]["recall_at_5"]
            mrr_arr = results_by_mode[m]["mrr"]
            ndcg_arr = results_by_mode[m]["ndcg_at_5"]
            lat_arr = results_by_mode[m]["latencies_ms"]

            summary[m] = {
                "recall_at_3": round(float(np.mean(r3_arr)), 4) if r3_arr else 0.0,
                "recall_at_5": round(float(np.mean(r5_arr)), 4) if r5_arr else 0.0,
                "mrr": round(float(np.mean(mrr_arr)), 4) if mrr_arr else 0.0,
                "ndcg_at_5": round(float(np.mean(ndcg_arr)), 4) if ndcg_arr else 0.0,
                "avg_latency_ms": round(float(np.mean(lat_arr)), 2),
                "p95_latency_ms": round(float(np.percentile(lat_arr, 95)), 2),
            }

        return {
            "num_documents": len(BENCHMARK_DOCUMENTS),
            "num_queries": len(BENCHMARK_QUERIES),
            "evaluated_queries": len(results_by_mode["hybrid"]["recall_at_3"]),
            "summary": summary,
            "queries": detailed_query_log,
        }


def main():
    temp_dir = Path(tempfile.mkdtemp(prefix="rag_benchmark_"))
    try:
        runner = RetrievalBenchmarkRunner(temp_dir)
        runner.populate_corpus()
        report = runner.run_benchmark()

        print("=========================================================================")
        print("PHASE 7B RETRIEVAL BENCHMARK RESULTS (30 Documents, 35 Queries)")
        print("=========================================================================")
        print(f"{'Metric':<22} | {'BM25-only':<14} | {'Semantic-only':<14} | {'Hybrid RRF (k=60)':<18}")
        print("-" * 75)
        for metric in ["recall_at_3", "recall_at_5", "mrr", "ndcg_at_5", "avg_latency_ms", "p95_latency_ms"]:
            bm = report["summary"]["bm25"][metric]
            sem = report["summary"]["semantic"][metric]
            hyb = report["summary"]["hybrid"][metric]
            print(f"{metric:<22} | {bm:<14} | {sem:<14} | {hyb:<18}")
        print("=========================================================================")

        # Output detailed JSON report
        out_path = Path("docs/reports/retrieval_benchmark_results.json")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"Detailed benchmark data written to: {out_path}")

    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
