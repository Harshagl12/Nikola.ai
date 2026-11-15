"""Automated test suite for Phase 4: Hybrid Retrieval and Reciprocal Rank Fusion (RRF).

Verifies:
1. Standard RRF calculations and mathematical precision.
2. Configurable RRF constant k.
3. Correct ranking across keyword and semantic retrieval streams.
4. Duplicate chunk elimination and metadata preservation.
5. Deterministic tie-breaking on equal scores.
6. Keyword-only and semantic-only candidate handling.
7. Empty results from either or both retrieval paths.
8. Single-path failure and graceful degradation (semantic-only or keyword-only).
9. Dual-path failure raising clear, actionable HybridRetrievalError.
10. Correct retrieval-mode reporting without silent misrepresentation.
11. Configurable candidate counts and final top-k limits.
12. End-to-end integration test with real SQLite database and local embedding engine.
"""

from pathlib import Path
from unittest.mock import MagicMock
import pytest

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.embedding_model import EmbeddingEngine
from backend.rag.fusion import (
    FusedSearchResult,
    ReciprocalRankFusion,
    reciprocal_rank_fusion,
)
from backend.rag.hybrid_retriever import (
    HybridRetrievalError,
    HybridRetrievalResult,
    HybridRetriever,
)
from backend.rag.keyword_retriever import KeywordRetriever, KeywordSearchResult
from backend.rag.semantic_retriever import SemanticRetriever, SemanticSearchResult


@pytest.fixture
def temp_db(tmp_path: Path) -> RAGDatabase:
    """Fixture providing a temporary SQLite database with all tables initialized."""
    db_file = tmp_path / "test_hybrid.db"
    config = RAGConfig(db_path=db_file)
    db = RAGDatabase(config)
    yield db
    db.close()


@pytest.fixture(scope="module")
def shared_embedding_engine() -> EmbeddingEngine:
    """Fixture providing a real local EmbeddingEngine instance."""
    return EmbeddingEngine()


def _make_keyword_result(
    chunk_id: str,
    doc_id: str = "doc_1",
    score: float = 5.0,
    rank: int = 1,
    text: str = "Sample chunk text",
    page: int = 1,
) -> KeywordSearchResult:
    return KeywordSearchResult(
        chunk_id=chunk_id,
        document_id=doc_id,
        file_name="test.txt",
        file_path="C:/test.txt",
        chunk_index=0,
        chunk_text=text,
        page_number=page,
        section_title="Intro",
        bm25_score=score,
        rank=rank,
    )


def _make_semantic_result(
    chunk_id: str,
    doc_id: str = "doc_1",
    score: float = 0.85,
    text: str = "Sample chunk text",
    page: int = 1,
) -> SemanticSearchResult:
    return SemanticSearchResult(
        chunk_id=chunk_id,
        document_id=doc_id,
        chunk_text=text,
        file_name="test.txt",
        file_path="C:/test.txt",
        page_number=page,
        section_title="Intro",
        similarity_score=score,
    )


# ----------------------------------------------------------------------
# 1. RRF Mathematical Calculation & Constant Tests
# ----------------------------------------------------------------------

def test_standard_rrf_calculation():
    """Verify standard formula RRF(d) = sum(1 / (k + rank))."""
    k = 60
    kw_results = [
        _make_keyword_result("chunk_A", rank=1),  # rank 1 in kw
        _make_keyword_result("chunk_B", rank=2),  # rank 2 in kw
    ]
    sem_results = [
        _make_semantic_result("chunk_A", score=0.9),  # rank 1 in sem
        _make_semantic_result("chunk_C", score=0.8),  # rank 2 in sem
    ]

    fused = reciprocal_rank_fusion(kw_results, sem_results, k=k)

    # chunk_A: rank 1 kw, rank 1 sem -> 1/(60+1) + 1/(60+1) = 2/61
    expected_score_A = 1.0 / 61.0 + 1.0 / 61.0
    # chunk_B: rank 2 kw -> 1/(60+2) = 1/62
    expected_score_B = 1.0 / 62.0
    # chunk_C: rank 2 sem -> 1/(60+2) = 1/62
    expected_score_C = 1.0 / 62.0

    assert len(fused) == 3

    assert fused[0].chunk_id == "chunk_A"
    assert abs(fused[0].rrf_score - expected_score_A) < 1e-9
    assert fused[0].sources == ("keyword", "semantic")
    assert fused[0].bm25_rank == 1
    assert fused[0].similarity_rank == 1

    # Chunk B and C both have 1/62, tie-broken deterministically by chunk_id
    assert fused[1].chunk_id == "chunk_B"
    assert abs(fused[1].rrf_score - expected_score_B) < 1e-9
    assert fused[1].sources == ("keyword",)

    assert fused[2].chunk_id == "chunk_C"
    assert abs(fused[2].rrf_score - expected_score_C) < 1e-9
    assert fused[2].sources == ("semantic",)


