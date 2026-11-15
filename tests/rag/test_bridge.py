"""Unit and integration tests for the persistent Python JSON-lines bridge."""

from io import StringIO
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

import pytest

from backend.rag.bridge import RAGBridgeServer, run_bridge_loop


@pytest.fixture
def temp_bridge(tmp_path: Path):
    """Create a RAGBridgeServer using an isolated temporary database."""
    db_file = tmp_path / "test_bridge.db"
    server = RAGBridgeServer(db_path=db_file)
    return server, tmp_path


def test_bridge_health(temp_bridge):
    """Verify health operation returns status, pid, and uptime."""
    server, _ = temp_bridge
    resp = server.handle_request({"id": "h-1", "op": "health"})
    assert resp["id"] == "h-1"
    assert resp["ok"] is True
    assert resp["result"]["status"] == "ok"
    assert "pid" in resp["result"]
    assert resp["result"]["uptime_seconds"] >= 0


def test_bridge_readiness(temp_bridge):
    """Verify readiness operation returns structured readiness diagnostic."""
    server, _ = temp_bridge
    resp = server.handle_request({"id": "r-1", "op": "readiness", "params": {"qwen_status": "ready"}})
    assert resp["id"] == "r-1"
    assert resp["ok"] is True
    res = resp["result"]
    assert "sqlite_fts5" in res
    assert "embedding_model" in res
    assert "semantic_retrieval" in res
    assert "rrf" in res
    assert "qwen_generation" in res
    assert "overall" in res


def test_bridge_list_documents_initially_empty(temp_bridge):
    """Verify list_documents returns empty array initially."""
    server, _ = temp_bridge
    resp = server.handle_request({"id": "l-1", "op": "list_documents"})
    assert resp["ok"] is True
    assert resp["result"]["documents"] == []
    assert resp["result"]["count"] == 0


def test_bridge_index_search_delete_lifecycle(temp_bridge):
    """Verify complete indexing, search, list, and deletion lifecycle."""
    server, tmp_path = temp_bridge

    # 1. Create a sample fixture file
    doc_path = tmp_path / "quantum_computing.txt"
    doc_path.write_text(
        "Quantum superposition allows qubits to exist in complex linear combinations.\n"
        "Quantum entanglement links qubits regardless of physical distance.",
        encoding="utf-8",
    )

    # 2. Index document
    idx_resp = server.handle_request({
        "id": "idx-1",
        "op": "index_document",
        "params": {"file_path": str(doc_path)},
    })
    assert idx_resp["ok"] is True
    assert idx_resp["result"]["status"] == "indexed"
    doc_id = idx_resp["result"]["document_id"]
    assert idx_resp["result"]["chunk_count"] > 0

    # 3. List documents
    list_resp = server.handle_request({"id": "l-2", "op": "list_documents"})
    assert list_resp["ok"] is True
    assert list_resp["result"]["count"] == 1
    assert list_resp["result"]["documents"][0]["file_name"] == "quantum_computing.txt"

    # 4. Search
    search_resp = server.handle_request({
        "id": "s-1",
        "op": "search",
        "params": {"query": "superposition qubits"},
    })
    assert search_resp["ok"] is True
    assert search_resp["result"]["count"] > 0
    top_hit = search_resp["result"]["results"][0]
    assert "superposition" in top_hit["chunk_text"].lower()

    # 5. Delete document
    del_resp = server.handle_request({
        "id": "d-1",
        "op": "delete_document",
        "params": {"document_id": doc_id},
    })
    assert del_resp["ok"] is True
    assert del_resp["result"]["deleted"] is True

    # 6. Verify list is now empty
    list_after = server.handle_request({"id": "l-3", "op": "list_documents"})
    assert list_after["result"]["count"] == 0


