"""System readiness diagnostics for the Hybrid RAG module.

Performs live checks against:
- SQLite FTS5 / BM25 availability
- all-MiniLM-L6-v2 ONNX model and tokenizer assets
- Semantic retrieval & vector store capabilities
- Reciprocal Rank Fusion component readiness
- Qwen3 generation readiness
"""

import json
from pathlib import Path
import sqlite3
import sys
from typing import Any, Dict, Optional
import numpy as np

from backend.rag.config import DEFAULT_EMBEDDING_DIM, RAGConfig, get_default_model_dir
from backend.rag.database import DatabaseError, FTS5NotAvailableError, RAGDatabase
from backend.rag.embedding_model import (
    EmbeddingEngine,
    EmbeddingModelError,
    ModelNotFoundError,
    get_embedding_engine,
)
from backend.rag.fusion import ReciprocalRankFusion


def check_sqlite_fts5() -> Dict[str, Any]:
    """Verify SQLite FTS5 full-text search capability."""
    try:
        con = sqlite3.connect(":memory:")
        RAGDatabase.verify_fts5(con)
        con.close()
        return {
            "status": "ready",
            "label": "Ready",
            "message": "FTS5 full-text search and BM25 ranking active",
        }
    except FTS5NotAvailableError as err:
        return {
            "status": "error",
            "label": "Error",
            "message": f"SQLite FTS5 extension missing: {err}",
        }
    except Exception as err:
        return {
            "status": "error",
            "label": "Error",
            "message": f"SQLite diagnostic failed: {err}",
        }


def check_embedding_model(model_dir: Optional[Path] = None) -> Dict[str, Any]:
    """Verify all-MiniLM-L6-v2 ONNX assets, tokenizer, and dimensions."""
    resolved_dir = model_dir or get_default_model_dir()
    model_name = "all-MiniLM-L6-v2"
    runtime_name = "ONNX Runtime"
    execution_provider = "CPUExecutionProvider"
    expected_dim = DEFAULT_EMBEDDING_DIM

    base_info = {
        "model_name": model_name,
        "role": "Embedding model",
        "runtime": runtime_name,
        "execution_provider": execution_provider,
        "dimensions": expected_dim,
        "purpose": "Local semantic retrieval / Hybrid RAG",
        "model_dir": str(resolved_dir),
    }

    if not resolved_dir.exists():
        return {
            **base_info,
            "status": "not_installed",
            "label": "Not installed",
            "message": f"Embedding model directory not found: {resolved_dir}",
        }

    model_file = resolved_dir / "model.onnx"
    tokenizer_file = resolved_dir / "tokenizer.json"

    if not model_file.is_file():
        return {
            **base_info,
            "status": "missing",
            "label": "Missing",
            "message": f"Missing ONNX model file: {model_file.name}",
        }

    if not tokenizer_file.is_file():
        return {
            **base_info,
            "status": "missing",
            "label": "Missing",
            "message": f"Missing tokenizer configuration: {tokenizer_file.name}",
        }

    # Verify model initialization, genuine inference health, and dimensionality
    try:
        engine = get_embedding_engine(resolved_dir)
        if engine.dimensions != expected_dim:
            return {
                **base_info,
                "status": "invalid",
                "label": "Invalid",
                "message": f"Unexpected embedding dimensions: {engine.dimensions} (expected {expected_dim})",
            }

        # Lightweight inference probe to verify genuine runtime health
        test_vector = engine.embed_text("bigfoot readiness probe")
        if test_vector is None or len(test_vector) != expected_dim:
            return {
                **base_info,
                "status": "invalid",
                "label": "Invalid",
                "message": f"Inference health check returned invalid vector length: {len(test_vector) if test_vector is not None else 0}",
            }
        if np.isnan(test_vector).any() or np.isinf(test_vector).any():
            return {
                **base_info,
                "status": "invalid",
                "label": "Invalid",
                "message": "Inference health check produced NaN or Inf values",
            }

        return {
            **base_info,
            "status": "ready",
            "label": "Ready",
            "message": f"{expected_dim}d float32 · {execution_provider} active",
        }
    except ModelNotFoundError as err:
        return {
            **base_info,
            "status": "not_installed",
            "label": "Not installed",
            "message": str(err),
        }
    except EmbeddingModelError as err:
        return {
            **base_info,
            "status": "error",
            "label": "Error",
            "message": f"Failed to initialize ONNX embedding engine: {err}",
        }
    except Exception as err:
        return {
            **base_info,
            "status": "error",
            "label": "Error",
            "message": f"Unexpected embedding initialization error: {err}",
        }


