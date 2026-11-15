"""Automated tests for SQLite database setup, FTS5 verification, and transactions."""

import sqlite3
import tempfile
from pathlib import Path

import pytest

from backend.rag.config import RAGConfig
from backend.rag.database import FTS5NotAvailableError, RAGDatabase


@pytest.fixture
def temp_db_path():
    """Create a temporary database path."""
    with tempfile.TemporaryDirectory() as td:
        yield Path(td) / "test_rag.db"


def test_fts5_verification_success(temp_db_path):
    config = RAGConfig(db_path=temp_db_path)
    db = RAGDatabase(config)
    con = db.get_connection()
    # verify_fts5 should execute without raising
    RAGDatabase.verify_fts5(con)
    db.close()


def test_schema_creation_and_idempotency(temp_db_path):
    config = RAGConfig(db_path=temp_db_path)
    db = RAGDatabase(config)
    con = db.get_connection()

    # Re-run create_schema to verify idempotency
    RAGDatabase.create_schema(con)
    RAGDatabase.create_schema(con)

    cur = con.cursor()
    # Verify tables exist
    cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in cur.fetchall()}
    assert "documents" in tables
    assert "chunks" in tables
    assert "chunks_fts" in tables
    db.close()


def test_transaction_commit(temp_db_path):
    config = RAGConfig(db_path=temp_db_path)
    db = RAGDatabase(config)

    with db.transaction() as tx:
        tx.execute(
            """
            INSERT INTO documents (
                document_id, file_name, file_path, file_hash, file_type,
                file_size, indexed_at, processing_status, chunk_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            ("doc_tx1", "tx.txt", "C:/tx.txt", "hash1", "txt", 100, "2026-10-31T00:00:00Z", "indexed", 1)
        )

    con = db.get_connection()
    cur = con.cursor()
    cur.execute("SELECT document_id FROM documents WHERE document_id = 'doc_tx1'")
    assert cur.fetchone() is not None
    db.close()


def test_transaction_rollback_on_error(temp_db_path):
    config = RAGConfig(db_path=temp_db_path)
    db = RAGDatabase(config)

    with pytest.raises(ValueError, match="Intentional error"):
        with db.transaction() as tx:
            tx.execute(
                """
                INSERT INTO documents (
                    document_id, file_name, file_path, file_hash, file_type,
                    file_size, indexed_at, processing_status, chunk_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ("doc_rollback", "rb.txt", "C:/rb.txt", "hash_rb", "txt", 50, "2026-10-31T00:00:00Z", "indexed", 1)
            )
            # Trigger exception to force rollback
            raise ValueError("Intentional error to test rollback")

    con = db.get_connection()
    cur = con.cursor()
    cur.execute("SELECT document_id FROM documents WHERE document_id = 'doc_rollback'")
    assert cur.fetchone() is None, "Failed transaction must roll back completely"
    db.close()

