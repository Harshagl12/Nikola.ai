"""Automated tests for FTS5 BM25 keyword retrieval, query sanitization, and ranking."""

import tempfile
from pathlib import Path

import pymupdf
import pytest

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.keyword_retriever import KeywordRetriever


@pytest.fixture
def search_env():
    """Create a temporary environment with indexed sample documents."""
    with tempfile.TemporaryDirectory() as td:
        p = Path(td)
        db_path = p / "test_search.db"
        config = RAGConfig(db_path=db_path, keyword_candidate_limit=10)
        db = RAGDatabase(config)
        indexer = DocumentIndexer(db)
        retriever = KeywordRetriever(db, config)

        # Document 1: Security
        f1 = p / "security.txt"
        f1.write_text(
            "Security Guide: Encryption is performed using Electron safeStorage. "
            "Sensitive credentials like passwords and tokens are never stored in plaintext.",
            encoding="utf-8"
        )
        indexer.index_file(f1)

        # Document 2: Architecture & Ranking (contains repeated 'keyword' for BM25 testing)
        f2 = p / "architecture.txt"
        f2.write_text(
            "Architecture Guide: Hybrid RAG combines keyword retrieval with semantic search. "
            "Keyword keyword keyword search relies on SQLite FTS5 with BM25 ranking.",
            encoding="utf-8"
        )
        indexer.index_file(f2)

        # Document 3: Technical identifiers & Code
        f3 = p / "developer.txt"
        f3.write_text(
            "API Guide: Use the endpoint /api/v2/auth_tokens to request an AuthToken_v2. "
            "Function handle_request(client_id, session_key) manages IPC communication.",
            encoding="utf-8"
        )
        indexer.index_file(f3)

        # Document 4: Multi-page PDF
        f4 = p / "manual.pdf"
        doc = pymupdf.open()
        p1 = doc.new_page()
        p1.insert_text((50, 50), "Manual Page 1: Installation and system configuration requirements.")
        p2 = doc.new_page()
        p2.insert_text((50, 50), "Manual Page 2: Troubleshooting network connectivity and port conflicts.")
        doc.save(str(f4))
        doc.close()
        indexer.index_file(f4)

        yield p, db, indexer, retriever
        db.close()


def test_keyword_search_exact_match(search_env):
    _, _, _, retriever = search_env
    results = retriever.search("safeStorage")

    assert len(results) >= 1
    top = results[0]
    assert "safeStorage" in top.chunk_text
    assert top.file_name == "security.txt"
    assert top.rank == 1
    assert top.bm25_score > 0


def test_keyword_search_bm25_ranking(search_env):
    _, _, _, retriever = search_env
    # "keyword" appears 4 times in architecture.txt and 0 times elsewhere
    results = retriever.search("keyword")

    assert len(results) >= 1
    top = results[0]
    assert top.file_name == "architecture.txt"
    assert top.rank == 1


def test_keyword_search_technical_identifiers(search_env):
    _, _, _, retriever = search_env
    # Search for technical code token
    results = retriever.search("AuthToken_v2")
    assert len(results) >= 1
    assert "AuthToken_v2" in results[0].chunk_text
    assert results[0].file_name == "developer.txt"

    # Search for function name
    results2 = retriever.search("handle_request")
    assert len(results2) >= 1
    assert "handle_request" in results2[0].chunk_text


def test_keyword_search_pdf_page_metadata_preservation(search_env):
    _, _, _, retriever = search_env
    # Search for term on page 2
    results = retriever.search("connectivity")
    assert len(results) >= 1
    res = results[0]
    assert res.file_name == "manual.pdf"
    assert res.page_number == 2
    assert "Troubleshooting" in res.chunk_text


def test_keyword_search_sanitization_malformed_queries(search_env):
    _, _, _, retriever = search_env

    # 1. Unclosed quotes
    res1 = retriever.search('"safeStorage unclosed quote')
    assert len(res1) >= 1
    assert "safeStorage" in res1[0].chunk_text

    # 2. Standalone Boolean operators
    res2 = retriever.search("AND OR NOT NEAR")
    assert res2 == []

    # 3. Punctuation only
    res3 = retriever.search("!@#$%^&*()_+=-~`[]{};:'\",.<>?/\\|")
    assert res3 == []

    # 4. Empty and whitespace queries
    assert retriever.search("") == []
    assert retriever.search("   ") == []


def test_deleted_document_not_searchable(search_env):
    _, _, indexer, retriever = search_env
    # Find document id for security.txt
    docs = indexer.list_documents()
    sec_doc = next(d for d in docs if d["file_name"] == "security.txt")

    # Verify searchable before delete
    assert len(retriever.search("safeStorage")) >= 1

    # Delete
    indexer.delete_document(sec_doc["document_id"])

    # Verify not searchable after delete
    assert len(retriever.search("safeStorage")) == 0


def test_keyword_search_limit(search_env):
    _, _, _, retriever = search_env
    results = retriever.search("the", limit=2)
    assert len(results) <= 2

