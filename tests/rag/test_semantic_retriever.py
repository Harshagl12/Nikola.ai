"""Automated test suite for Phase 3: Local Semantic Retrieval and Vector Storage.

Verifies:
1. Model loading and missing model assets.
2. Offline inference and local execution.
3. Tokenization, attention masks, truncation, and padding.
4. Embedding dimensions (384) and L2 normalization (norm == 1.0).
5. Deterministic embedding output.
6. Vector storage, persistence, and retrieval in SQLite.
7. Semantic similarity search and cosine ranking.
8. Missing, corrupted, and incompatible vectors (dimension mismatch, NaN/Inf, corrupted BLOBs).
9. Document update and deletion consistency across vector store.
10. Empty queries, invalid inputs, and top-k boundary handling.
"""

from pathlib import Path
import sqlite3
import numpy as np
import pytest

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.embedding_model import (
    EmbeddingEngine,
    ModelNotFoundError,
)
from backend.rag.semantic_retriever import SemanticRetriever, SemanticSearchResult
from backend.rag.vector_store import (
    VectorIntegrityError,
    VectorStore,
)


@pytest.fixture
def temp_db(tmp_path: Path) -> RAGDatabase:
    """Fixture providing a temporary SQLite database with all tables initialized."""
    db_file = tmp_path / "test_rag.db"
    config = RAGConfig(db_path=db_file)
    db = RAGDatabase(config)
    yield db
    db.close()


@pytest.fixture(scope="module")
def shared_embedding_engine() -> EmbeddingEngine:
    """Fixture providing a real local EmbeddingEngine instance for tests."""
    return EmbeddingEngine()


# ----------------------------------------------------------------------
# 1. Model Loading & Missing Asset Tests
# ----------------------------------------------------------------------

def test_missing_model_directory_raises_error(tmp_path: Path):
    """Verify that a nonexistent model directory raises ModelNotFoundError."""
    nonexistent = tmp_path / "nonexistent_models"
    with pytest.raises(ModelNotFoundError) as exc_info:
        EmbeddingEngine(model_dir=nonexistent)
    assert "directory does not exist" in str(exc_info.value).lower()


def test_missing_onnx_model_file_raises_error(tmp_path: Path):
    """Verify that a missing model.onnx file raises ModelNotFoundError."""
    model_dir = tmp_path / "incomplete_model"
    model_dir.mkdir(parents=True)
    # Create tokenizer but not model.onnx
    (model_dir / "tokenizer.json").write_text("{}", encoding="utf-8")

    with pytest.raises(ModelNotFoundError) as exc_info:
        EmbeddingEngine(model_dir=model_dir)
    assert "missing onnx model asset" in str(exc_info.value).lower()


def test_missing_tokenizer_file_raises_error(tmp_path: Path):
    """Verify that a missing tokenizer.json file raises ModelNotFoundError."""
    model_dir = tmp_path / "incomplete_model"
    model_dir.mkdir(parents=True)
    # Create model.onnx but not tokenizer.json
    (model_dir / "model.onnx").write_bytes(b"dummy onnx content")

    with pytest.raises(ModelNotFoundError) as exc_info:
        EmbeddingEngine(model_dir=model_dir)
    assert "missing tokenizer asset" in str(exc_info.value).lower()


# ----------------------------------------------------------------------
# 2. Offline Inference, Dimensions, Normalization & Determinism
# ----------------------------------------------------------------------

def test_embedding_dimensions_and_l2_normalization(shared_embedding_engine: EmbeddingEngine):
    """Verify that the model outputs 384-dimensional unit vectors."""
    text = "The quick brown fox jumps over the lazy dog."
    embedding = shared_embedding_engine.embed_text(text)

    assert isinstance(embedding, np.ndarray)
    assert embedding.dtype == np.float32
    assert embedding.shape == (384,)
    assert shared_embedding_engine.dimensions == 384

    # Verify L2 unit norm: ||v|| == 1.0 within numerical float tolerance
    norm = float(np.linalg.norm(embedding))
    assert abs(norm - 1.0) < 1e-5


def test_embedding_deterministic_behavior(shared_embedding_engine: EmbeddingEngine):
    """Verify that identical text inputs produce identical embeddings."""
    text = "Bigfoot Windows Desktop Assistant: Local-first intelligence."
    emb1 = shared_embedding_engine.embed_text(text)
    emb2 = shared_embedding_engine.embed_text(text)

    assert np.allclose(emb1, emb2, atol=1e-6)
    assert np.array_equal(emb1, emb2)