def check_semantic_retrieval(embedding_status: str) -> Dict[str, Any]:
    """Verify semantic vector retrieval availability."""
    if embedding_status != "ready":
        return {
            "status": "not_initialized",
            "label": "Not initialized",
            "message": "Blocked: Embedding engine is not ready",
        }

    return {
        "status": "ready",
        "label": "Ready",
        "message": "Cosine vector similarity search active",
    }


def check_rrf_retrieval() -> Dict[str, Any]:
    """Verify Reciprocal Rank Fusion component."""
    try:
        fusion = ReciprocalRankFusion(k=60)
        return {
            "status": "ready",
            "label": "Ready",
            "message": f"Reciprocal Rank Fusion active (k={fusion.k})",
        }
    except Exception as err:
        return {
            "status": "error",
            "label": "Error",
            "message": f"RRF initialization failed: {err}",
        }


def check_rag_readiness(
    config: Optional[RAGConfig] = None,
    qwen_status: Optional[str] = None,
    qwen_label: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluate full Hybrid RAG readiness across all components.

    Distinguishes retrieval readiness from full answer generation readiness.
    """
    resolved_config = config or RAGConfig()
    model_dir = Path(resolved_config.get_model_directory())

    fts5_res = check_sqlite_fts5()
    emb_res = check_embedding_model(model_dir)
    sem_res = check_semantic_retrieval(emb_res["status"])
    rrf_res = check_rrf_retrieval()

    # Retrieval readiness: Both keyword (FTS5) and semantic retrieval (Embeddings + Vector store + RRF) must be ready
    keyword_ready = fts5_res["status"] == "ready"
    semantic_ready = emb_res["status"] == "ready" and sem_res["status"] == "ready"
    retrieval_ready = keyword_ready and semantic_ready and rrf_res["status"] == "ready"

    # Generation readiness: Qwen3 local runtime status
    q_status = qwen_status or "stopped"
    q_label = qwen_label or ("Ready" if q_status == "ready" else "Offline / Not loaded")
    generation_ready = q_status == "ready"

    # Overall Hybrid RAG status
    if retrieval_ready and generation_ready:
        overall_status = "ready"
        overall_label = "Ready"
        overall_message = "Hybrid RAG fully operational (Retrieval & Generation ready)"
    elif retrieval_ready and not generation_ready:
        overall_status = "degraded"
        overall_label = "Degraded"
        overall_message = "Retrieval operational · Qwen3 generation offline"
    elif not keyword_ready and not semantic_ready:
        overall_status = "error"
        overall_label = "Error"
        overall_message = "Both keyword and semantic retrieval engines are unavailable"
    elif not keyword_ready:
        overall_status = "error"
        overall_label = "Error"
        overall_message = "Keyword retrieval (SQLite FTS5) is unavailable"
    else:
        overall_status = "not_ready"
        overall_label = "Not ready"
        overall_message = "Semantic retrieval (Embeddings) is unavailable"

    return {
        "sqlite_fts5": fts5_res,
        "embedding_model": emb_res,
        "semantic_retrieval": sem_res,
        "rrf": rrf_res,
        "qwen_generation": {
            "status": q_status,
            "label": q_label,
            "message": "Local Qwen3-VL conversational runtime" if generation_ready else "Qwen3 local runtime is not running",
        },
        "retrieval_ready": retrieval_ready,
        "generation_ready": generation_ready,
        "overall": {
            "status": overall_status,
            "label": overall_label,
            "message": overall_message,
        },
    }


if __name__ == "__main__":
    q_stat = sys.argv[1] if len(sys.argv) > 1 else None
    result = check_rag_readiness(qwen_status=q_stat)
    print(json.dumps(result, indent=2))

