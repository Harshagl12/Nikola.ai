"""Semantic candidate retrieval using local embeddings and cosine similarity ranking."""

from dataclasses import dataclass
from typing import List, Optional
import numpy as np

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.embedding_model import EmbeddingEngine
from backend.rag.text_normalizer import TextNormalizer
from backend.rag.vector_store import VectorIntegrityError, VectorStore


@dataclass(frozen=True)
class SemanticSearchResult:
    """A single retrieved chunk match ranked by semantic cosine similarity."""

    chunk_id: str
    document_id: str
    chunk_text: str
    file_name: str
    file_path: str
    page_number: Optional[int]
    section_title: Optional[str]
    similarity_score: float  # Cosine similarity in [-1.0, 1.0]


class SemanticRetriever:
    """Performs dense vector similarity search over indexed document chunks."""

    def __init__(
        self,
        database: RAGDatabase,
        embedding_engine: EmbeddingEngine,
        vector_store: Optional[VectorStore] = None,
        config: Optional[RAGConfig] = None,
    ):
        self.db = database
        self.embedding_engine = embedding_engine
        self.vector_store = vector_store or VectorStore(
            database,
            expected_dimensions=embedding_engine.dimensions,
        )
        self.config = config or database.config

    def search(self, query: str, limit: Optional[int] = None) -> List[SemanticSearchResult]:
        """Retrieve top-k semantically relevant chunks for a user query.

        Args:
            query: User's search text or natural language question.
            limit: Maximum candidate chunks to return (default: config.semantic_candidate_limit).

        Returns:
            List of SemanticSearchResult sorted by descending similarity score.
        """
        if not query or not isinstance(query, str):
            return []

        # Identical text normalization applied to queries and chunks
        normalized_query = TextNormalizer.normalize(query)
        if not normalized_query.strip():
            return []

        # Resolve top-k limit
        candidate_limit = limit if limit is not None else self.config.semantic_candidate_limit
        if candidate_limit <= 0:
            return []

        # Generate query embedding
        query_vector = self.embedding_engine.embed_text(normalized_query)
        if not np.all(np.isfinite(query_vector)) or np.all(query_vector == 0):
            return []

        # Fetch all indexed vectors joined with chunk and document metadata
        con = self.db.get_connection()
        cur = con.cursor()
        cur.execute(
            """
            SELECT
                ce.chunk_id,
                ce.document_id,
                ce.embedding,
                ce.dimensions,
                c.chunk_text,
                c.page_number,
                c.section_title,
                d.file_name,
                d.file_path
            FROM chunk_embeddings ce
            JOIN chunks c ON ce.chunk_id = c.chunk_id
            JOIN documents d ON ce.document_id = d.document_id
            """
        )
        rows = cur.fetchall()
        if not rows:
            return []

        # Extract vectors and metadata
        valid_rows = []
        vectors = []
        expected_bytes = self.embedding_engine.dimensions * 4

        for row in rows:
            blob = row["embedding"]
            dims = int(row["dimensions"])

            if len(blob) != expected_bytes or dims != self.embedding_engine.dimensions:
                # Skip corrupted vectors safely
                continue

            vec = np.frombuffer(blob, dtype=np.float32)
            if not np.all(np.isfinite(vec)):
                continue

            vectors.append(vec)
            valid_rows.append(row)

        if not vectors:
            return []

        # Matrix multiply: V (N, D) @ q (D,) -> dot products (cosine similarity for unit vectors)
        matrix = np.vstack(vectors)
        scores = np.dot(matrix, query_vector)

        # Sort descending by similarity score
        sorted_indices = np.argsort(-scores)

        results: List[SemanticSearchResult] = []
        for idx in sorted_indices[:candidate_limit]:
            row = valid_rows[idx]
            score = float(scores[idx])

            # Clamp numerical precision artifacts to [-1.0, 1.0]
            clamped_score = max(-1.0, min(1.0, score))

            results.append(
                SemanticSearchResult(
                    chunk_id=str(row["chunk_id"]),
                    document_id=str(row["document_id"]),
                    chunk_text=str(row["chunk_text"]),
                    file_name=str(row["file_name"]),
                    file_path=str(row["file_path"]),
                    page_number=int(row["page_number"]) if row["page_number"] is not None else None,
                    section_title=str(row["section_title"]) if row["section_title"] is not None else None,
                    similarity_score=clamped_score,
                )
            )

        return results

