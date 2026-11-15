"""Vector storage in SQLite for local float32 embedding arrays."""

import sqlite3
from typing import Any, Dict, List, Optional, Tuple, Union
import numpy as np

from backend.rag.config import DEFAULT_EMBEDDING_DIM
from backend.rag.database import RAGDatabase


class VectorStoreError(Exception):
    """Base exception for vector store operations."""
    pass


class VectorIntegrityError(VectorStoreError):
    """Raised when an embedding vector is malformed, corrupted, or incompatible."""
    pass


class VectorStore:
    """Manages storage, validation, retrieval, and deletion of chunk embeddings in SQLite."""

    def __init__(
        self,
        database: RAGDatabase,
        expected_dimensions: int = DEFAULT_EMBEDDING_DIM,
    ):
        self.db = database
        self.expected_dimensions = expected_dimensions

    def _validate_vector(self, embedding: Union[np.ndarray, List[float]]) -> np.ndarray:
        """Validate vector dimensionality, types, and finiteness.

        Returns:
            Validated 1D float32 numpy array.
        """
        if embedding is None:
            raise VectorIntegrityError("Embedding vector cannot be None.")

        try:
            arr = np.asarray(embedding, dtype=np.float32).flatten()
        except Exception as err:
            raise VectorIntegrityError(f"Failed to convert embedding to float32 numpy array: {err}") from err

        if len(arr) != self.expected_dimensions:
            raise VectorIntegrityError(
                f"Embedding dimension mismatch: expected {self.expected_dimensions}, got {len(arr)}."
            )

        if not np.all(np.isfinite(arr)):
            raise VectorIntegrityError("Embedding vector contains NaN or infinite values.")

        return arr

    def store_chunk_embedding(
        self,
        chunk_id: str,
        document_id: str,
        embedding: Union[np.ndarray, List[float]],
        tx: Optional[sqlite3.Cursor] = None,
    ) -> None:
        """Store an embedding vector for a single chunk as a float32 BLOB.

        Args:
            chunk_id: Unique identifier of the chunk.
            document_id: Unique identifier of the parent document.
            embedding: 1D vector of float32 values.
            tx: Optional transaction cursor. If omitted, wraps in an atomic transaction.
        """
        if not chunk_id or not document_id:
            raise ValueError("chunk_id and document_id are required.")

        arr = self._validate_vector(embedding)
        blob = arr.tobytes()

        sql = """
            INSERT OR REPLACE INTO chunk_embeddings (
                chunk_id, document_id, embedding, dimensions, created_at
            ) VALUES (?, ?, ?, ?, datetime('now'))
        """
        params = (chunk_id, document_id, blob, self.expected_dimensions)

        if tx is not None:
            tx.execute(sql, params)
        else:
            with self.db.transaction() as cursor:
                cursor.execute(sql, params)

    def store_chunk_embeddings_batch(
        self,
        items: List[Tuple[str, str, Union[np.ndarray, List[float]]]],
        tx: Optional[sqlite3.Cursor] = None,
    ) -> int:
        """Store multiple chunk embeddings in batch.

        Args:
            items: List of (chunk_id, document_id, embedding) tuples.
            tx: Optional transaction cursor.

        Returns:
            Number of embeddings stored.
        """
        if not items:
            return 0

        prepared_records = []
        for chunk_id, doc_id, emb in items:
            if not chunk_id or not doc_id:
                raise ValueError("chunk_id and document_id are required for all batch items.")
            arr = self._validate_vector(emb)
            prepared_records.append((chunk_id, doc_id, arr.tobytes(), self.expected_dimensions))

        sql = """
            INSERT OR REPLACE INTO chunk_embeddings (
                chunk_id, document_id, embedding, dimensions, created_at
            ) VALUES (?, ?, ?, ?, datetime('now'))
        """

        if tx is not None:
            tx.executemany(sql, prepared_records)
        else:
            with self.db.transaction() as cursor:
                cursor.executemany(sql, prepared_records)

        return len(prepared_records)

    def get_chunk_embedding(self, chunk_id: str) -> Optional[np.ndarray]:
        """Retrieve the float32 embedding vector for a specific chunk.

        Returns:
            1D float32 numpy array or None if not found.
        """
        if not chunk_id:
            return None

        con = self.db.get_connection()
        cur = con.cursor()
        cur.execute(
            "SELECT embedding, dimensions FROM chunk_embeddings WHERE chunk_id = ?",
            (chunk_id,),
        )
        row = cur.fetchone()
        if not row:
            return None

        blob = row["embedding"]
        dims = int(row["dimensions"])

        expected_byte_len = dims * 4
        if len(blob) != expected_byte_len:
            raise VectorIntegrityError(
                f"Corrupted embedding BLOB for chunk {chunk_id}: "
                f"expected {expected_byte_len} bytes for {dims} dimensions, got {len(blob)} bytes."
            )

        return np.frombuffer(blob, dtype=np.float32)

    def get_all_embeddings(
        self,
        document_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Retrieve all stored chunk embeddings, optionally filtered by document_id.

        Returns:
            List of dicts: [{'chunk_id': ..., 'document_id': ..., 'embedding': np.ndarray}]
        """
        con = self.db.get_connection()
        cur = con.cursor()

        if document_id:
            cur.execute(
                "SELECT chunk_id, document_id, embedding, dimensions FROM chunk_embeddings WHERE document_id = ?",
                (document_id,),
            )
        else:
            cur.execute("SELECT chunk_id, document_id, embedding, dimensions FROM chunk_embeddings")

        results = []
        for row in cur.fetchall():
            chunk_id = str(row["chunk_id"])
            doc_id = str(row["document_id"])
            blob = row["embedding"]
            dims = int(row["dimensions"])

            expected_len = dims * 4
            if len(blob) != expected_len:
                raise VectorIntegrityError(
                    f"Corrupted embedding BLOB for chunk {chunk_id}: "
                    f"expected {expected_len} bytes, got {len(blob)} bytes."
                )

            vec = np.frombuffer(blob, dtype=np.float32)
            results.append({
                "chunk_id": chunk_id,
                "document_id": doc_id,
                "embedding": vec,
            })

        return results

    def delete_by_document(self, document_id: str, tx: Optional[sqlite3.Cursor] = None) -> int:
        """Delete all chunk embeddings for a specific document.

        Returns:
            Number of rows deleted.
        """
        if not document_id:
            return 0

        sql = "DELETE FROM chunk_embeddings WHERE document_id = ?"
        params = (document_id,)

        if tx is not None:
            tx.execute(sql, params)
            return tx.rowcount
        else:
            with self.db.transaction() as cursor:
                cursor.execute(sql, params)
                return cursor.rowcount

    def delete_by_chunk(self, chunk_id: str, tx: Optional[sqlite3.Cursor] = None) -> bool:
        """Delete an embedding for a specific chunk.

        Returns:
            True if a row was deleted, False otherwise.
        """
        if not chunk_id:
            return False

        sql = "DELETE FROM chunk_embeddings WHERE chunk_id = ?"
        params = (chunk_id,)

        if tx is not None:
            tx.execute(sql, params)
            return tx.rowcount > 0
        else:
            with self.db.transaction() as cursor:
                cursor.execute(sql, params)
                return cursor.rowcount > 0

    def count(self) -> int:
        """Return the total number of stored chunk embeddings."""
        con = self.db.get_connection()
        cur = con.cursor()
        cur.execute("SELECT COUNT(*) AS total FROM chunk_embeddings")
        row = cur.fetchone()
        return int(row["total"]) if row else 0