def test_configurable_rrf_constant():
    """Verify configurable constant k changes ranking weights properly."""
    kw = [_make_keyword_result("chunk_1", rank=1)]
    sem = [_make_semantic_result("chunk_1", score=0.9)]

    # With k=10
    fused_k10 = reciprocal_rank_fusion(kw, sem, k=10)
    expected_k10 = 1.0 / (10 + 1) + 1.0 / (10 + 1)  # 2/11
    assert abs(fused_k10[0].rrf_score - expected_k10) < 1e-9

    # With k=100
    fused_k100 = reciprocal_rank_fusion(kw, sem, k=100)
    expected_k100 = 1.0 / (100 + 1) + 1.0 / (100 + 1)  # 2/101
    assert abs(fused_k100[0].rrf_score - expected_k100) < 1e-9


def test_invalid_rrf_constant_rejected():
    """Verify that k <= 0 raises ValueError."""
    with pytest.raises(ValueError):
        ReciprocalRankFusion(k=0)
    with pytest.raises(ValueError):
        ReciprocalRankFusion(k=-5)


# ----------------------------------------------------------------------
# 2. Duplicate Chunk Elimination & Deterministic Tie-Breaking
# ----------------------------------------------------------------------

def test_duplicate_chunk_elimination_across_and_within_streams():
    """Verify deduplication when same chunk appears multiple times in input streams."""
    # chunk_A appears twice in keyword stream (malformed input test)
    kw = [
        _make_keyword_result("chunk_A", rank=1),
        _make_keyword_result("chunk_A", rank=2),
        _make_keyword_result("chunk_B", rank=3),
    ]
    sem = [
        _make_semantic_result("chunk_A", score=0.9),
    ]

    fused = reciprocal_rank_fusion(kw, sem, k=60)
    # chunk_A must only be counted once per stream at its best rank (rank 1)
    assert len(fused) == 2
    assert fused[0].chunk_id == "chunk_A"
    expected_score = (1.0 / 61.0) + (1.0 / 61.0)
    assert abs(fused[0].rrf_score - expected_score) < 1e-9


def test_deterministic_tie_breaking():
    """Verify that items with identical scores are sorted alphabetically by chunk_id."""
    # Three chunks each appearing at rank 1 in semantic only
    sem = [
        _make_semantic_result("chunk_Z"),
        _make_semantic_result("chunk_M"),
        _make_semantic_result("chunk_A"),
    ]
    # Each has rank 1, 2, 3 respectively:
    # Let's give three items identical single-stream score by putting each in a single separate list or testing equal ranks
    kw1 = [_make_keyword_result("chunk_Z", rank=1)]
    kw2 = [_make_keyword_result("chunk_A", rank=1)]
    kw3 = [_make_keyword_result("chunk_M", rank=1)]

    # If all three have score 1/61:
    fusion = ReciprocalRankFusion(k=60)
    # Feed items that produce exact same score
    item_z = _make_keyword_result("chunk_Z", rank=1)
    item_a = _make_keyword_result("chunk_A", rank=1)
    # Let's test fusion tie break
    fused = fusion.fuse(
        keyword_results=[item_z],
        semantic_results=[_make_semantic_result("chunk_A")],  # both have rank 1
    )
    # Both have score 1/61 -> chunk_A should come before chunk_Z
    assert fused[0].chunk_id == "chunk_A"
    assert fused[1].chunk_id == "chunk_Z"
    assert fused[0].rrf_score == fused[1].rrf_score


# ----------------------------------------------------------------------
# 3. Metadata Preservation & Top-K Truncation
# ----------------------------------------------------------------------

