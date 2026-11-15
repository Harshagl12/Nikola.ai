"""Unit tests for Hybrid RAG readiness diagnostics and model lifecycle management."""

from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from backend.rag.config import RAGConfig, get_default_model_dir
from backend.rag.database import FTS5NotAvailableError
from backend.rag.embedding_model import (
    EmbeddingEngine,
    ModelNotFoundError,
    get_embedding_engine,
)
from backend.rag.readiness import (
    check_embedding_model,
    check_rag_readiness,
    check_rrf_retrieval,
    check_semantic_retrieval,
    check_sqlite_fts5,
)


def test_check_sqlite_fts5_success():
    """Verify that SQLite FTS5 capability check returns ready."""
    res = check_sqlite_fts5()
    assert res["status"] == "ready"
    assert res["label"] == "Ready"
    assert "FTS5" in res["message"]


def test_check_sqlite_fts5_error_handling():
    """Verify error handling when SQLite lacks FTS5 support."""
    with patch("backend.rag.database.RAGDatabase.verify_fts5", side_effect=FTS5NotAvailableError("FTS5 missing")):
        res = check_sqlite_fts5()
        assert res["status"] == "error"
        assert "missing" in res["message"].lower()


def test_check_embedding_model_vendor_assets():
    """Verify that the bundled all-MiniLM-L6-v2 ONNX assets pass readiness verification."""
    res = check_embedding_model()
    assert res["status"] == "ready"
    assert res["label"] == "Ready"
    assert res["model_name"] == "all-MiniLM-L6-v2"
    assert res["role"] == "Embedding model"
    assert res["runtime"] == "ONNX Runtime"
    assert res["execution_provider"] == "CPUExecutionProvider"
    assert res["dimensions"] == 384
    assert res["purpose"] == "Local semantic retrieval / Hybrid RAG"


def test_check_embedding_model_missing_directory(tmp_path: Path):
    """Verify that a nonexistent model directory reports not_installed."""
    nonexistent = tmp_path / "does_not_exist"
    res = check_embedding_model(nonexistent)
    assert res["status"] == "not_installed"
    assert res["label"] == "Not installed"


def test_check_embedding_model_missing_model_file(tmp_path: Path):
    """Verify that missing model.onnx reports missing status."""
    (tmp_path / "tokenizer.json").write_text("{}", encoding="utf-8")
    res = check_embedding_model(tmp_path)
    assert res["status"] == "missing"
    assert "model.onnx" in res["message"]


def test_check_embedding_model_missing_tokenizer_file(tmp_path: Path):
    """Verify that missing tokenizer.json reports missing status."""
    (tmp_path / "model.onnx").write_bytes(b"\x00" * 1024)
    res = check_embedding_model(tmp_path)
    assert res["status"] == "missing"
    assert "tokenizer.json" in res["message"]


def test_check_semantic_and_rrf_retrieval():
    """Verify semantic and RRF retrieval component checks."""
    assert check_semantic_retrieval("ready")["status"] == "ready"
    assert check_semantic_retrieval("not_installed")["status"] == "not_initialized"

    rrf_res = check_rrf_retrieval()
    assert rrf_res["status"] == "ready"
    assert "k=60" in rrf_res["message"]


def test_check_rag_readiness_degraded_when_qwen_offline():
    """Verify that overall status is degraded when retrieval is ready but Qwen3 is offline."""
    res = check_rag_readiness(qwen_status="stopped")
    assert res["retrieval_ready"] is True
    assert res["generation_ready"] is False
    assert res["overall"]["status"] == "degraded"
    assert res["overall"]["label"] == "Degraded"
    assert "retrieval operational" in res["overall"]["message"].lower()


def test_check_rag_readiness_ready_when_qwen_online():
    """Verify that overall status is ready when both retrieval and Qwen3 generation are ready."""
    res = check_rag_readiness(qwen_status="ready")
    assert res["retrieval_ready"] is True
    assert res["generation_ready"] is True
    assert res["overall"]["status"] == "ready"
    assert res["overall"]["label"] == "Ready"


def test_check_rag_readiness_not_ready_when_retrieval_unavailable(tmp_path: Path):
    """Verify that overall status is not ready if the embedding model is missing."""
    empty_cfg = RAGConfig(model_dir=tmp_path / "empty_dir")
    res = check_rag_readiness(config=empty_cfg, qwen_status="ready")
    assert res["retrieval_ready"] is False
    assert res["overall"]["status"] != "ready"


def test_get_embedding_engine_singleton_reuse():
    """Verify that get_embedding_engine reuses the cached instance across multiple invocations."""
    engine1 = get_embedding_engine()
    engine2 = get_embedding_engine()
    assert engine1 is engine2

    # Force reload creates a new instance
    engine3 = get_embedding_engine(force_reload=True)
    assert engine3 is not None
    assert engine3.dimensions == 384