def test_bridge_prepare_and_finalize_answer(temp_bridge):
    """Verify prepare_answer formats context and finalize_answer validates citations."""
    server, tmp_path = temp_bridge

    doc_path = tmp_path / "satellite_comms.txt"
    doc_path.write_text(
        "Low Earth Orbit (LEO) satellites operate between 160 and 2000 kilometers altitude.\n"
        "They offer low communication latency compared to Geostationary (GEO) satellites.",
        encoding="utf-8",
    )
    server.handle_request({"id": "i-1", "op": "index_document", "params": {"file_path": str(doc_path)}})

    # Prepare answer
    prep_resp = server.handle_request({
        "id": "p-1",
        "op": "prepare_answer",
        "params": {"query": "What altitude do LEO satellites operate at?"},
    })
    assert prep_resp["ok"] is True
    assert prep_resp["result"]["can_answer"] is True
    assert len(prep_resp["result"]["sources"]) > 0
    assert "160 and 2000 kilometers" in prep_resp["result"]["user_prompt"]

    sources = prep_resp["result"]["sources"]

    # Finalize answer (simulating Qwen3 generation output)
    simulated_qwen_text = (
        "LEO satellites operate at an altitude between 160 and 2000 km [Source 1]. "
        "Also see [Source 99]."
    )

    final_resp = server.handle_request({
        "id": "f-1",
        "op": "finalize_answer",
        "params": {
            "raw_answer": simulated_qwen_text,
            "sources": sources,
        },
    })
    assert final_resp["ok"] is True
    res = final_resp["result"]
    assert len(res["valid_citations"]) == 1
    assert res["valid_citations"][0]["citation_id"] == "Source 1"
    assert "Source 99" in res["invalid_citations"]
    # Invalid citation is removed from cleaned answer
    assert "[Source 99]" not in res["answer"]
    assert "[Source 1]" in res["answer"]


def test_bridge_prepare_answer_abstention_on_empty_query(temp_bridge):
    """Verify abstention behavior when query is empty."""
    server, _ = temp_bridge
    resp = server.handle_request({"id": "p-2", "op": "prepare_answer", "params": {"query": "   "}})
    assert resp["ok"] is True
    assert resp["result"]["can_answer"] is False
    assert resp["result"]["abstention_reason"] is not None


def test_bridge_validation_errors(temp_bridge):
    """Verify structured errors for invalid requests, unsupported formats, and missing files."""
    server, tmp_path = temp_bridge

    # Missing op
    res1 = server.handle_request({"id": "e-1"})
    assert res1["ok"] is False
    assert res1["error"]["code"] == "INVALID_REQUEST"

    # Unknown op
    res2 = server.handle_request({"id": "e-2", "op": "destroy_database"})
    assert res2["ok"] is False
    assert res2["error"]["code"] == "UNKNOWN_OPERATION"

    # Nonexistent file to index
    res3 = server.handle_request({
        "id": "e-3",
        "op": "index_document",
        "params": {"file_path": str(tmp_path / "nonexistent.pdf")},
    })
    assert res3["ok"] is False
    assert res3["error"]["code"] == "DOCUMENT_VALIDATION_ERROR"

    # Unsupported format
    unsupported = tmp_path / "archive.zip"
    unsupported.write_bytes(b"PK\x03\x04")
    res4 = server.handle_request({
        "id": "e-4",
        "op": "index_document",
        "params": {"file_path": str(unsupported)},
    })
    assert res4["ok"] is False
    assert res4["error"]["code"] == "DOCUMENT_VALIDATION_ERROR"


def test_bridge_stdio_loop_execution(temp_bridge, monkeypatch):
    """Verify run_bridge_loop handles sequential lines, malformed JSON, and shutdown."""
    server, _ = temp_bridge

    input_lines = [
        json.dumps({"id": "h-1", "op": "health"}),
        "THIS_IS_MALFORMED_JSON_LINE",
        json.dumps({"id": "unknown-1", "op": "fake_op"}),
        json.dumps({"id": "sd-1", "op": "shutdown"}),
        json.dumps({"id": "after-shutdown", "op": "health"}),
    ]
    stdin_mock = StringIO("\n".join(input_lines) + "\n")
    stdout_mock = StringIO()

    monkeypatch.setattr(sys, "stdin", stdin_mock)
    monkeypatch.setattr(sys, "stdout", stdout_mock)

    run_bridge_loop(server)

    out_lines = stdout_mock.getvalue().strip().split("\n")
    assert len(out_lines) == 4  # health, malformed error, unknown op, shutdown (after-shutdown not executed)

    res_health = json.loads(out_lines[0])
    assert res_health["id"] == "h-1"
    assert res_health["ok"] is True

    res_malformed = json.loads(out_lines[1])
    assert res_malformed["ok"] is False
    assert res_malformed["error"]["code"] == "MALFORMED_JSON"

    res_unknown = json.loads(out_lines[2])
    assert res_unknown["id"] == "unknown-1"
    assert res_unknown["ok"] is False
    assert res_unknown["error"]["code"] == "UNKNOWN_OPERATION"

    res_shutdown = json.loads(out_lines[3])
    assert res_shutdown["id"] == "sd-1"
    assert res_shutdown["ok"] is True
    assert res_shutdown["result"]["shutdown"] is True