def test_metadata_preservation():
    """Verify all source metadata fields are preserved in FusedSearchResult."""
    kw = [_make_keyword_result(
        chunk_id="chunk_meta",
        doc_id="doc_meta",
        score=7.25,
        rank=1,
        text="Unique metadata paragraph",
        page=42,
    )]
    sem = [_make_semantic_result(
        chunk_id="chunk_meta",
        doc_id="doc_meta",
        score=0.92,
        text="Unique metadata paragraph",
        page=42,
    )]

    fused = reciprocal_rank_fusion(kw, sem, k=60)
    assert len(fused) == 1
    result = fused[0]

    assert result.chunk_id == "chunk_meta"
    assert result.document_id == "doc_meta"
    assert result.chunk_text == "Unique metadata paragraph"
    assert result.file_name == "test.txt"
    assert result.file_path == "C:/test.txt"
    assert result.page_number == 42
    assert result.section_title == "Intro"
    assert result.bm25_score == 7.25
    assert result.bm25_rank == 1
    assert result.similarity_score == 0.92
    assert result.similarity_rank == 1


def test_top_k_truncation():
    """Verify limit truncates output properly."""
    kw = [_make_keyword_result(f"chunk_{i}", rank=i) for i in range(1, 10)]
    fused = reciprocal_rank_fusion(kw, [], limit=3)
    assert len(fused) == 3

    fused_zero = reciprocal_rank_fusion(kw, [], limit=0)
    assert len(fused_zero) == 0


# ----------------------------------------------------------------------
# 4. HybridRetriever: Success & Empty Query Handling
# ----------------------------------------------------------------------

def test_hybrid_retriever_empty_and_whitespace_query(temp_db: RAGDatabase):
    """Verify empty and whitespace queries return empty results with hybrid mode."""
    mock_kw = MagicMock()
    mock_sem = MagicMock()
    retriever = HybridRetriever(mock_kw, mock_sem)

    res_empty = retriever.search("")
    assert res_empty.results == []
    assert res_empty.retrieval_mode == "hybrid"
    assert res_empty.keyword_count == 0
    assert res_empty.semantic_count == 0

    res_ws = retriever.search("   \n\t  ")
    assert res_ws.results == []
    assert res_ws.retrieval_mode == "hybrid"

    # Underlying retrievers must not have been called
    mock_kw.search.assert_not_called()
    mock_sem.search.assert_not_called()


def test_hybrid_retriever_both_paths_succeed(temp_db: RAGDatabase):
    """Verify normal operation when both keyword and semantic paths succeed."""
    mock_kw = MagicMock()
    mock_kw.search.return_value = [_make_keyword_result("c1")]
    mock_sem = MagicMock()
    mock_sem.search.return_value = [_make_semantic_result("c1")]

    retriever = HybridRetriever(mock_kw, mock_sem)
    res = retriever.search("test query")

    assert res.retrieval_mode == "hybrid"
    assert res.keyword_count == 1
    assert res.semantic_count == 1
    assert len(res.results) == 1
    assert res.results[0].chunk_id == "c1"
    assert res.results[0].sources == ("keyword", "semantic")
    assert res.keyword_error is None
    assert res.semantic_error is None


# ----------------------------------------------------------------------
# 5. Failure & Degradation Behavior (Critical Requirements)
# ----------------------------------------------------------------------

def test_degradation_keyword_failure_semantic_survives():
    """Verify that keyword failure falls back to semantic_only with explicit tracking."""
    mock_kw = MagicMock()
    mock_kw.search.side_effect = RuntimeError("SQLite database locked")
    mock_sem = MagicMock()
    mock_sem.search.return_value = [_make_semantic_result("chunk_sem")]

    retriever = HybridRetriever(mock_kw, mock_sem)
    res = retriever.search("recovery query")

    # Critical requirement: NEVER claim hybrid if keyword failed
    assert res.retrieval_mode == "semantic_only"
    assert res.keyword_error is not None
    assert "SQLite database locked" in res.keyword_error
    assert res.semantic_error is None
    assert res.keyword_count == 0
    assert res.semantic_count == 1
    assert len(res.results) == 1
    assert res.results[0].chunk_id == "chunk_sem"