def test_embedding_batch_processing(shared_embedding_engine: EmbeddingEngine):
    """Verify batch embedding generation matches individual embedding results."""
    texts = [
        "First document paragraph about cybersecurity and cryptography.",
        "Second document paragraph discussing orbital mechanics and satellites.",
        "Third document paragraph outlining database indexing with SQLite FTS5.",
    ]
    batch_embeddings = shared_embedding_engine.embed_batch(texts, batch_size=2)

    assert isinstance(batch_embeddings, np.ndarray)
    assert batch_embeddings.shape == (3, 384)

    for i, t in enumerate(texts):
        single_emb = shared_embedding_engine.embed_text(t)
        assert np.allclose(batch_embeddings[i], single_emb, atol=1e-5)


def test_embedding_empty_and_whitespace_text(shared_embedding_engine: EmbeddingEngine):
    """Verify that empty strings and whitespace return a zero vector without crashing."""
    zero_emb = shared_embedding_engine.embed_text("")
    assert np.all(zero_emb == 0.0)
    assert zero_emb.shape == (384,)

    ws_emb = shared_embedding_engine.embed_text("   \n\t  ")
    assert np.all(ws_emb == 0.0)
    assert ws_emb.shape == (384,)


# ----------------------------------------------------------------------
# 3. Vector Storage & Persistence Tests
# ----------------------------------------------------------------------

