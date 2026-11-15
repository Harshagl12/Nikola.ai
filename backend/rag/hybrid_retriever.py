"""Hybrid retriever combining keyword (FTS5/BM25) and semantic retrieval via RRF."""

from dataclasses import dataclass
from typing import List, Optional

from backend.rag.config import RAGConfig
from backend.rag.fusion import FusedSearchResult, ReciprocalRankFusion
from backend.rag.keyword_retriever import KeywordRetriever, KeywordSearchResult
from backend.rag.semantic_retriever import SemanticRetriever, SemanticSearchResult


class HybridRetrievalError(Exception):
    """Raised when hybrid retrieval fails catastrophically across all search paths."""
    pass


@dataclass(frozen=True)
class HybridRetrievalResult:
    """Complete result container for a hybrid retrieval operation."""

    results: List[FusedSearchResult]
    retrieval_mode: str  # "hybrid", "keyword_only", "semantic_only"
    keyword_count: int
    semantic_count: int
    query: str
    rrf_k: int
    keyword_error: Optional[str] = None
    semantic_error: Optional[str] = None


class HybridRetriever:
    """Coordinates multi-path document retrieval across BM25 keyword search and dense semantic search."""

    def __init__(
        self,
        keyword_retriever: KeywordRetriever,
        semantic_retriever: SemanticRetriever,
        config: Optional[RAGConfig] = None,
    ):
        self.keyword_retriever = keyword_retriever
        self.semantic_retriever = semantic_retriever
        self.config = config or getattr(keyword_retriever, "config", None) or RAGConfig()

    def search(
        self,
        query: str,
        limit: Optional[int] = None,
        keyword_limit: Optional[int] = None,
        semantic_limit: Optional[int] = None,
        rrf_k: Optional[int] = None,
    ) -> HybridRetrievalResult:
        """Execute hybrid search using BM25 and semantic vectors, fused via RRF.

        Args:
            query: User's search query or question.
            limit: Maximum number of fused candidate results to return (default: config.hybrid_limit).
            keyword_limit: Max candidates to fetch from BM25 (default: config.keyword_candidate_limit).
            semantic_limit: Max candidates to fetch from semantic (default: config.semantic_candidate_limit).
            rrf_k: RRF constant k (default: config.rrf_k).

        Returns:
            HybridRetrievalResult with ranked results and transparent degradation tracking.

        Raises:
            HybridRetrievalError: If both retrieval paths fail.
        """
        # Resolve configuration values safely with fallback to system defaults
        k_val = rrf_k if rrf_k is not None else getattr(self.config, "rrf_k", 60)
        try:
            resolved_k = int(k_val)
        except (ValueError, TypeError):
            resolved_k = 60

        limit_val = limit if limit is not None else getattr(self.config, "hybrid_limit", 10)
        try:
            resolved_limit = int(limit_val)
        except (ValueError, TypeError):
            resolved_limit = 10

        kw_limit_val = keyword_limit if keyword_limit is not None else getattr(self.config, "keyword_candidate_limit", 20)
        try:
            kw_limit = int(kw_limit_val)
        except (ValueError, TypeError):
            kw_limit = 20

        sem_limit_val = semantic_limit if semantic_limit is not None else getattr(self.config, "semantic_candidate_limit", 20)
        try:
            sem_limit = int(sem_limit_val)
        except (ValueError, TypeError):
            sem_limit = 20

        # Fast-path for empty or whitespace-only queries
        if not query or not isinstance(query, str) or not query.strip():
            return HybridRetrievalResult(
                results=[],
                retrieval_mode="hybrid",
                keyword_count=0,
                semantic_count=0,
                query=query or "",
                rrf_k=resolved_k,
            )

        keyword_results: List[KeywordSearchResult] = []
        semantic_results: List[SemanticSearchResult] = []
        keyword_failed = False
        semantic_failed = False
        keyword_error_msg: Optional[str] = None
        semantic_error_msg: Optional[str] = None

        # 1. Execute keyword retrieval
        try:
            keyword_results = self.keyword_retriever.search(query, limit=kw_limit)
        except Exception as err:
            keyword_failed = True
            keyword_error_msg = f"{type(err).__name__}: {err}"

        # 2. Execute semantic retrieval
        try:
            semantic_results = self.semantic_retriever.search(query, limit=sem_limit)
        except Exception as err:
            semantic_failed = True
            semantic_error_msg = f"{type(err).__name__}: {err}"

        # 3. Handle dual failure explicitly
        if keyword_failed and semantic_failed:
            raise HybridRetrievalError(
                f"Both keyword and semantic retrieval paths failed. "
                f"Keyword failure: {keyword_error_msg}. "
                f"Semantic failure: {semantic_error_msg}."
            )

        # 4. Determine verified retrieval mode
        if keyword_failed:
            retrieval_mode = "semantic_only"
        elif semantic_failed:
            retrieval_mode = "keyword_only"
        else:
            retrieval_mode = "hybrid"

        # 5. Fuse candidate lists via Reciprocal Rank Fusion
        fusion = ReciprocalRankFusion(k=resolved_k)
        fused_results = fusion.fuse(
            keyword_results=keyword_results,
            semantic_results=semantic_results,
            limit=resolved_limit,
        )

        return HybridRetrievalResult(
            results=fused_results,
            retrieval_mode=retrieval_mode,
            keyword_count=len(keyword_results),
            semantic_count=len(semantic_results),
            query=query,
            rrf_k=resolved_k,
            keyword_error=keyword_error_msg,
            semantic_error=semantic_error_msg,
        )
