"""SQLite database management, schema setup, and FTS5 verification for Hybrid RAG."""

import contextlib
import os
import sqlite3
from pathlib import Path
from typing import Generator, Optional

from backend.rag.config import RAGConfig


class DatabaseError(Exception):
    """Base exception for database operations."""
    pass


class FTS5NotAvailableError(DatabaseError):
    """Raised when SQLite does not support the FTS5 full-text search extension."""
    pass


class RAGDatabase:
    """Manages SQLite connections, transactions, and the FTS5 keyword index schema."""

    def __init__(self, config: Optional[RAGConfig] = None):
        self.config = config or RAGConfig()
        self.config.validate()
        self.db_path = self.config.get_database_path()
        self._connection: Optional[sqlite3.Connection] = None
        self._ensure_initialized()

    def get_connection(self) -> sqlite3.Connection:
        """Return the active SQLite connection, opening it if necessary."""
        if self._connection is None:
            db_target = str(self.db_path)
            if db_target != ":memory:":
                Path(db_target).parent.mkdir(parents=True, exist_ok=True)

            self._connection = sqlite3.connect(
                db_target,
                timeout=30.0,
                check_same_thread=False,
            )
            self._connection.row_factory = sqlite3.Row

            # Apply performance & integrity pragmas
            self._connection.execute("PRAGMA foreign_keys = ON;")
            if db_target != ":memory:":
                self._connection.execute("PRAGMA journal_mode = WAL;")
                self._connection.execute("PRAGMA synchronous = NORMAL;")

        return self._connection

    def _ensure_initialized(self) -> None:
        """Verify FTS5 availability and create schema if not present."""
        con = self.get_connection()
        self.verify_fts5(con)
        self.create_schema(con)

    @staticmethod
    def verify_fts5(con: sqlite3.Connection) -> None:
        """Verify that SQLite was compiled with FTS5 virtual table support.

        Raises:
            FTS5NotAvailableError: If FTS5 is missing or disabled.
        """
        try:
            cur = con.cursor()
            cur.execute("CREATE VIRTUAL TABLE IF NOT EXISTS _fts5_check USING fts5(test_col);")
            cur.execute("DROP TABLE IF EXISTS _fts5_check;")
        except sqlite3.OperationalError as err:
            raise FTS5NotAvailableError(
                "SQLite FTS5 full-text search extension is not available in this Python environment. "
                "SQLite must be built with FTS5 enabled."
            ) from err

    @staticmethod
    def create_schema(con: sqlite3.Connection) -> None:
        """Create documents, chunks, and FTS5 tables with appropriate indexes."""
        with con:
            con.executescript("""
                CREATE TABLE IF NOT EXISTS documents (
                    document_id TEXT PRIMARY KEY,
                    file_name TEXT NOT NULL,
                    file_path TEXT NOT NULL,
                    file_hash TEXT NOT NULL,
                    file_type TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    indexed_at TEXT NOT NULL,
                    processing_status TEXT NOT NULL,
                    chunk_count INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_documents_file_hash ON documents(file_hash);
                CREATE INDEX IF NOT EXISTS idx_documents_file_path ON documents(file_path);

                CREATE TABLE IF NOT EXISTS chunks (
                    chunk_id TEXT PRIMARY KEY,
                    document_id TEXT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
                    chunk_index INTEGER NOT NULL,
                    chunk_text TEXT NOT NULL,
                    page_number INTEGER,
                    section_title TEXT,
                    start_offset INTEGER NOT NULL,
                    end_offset INTEGER NOT NULL,
                    content_hash TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_chunks_doc_id ON chunks(document_id);
                CREATE INDEX IF NOT EXISTS idx_chunks_content_hash ON chunks(content_hash);

                CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
                    chunk_id UNINDEXED,
                    document_id UNINDEXED,
                    chunk_text,
                    tokenize = 'unicode61'
                );

                CREATE TABLE IF NOT EXISTS chunk_embeddings (
                    chunk_id TEXT PRIMARY KEY REFERENCES chunks(chunk_id) ON DELETE CASCADE,
                    document_id TEXT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
                    embedding BLOB NOT NULL,
                    dimensions INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_chunk_embeddings_doc_id ON chunk_embeddings(document_id);
            """)

    @contextlib.contextmanager
    def transaction(self) -> Generator[sqlite3.Cursor, None, None]:
        """Context manager providing atomic transaction execution with auto-rollback on error."""
        con = self.get_connection()
        cursor = con.cursor()
        try:
            yield cursor
            con.commit()
        except Exception:
            con.rollback()
            raise

    def close(self) -> None:
        """Close the database connection if open."""
        if self._connection is not None:
            self._connection.close()
            self._connection = None