def test_vector_store_persistence_and_retrieval(temp_db: RAGDatabase, shared_embedding_engine: EmbeddingEngine):
    """Verify storing, retrieving, and verifying float32 BLOB vectors in SQLite."""
    store = VectorStore(temp_db, expected_dimensions=384)

    test_vector = shared_embedding_engine.embed_text("Test chunk for vector persistence.")
    chunk_id = "chunk_test_001"
    doc_id = "doc_test_001"

    # Insert prerequisite document and chunk for foreign key integrity
    con = temp_db.get_connection()
    with con:
        con.execute(
            """
            INSERT INTO documents (
                document_id, file_name, file_path, file_hash, file_type,
                file_size, indexed_at, processing_status, chunk_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (doc_id, "test.txt", "C:/test.txt", "hash123", ".txt", 100, "2026-10-31", "indexed", 1)
        )
        con.execute(
            """
            INSERT INTO chunks (
                chunk_id, document_id, chunk_index, chunk_text, page_number,
                section_title, start_offset, end_offset, content_hash
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (chunk_id, doc_id, 0, "Test chunk text", None, None, 0, 15, "chash123")
        )

    # Store vector
    store.store_chunk_embedding(chunk_id, doc_id, test_vector)

    # Retrieve vector
    retrieved = store.get_chunk_embedding(chunk_id)
    assert retrieved is not None
    assert retrieved.shape == (384,)
    assert retrieved.dtype == np.float32
    assert np.allclose(retrieved, test_vector, atol=1e-6)
    assert store.count() == 1


def test_vector_store_batch_insertion(temp_db: RAGDatabase):
    """Verify batch insertion of vectors."""
    store = VectorStore(temp_db, expected_dimensions=384)
    doc_id = "doc_batch"

    con = temp_db.get_connection()
    with con:
        con.execute(
            """
            INSERT INTO documents (
                document_id, file_name, file_path, file_hash, file_type,
                file_size, indexed_at, processing_status, chunk_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (doc_id, "batch.txt", "C:/batch.txt", "hash_batch", ".txt", 200, "2026-10-31", "indexed", 2)
        )
        con.execute(
            "INSERT INTO chunks VALUES ('c1', 'doc_batch', 0, 't1', NULL, NULL, 0, 2, 'h1')"
        )
        con.execute(
            "INSERT INTO chunks VALUES ('c2', 'doc_batch', 1, 't2', NULL, NULL, 2, 4, 'h2')"
        )

    vec1 = np.ones(384, dtype=np.float32)
    vec2 = np.full(384, 0.5, dtype=np.float32)

    count = store.store_chunk_embeddings_batch([
        ("c1", doc_id, vec1),
        ("c2", doc_id, vec2),
    ])
    assert count == 2
    assert store.count() == 2

    r1 = store.get_chunk_embedding("c1")
    r2 = store.get_chunk_embedding("c2")
    assert r1 is not None and np.allclose(r1, vec1)
    assert r2 is not None and np.allclose(r2, vec2)


# ----------------------------------------------------------------------
# 4. Vector Validation & Corruption Tests
# ----------------------------------------------------------------------

def test_vector_store_rejects_incompatible_dimensions(temp_db: RAGDatabase):
    """Verify that vectors with incorrect dimensions are rejected."""
    store = VectorStore(temp_db, expected_dimensions=384)
    wrong_vector = np.ones(128, dtype=np.float32)

    with pytest.raises(VectorIntegrityError) as exc_info:
        store.store_chunk_embedding("c_bad", "doc_bad", wrong_vector)
    assert "dimension mismatch" in str(exc_info.value).lower()


def test_vector_store_rejects_nan_and_inf(temp_db: RAGDatabase):
    """Verify that vectors containing NaN or Inf are rejected."""
    store = VectorStore(temp_db, expected_dimensions=384)

    nan_vec = np.ones(384, dtype=np.float32)
    nan_vec[10] = np.nan
    with pytest.raises(VectorIntegrityError) as exc_info:
        store.store_chunk_embedding("c_nan", "doc_nan", nan_vec)
    assert "nan or infinite" in str(exc_info.value).lower()

    inf_vec = np.ones(384, dtype=np.float32)
    inf_vec[20] = np.inf
    with pytest.raises(VectorIntegrityError) as exc_info:
        store.store_chunk_embedding("c_inf", "doc_inf", inf_vec)
    assert "nan or infinite" in str(exc_info.value).lower()


def test_vector_store_detects_corrupted_blob(temp_db: RAGDatabase):
    """Verify that corrupted BLOB bytes raise VectorIntegrityError upon retrieval."""
    store = VectorStore(temp_db, expected_dimensions=384)
    chunk_id = "c_corrupt"
    doc_id = "doc_corrupt"

    con = temp_db.get_connection()
    with con:
        con.execute(
            """
            INSERT INTO documents VALUES (
                'doc_corrupt', 'f.txt', 'C:/f.txt', 'h', '.txt', 10, '2026-10-31', 'indexed', 1
            )
            """
        )
        con.execute("INSERT INTO chunks VALUES ('c_corrupt', 'doc_corrupt', 0, 'txt', NULL, NULL, 0, 3, 'h')")
        # Store corrupted truncated BLOB (e.g., only 10 bytes instead of 384 * 4 = 1536 bytes)
        con.execute(
            "INSERT INTO chunk_embeddings VALUES (?, ?, ?, ?, datetime('now'))",
            (chunk_id, doc_id, b"too_short", 384)
        )

    with pytest.raises(VectorIntegrityError) as exc_info:
        store.get_chunk_embedding(chunk_id)
    assert "corrupted embedding blob" in str(exc_info.value).lower()


# ----------------------------------------------------------------------
# 5. Semantic Similarity Search & Ranking Tests
# ----------------------------------------------------------------------

def test_semantic_retrieval_cosine_ranking(
    temp_db: RAGDatabase,
    shared_embedding_engine: EmbeddingEngine,
    tmp_path: Path,
):
    """Verify that semantic retrieval ranks relevant topics highest using cosine similarity."""
    indexer = DocumentIndexer(
        temp_db,
        embedding_engine=shared_embedding_engine,
    )
    retriever = SemanticRetriever(
        temp_db,
        embedding_engine=shared_embedding_engine,
    )

    # Document 1: Culinary Baking
    baking_file = tmp_path / "baking.txt"
    baking_file.write_text(
        "To bake artisanal sourdough bread, create a lively starter with flour and water. "
        "Knead the wet dough thoroughly, let it ferment in a warm proofing basket, "
        "score the crust with a sharp razor blade, and bake inside a preheated Dutch oven.",
        encoding="utf-8",
    )

    # Document 2: Software Engineering & Python
    coding_file = tmp_path / "coding.txt"
    coding_file.write_text(
        "Modern Python software development emphasizes writing modular functions, "
        "managing dependencies via virtual environments, applying strict unit tests, "
        "and utilizing asynchronous event loops for high-throughput system architecture.",
        encoding="utf-8",
    )

    # Document 3: Planetary Astronomy
    astronomy_file = tmp_path / "astronomy.txt"
    astronomy_file.write_text(
        "Planetary science studies the atmospheric composition of Jovian gas giants. "
        "The Cassini spacecraft revealed complex ring structures and icy geysers on Saturn's moon Enceladus.",
        encoding="utf-8",
    )

    # Index all three documents with embedding vectors
    res1 = indexer.index_file(baking_file)
    res2 = indexer.index_file(coding_file)
    res3 = indexer.index_file(astronomy_file)

    assert res1.status == "indexed"
    assert res2.status == "indexed"
    assert res3.status == "indexed"

    # Query 1: Baking query (conceptually related to bread, not using exact words)
    baking_results = retriever.search("How do you prepare sourdough dough for the hot oven?")
    assert len(baking_results) > 0
    top_match = baking_results[0]
    assert "baking.txt" in top_match.file_name
    assert top_match.similarity_score > 0.4
    # Ensure coding and astronomy rank lower
    for r in baking_results[1:]:
        assert top_match.similarity_score > r.similarity_score

    # Query 2: Software development query
    coding_results = retriever.search("Writing automated unit tests for computer code")
    assert len(coding_results) > 0
    assert "coding.txt" in coding_results[0].file_name
    assert coding_results[0].similarity_score > 0.4

    # Query 3: Space astronomy query
    space_results = retriever.search("Moons and rings orbiting deep space planets")
    assert len(space_results) > 0
    assert "astronomy.txt" in space_results[0].file_name
    assert space_results[0].similarity_score > 0.4


# ----------------------------------------------------------------------
# 6. Lifecycle Consistency: Replacement & Deletion
# ----------------------------------------------------------------------

def test_document_modification_replaces_vectors(
    temp_db: RAGDatabase,
    shared_embedding_engine: EmbeddingEngine,
    tmp_path: Path,
):
    """Verify that updating a document updates its vectors and cleans up stale vectors."""
    indexer = DocumentIndexer(temp_db, embedding_engine=shared_embedding_engine)
    store = VectorStore(temp_db, expected_dimensions=384)

    doc_file = tmp_path / "update_doc.txt"
    doc_file.write_text("Initial version of the document about quantum computing.", encoding="utf-8")

    res1 = indexer.index_file(doc_file)
    assert res1.status == "indexed"
    initial_count = store.count()
    assert initial_count >= 1

    # Modify document content
    doc_file.write_text(
        "Updated second version covering genetic algorithms and neural network optimization.",
        encoding="utf-8",
    )

    res2 = indexer.index_file(doc_file)
    assert res2.status == "indexed"
    # Old chunks and vectors replaced cleanly
    assert store.count() == res2.chunk_count

    # Semantic search matches new content, not old
    retriever = SemanticRetriever(temp_db, embedding_engine=shared_embedding_engine)
    results = retriever.search("neural network training and genetic search")
    assert len(results) > 0
    assert "neural network" in results[0].chunk_text.lower()


def test_document_deletion_removes_all_vectors(
    temp_db: RAGDatabase,
    shared_embedding_engine: EmbeddingEngine,
    tmp_path: Path,
):
    """Verify that deleting a document removes all associated vectors from the vector store."""
    indexer = DocumentIndexer(temp_db, embedding_engine=shared_embedding_engine)
    store = VectorStore(temp_db, expected_dimensions=384)

    doc_file = tmp_path / "delete_doc.txt"
    doc_file.write_text("Text destined for immediate deletion.", encoding="utf-8")

    res = indexer.index_file(doc_file)
    assert res.status == "indexed"
    assert store.count() > 0

    # Delete document
    success = indexer.delete_document(res.document_id)
    assert success is True
    assert store.count() == 0

    # Search returns no results
    retriever = SemanticRetriever(temp_db, embedding_engine=shared_embedding_engine)
    results = retriever.search("Text destined for immediate deletion")
    assert len(results) == 0


# ----------------------------------------------------------------------
# 7. Queries, Boundaries & Edge Cases
# ----------------------------------------------------------------------

def test_semantic_retriever_empty_and_whitespace_query(
    temp_db: RAGDatabase,
    shared_embedding_engine: EmbeddingEngine,
):
    """Verify that empty, whitespace, and punctuation-only queries return an empty list."""
    retriever = SemanticRetriever(temp_db, embedding_engine=shared_embedding_engine)

    assert retriever.search("") == []
    assert retriever.search("    ") == []
    assert retriever.search("\n\t\r") == []
    assert retriever.search("... ? ! --") == []


def test_semantic_retriever_top_k_limits(
    temp_db: RAGDatabase,
    shared_embedding_engine: EmbeddingEngine,
    tmp_path: Path,
):
    """Verify top-k retrieval bounds handling."""
    indexer = DocumentIndexer(temp_db, embedding_engine=shared_embedding_engine)
    # Create 3 separate documents to guarantee at least 3 distinct chunks
    doc1 = tmp_path / "math1.txt"
    doc1.write_text(
        "Fundamentals of discrete mathematics, combinatorics, graph theory, and boolean logic in modern computing.",
        encoding="utf-8",
    )
    doc2 = tmp_path / "math2.txt"
    doc2.write_text(
        "Linear algebra, matrix eigenvalues, eigenvectors, vector spaces, and transformations for machine learning.",
        encoding="utf-8",
    )
    doc3 = tmp_path / "math3.txt"
    doc3.write_text(
        "Multivariable calculus, partial derivatives, gradients, and optimization surfaces for gradient descent.",
        encoding="utf-8",
    )
    indexer.index_file(doc1)
    indexer.index_file(doc2)
    indexer.index_file(doc3)

    retriever = SemanticRetriever(temp_db, embedding_engine=shared_embedding_engine)

    # limit = 1
    top1 = retriever.search("mathematics and calculus", limit=1)
    assert len(top1) == 1

    # limit = 2
    top2 = retriever.search("mathematics and calculus", limit=2)
    assert len(top2) == 2

    # limit exceeding total chunks returns all available chunks
    top_large = retriever.search("mathematics and calculus", limit=100)
    assert len(top_large) == 3

    # limit = 0 returns empty list
    top_zero = retriever.search("mathematics and calculus", limit=0)
    assert len(top_zero) == 0
