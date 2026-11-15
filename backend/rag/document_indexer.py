"""Document indexing lifecycle coordinator for SQLite metadata and FTS5."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend.rag.chunker import DocumentChunk
from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_loader import DocumentInfo
from backend.rag.embedding_model import EmbeddingEngine
from backend.rag.processor import DocumentProcessor
from backend.rag.vector_store import VectorStore


@dataclass(frozen=True)
class IndexResult:
    """Outcome of a document indexing operation."""

    status: str  # "indexed", "skipped", "duplicate", "failed"
    document_id: str
    file_name: str
    file_path: str
    chunk_count: int
    message: str


class DocumentIndexer:
    """Manages transactional indexing, updates, duplicate detection, and deletion in SQLite."""

    def __init__(
        self,
        database: RAGDatabase,
        processor: Optional[DocumentProcessor] = None,
        embedding_engine: Optional[EmbeddingEngine] = None,
        vector_store: Optional[VectorStore] = None,
    ):
        self.db = database
        self.config = database.config
        self.processor = processor or DocumentProcessor(self.config)
        self.embedding_engine = embedding_engine
        self.vector_store = vector_store or (
            VectorStore(database, expected_dimensions=embedding_engine.dimensions)
            if embedding_engine is not None
            else None
        )

    def index_file(self, file_path: str | Path) -> IndexResult:
        """Process and index a document file into SQLite and FTS5.

        - Skips processing if the exact same file (path + hash) is already indexed.
        - Detects duplicate documents (same content hash already indexed).
        - Replaces stale chunks and FTS entries if a previously indexed file was modified.
        - Guarantees transactional consistency: failed indexing rolls back cleanly.
        """
        # Step 1: Validate path and inspect file metadata
        loader = self.processor.loader
        doc_info = loader.validate_and_inspect(file_path)

        con = self.db.get_connection()
        cur = con.cursor()

        # Step 2: Check for existing document with same file_path
        cur.execute(
            "SELECT document_id, file_hash, processing_status, chunk_count FROM documents WHERE file_path = ?",
            (doc_info.file_path,)
        )
        existing_by_path = cur.fetchone()

        if existing_by_path:
            old_doc_id = str(existing_by_path["document_id"])
            old_hash = str(existing_by_path["file_hash"])
            old_status = str(existing_by_path["processing_status"])
            old_chunks = int(existing_by_path["chunk_count"])

            if old_hash == doc_info.file_hash and old_status == "indexed":
                return IndexResult(
                    status="skipped",
                    document_id=old_doc_id,
                    file_name=doc_info.file_name,
                    file_path=doc_info.file_path,
                    chunk_count=old_chunks,
                    message="Document is already indexed and unchanged.",
                )

        # Step 3: Check for duplicate document with identical content hash under another path
        cur.execute(
            "SELECT document_id, file_name, chunk_count FROM documents WHERE file_hash = ? AND file_path != ?",
            (doc_info.file_hash, doc_info.file_path)
        )
        duplicate = cur.fetchone()
        if duplicate:
            return IndexResult(
                status="duplicate",
                document_id=str(duplicate["document_id"]),
                file_name=doc_info.file_name,
                file_path=doc_info.file_path,
                chunk_count=int(duplicate["chunk_count"]),
                message=f"Duplicate content already indexed from file: {duplicate['file_name']}",
            )

        # Step 4: Extract and chunk document content
        _, extracted, chunks = self.processor.process_file(file_path)

        # Step 5: Transactional write to documents, chunks, chunks_fts, and chunk_embeddings
        with self.db.transaction() as tx:
            # If replacing an existing document at this path, clear old chunks, FTS, and embeddings first
            if existing_by_path:
                old_id = str(existing_by_path["document_id"])
                tx.execute("DELETE FROM chunks_fts WHERE document_id = ?", (old_id,))
                tx.execute("DELETE FROM chunk_embeddings WHERE document_id = ?", (old_id,))
                tx.execute("DELETE FROM chunks WHERE document_id = ?", (old_id,))
                tx.execute("DELETE FROM documents WHERE document_id = ?", (old_id,))

            # Insert document record
            tx.execute(
                """
                INSERT INTO documents (
                    document_id, file_name, file_path, file_hash, file_type,
                    file_size, indexed_at, processing_status, chunk_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    doc_info.document_id,
                    doc_info.file_name,
                    doc_info.file_path,
                    doc_info.file_hash,
                    doc_info.file_type,
                    doc_info.file_size,
                    doc_info.created_at,
                    "indexed",
                    len(chunks),
                )
            )

            # Insert chunks and FTS virtual table entries
            for chunk in chunks:
                tx.execute(
                    """
                    INSERT INTO chunks (
                        chunk_id, document_id, chunk_index, chunk_text, page_number,
                        section_title, start_offset, end_offset, content_hash
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        chunk.chunk_id,
                        chunk.document_id,
                        chunk.chunk_index,
                        chunk.chunk_text,
                        chunk.page_number,
                        chunk.section_title,
                        chunk.start_offset,
                        chunk.end_offset,
                        chunk.content_hash,
                    )
                )

                tx.execute(
                    """
                    INSERT INTO chunks_fts (chunk_id, document_id, chunk_text)
                    VALUES (?, ?, ?)
                    """,
                    (
                        chunk.chunk_id,
                        chunk.document_id,
                        chunk.chunk_text,
                    )
                )

            # Generate and insert chunk embeddings if embedding engine is active
            if self.embedding_engine is not None and self.vector_store is not None:
                chunk_texts = [c.chunk_text for c in chunks]
                embeddings = self.embedding_engine.embed_batch(chunk_texts)
                for chunk, emb in zip(chunks, embeddings):
                    self.vector_store.store_chunk_embedding(
                        chunk_id=chunk.chunk_id,
                        document_id=chunk.document_id,
                        embedding=emb,
                        tx=tx,
                    )

        return IndexResult(
            status="indexed",
            document_id=doc_info.document_id,
            file_name=doc_info.file_name,
            file_path=doc_info.file_path,
            chunk_count=len(chunks),
            message=f"Successfully indexed {len(chunks)} chunks.",
        )

    def delete_document(self, document_id: str) -> bool:
        """Atomically delete a document and all associated chunks, FTS entries, and embeddings."""
        if not document_id:
            return False

        with self.db.transaction() as tx:
            tx.execute("SELECT document_id FROM documents WHERE document_id = ?", (document_id,))
            if not tx.fetchone():
                return False

            tx.execute("DELETE FROM chunks_fts WHERE document_id = ?", (document_id,))
            tx.execute("DELETE FROM chunk_embeddings WHERE document_id = ?", (document_id,))
            tx.execute("DELETE FROM chunks WHERE document_id = ?", (document_id,))
            tx.execute("DELETE FROM documents WHERE document_id = ?", (document_id,))

        return True

    def list_documents(self) -> List[Dict[str, Any]]:
        """Return all indexed documents sorted by indexing timestamp descending."""
        con = self.db.get_connection()
        cur = con.cursor()
        cur.execute(
            """
            SELECT document_id, file_name, file_path, file_hash, file_type,
                   file_size, indexed_at, processing_status, chunk_count
            FROM documents
            ORDER BY indexed_at DESC
            """
        )
        return [dict(row) for row in cur.fetchall()]

    def get_document(self, document_id: str) -> Optional[Dict[str, Any]]:
        """Retrieve metadata for a specific document by its ID."""
        con = self.db.get_connection()
        cur = con.cursor()
        cur.execute(
            """
            SELECT document_id, file_name, file_path, file_hash, file_type,
                   file_size, indexed_at, processing_status, chunk_count
            FROM documents
            WHERE document_id = ?
            """,
            (document_id,)
        )
        row = cur.fetchone()
        return dict(row) if row else None

    def get_document_chunks(self, document_id: str) -> List[DocumentChunk]:
        """Retrieve all stored chunks for a document ordered by chunk_index."""
        con = self.db.get_connection()
        cur = con.cursor()
        cur.execute(
            """
            SELECT chunk_id, document_id, chunk_index, chunk_text, page_number,
                   section_title, start_offset, end_offset, content_hash
            FROM chunks
            WHERE document_id = ?
            ORDER BY chunk_index ASC
            """,
            (document_id,)
        )
        chunks: List[DocumentChunk] = []
        for row in cur.fetchall():
            chunks.append(DocumentChunk(
                chunk_id=str(row["chunk_id"]),
                document_id=str(row["document_id"]),
                chunk_index=int(row["chunk_index"]),
                chunk_text=str(row["chunk_text"]),
                page_number=int(row["page_number"]) if row["page_number"] is not None else None,
                section_title=str(row["section_title"]) if row["section_title"] is not None else None,
                start_offset=int(row["start_offset"]),
                end_offset=int(row["end_offset"]),
                content_hash=str(row["content_hash"]),
            ))
        return chunks