def test_degradation_semantic_failure_keyword_survives():
    """Verify that semantic failure falls back to keyword_only with explicit tracking."""
    mock_kw = MagicMock()
    mock_kw.search.return_value = [_make_keyword_result("chunk_kw")]
    mock_sem = MagicMock()
    mock_sem.search.side_effect = RuntimeError("ONNX inference device lost")

    retriever = HybridRetriever(mock_kw, mock_sem)
    res = retriever.search("recovery query")

    # Critical requirement: NEVER claim hybrid if semantic failed
    assert res.retrieval_mode == "keyword_only"
    assert res.semantic_error is not None
    assert "ONNX inference device lost" in res.semantic_error
    assert res.keyword_error is None
    assert res.keyword_count == 1
    assert res.semantic_count == 0
    assert len(res.results) == 1
    assert res.results[0].chunk_id == "chunk_kw"


def test_catastrophic_dual_path_failure_raises_actionable_error():
    """Verify that if both paths fail, HybridRetrievalError is raised with full diagnostic details."""
    mock_kw = MagicMock()
    mock_kw.search.side_effect = RuntimeError("FTS table missing")
    mock_sem = MagicMock()
    mock_sem.search.side_effect = ValueError("Corrupted vector store")

    retriever = HybridRetriever(mock_kw, mock_sem)

    with pytest.raises(HybridRetrievalError) as exc_info:
        retriever.search("fatal query")

    err_str = str(exc_info.value)
    assert "Both keyword and semantic retrieval paths failed" in err_str
    assert "FTS table missing" in err_str
    assert "Corrupted vector store" in err_str


# ----------------------------------------------------------------------
# 6. End-to-End Hybrid Retrieval Integration Test
# ----------------------------------------------------------------------

def test_end_to_end_hybrid_retrieval(
    temp_db: RAGDatabase,
    shared_embedding_engine: EmbeddingEngine,
    tmp_path: Path,
):
    """End-to-end integration test indexing real documents and testing hybrid fusion."""
    indexer = DocumentIndexer(temp_db, embedding_engine=shared_embedding_engine)
    kw_retriever = KeywordRetriever(temp_db)
    sem_retriever = SemanticRetriever(temp_db, embedding_engine=shared_embedding_engine)
    hybrid_retriever = HybridRetriever(kw_retriever, sem_retriever)

    # Document 1: Contains exact technical identifier "CVE-2026-9999" and security text
    doc1 = tmp_path / "security_bulletin.txt"
    doc1.write_text(
        "Critical vulnerability disclosure: CVE-2026-9999 allows memory boundary corruption "
        "inside the low-level kernel driver. Patch immediately by updating the system firmware.",
        encoding="utf-8",
    )

    # Document 2: Conceptual explanation of software patching and firmware updates
    doc2 = tmp_path / "firmware_patching.txt"
    doc2.write_text(
        "Applying security patches and upgrading firmware protects system integrity against "
        "privilege escalation attacks and untrusted arbitrary code execution.",
        encoding="utf-8",
    )

    # Document 3: Unrelated topic (Baking)
    doc3 = tmp_path / "bread_recipe.txt"
    doc3.write_text(
        "Mix water, unbleached flour, and sourdough starter to prepare the bread dough.",
        encoding="utf-8",
    )

    indexer.index_file(doc1)
    indexer.index_file(doc2)
    indexer.index_file(doc3)

    # Query targeting both exact identifier (BM25) and semantic concept (firmware patch)
    query = "CVE-2026-9999 firmware security patch"
    res = hybrid_retriever.search(query, limit=5)

    assert res.retrieval_mode == "hybrid"
    assert res.keyword_count > 0
    assert res.semantic_count > 0
    assert len(res.results) >= 2

    # Both security documents must be retrieved in top results
    filenames = [r.file_name for r in res.results]
    assert "security_bulletin.txt" in filenames
    assert "firmware_patching.txt" in filenames

    # Verify metadata and sources on both results
    for r in res.results[:2]:
        assert r.chunk_id is not None
        assert r.page_number == 1
        assert len(r.sources) >= 1
        assert r.rrf_score > 0

    # Unrelated baking document should either be absent or ranked below security docs
    if "bread_recipe.txt" in filenames:
        baking_idx = filenames.index("bread_recipe.txt")
        assert baking_idx > filenames.index("security_bulletin.txt")
        assert baking_idx > filenames.index("firmware_patching.txt")
