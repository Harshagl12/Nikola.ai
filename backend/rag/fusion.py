"""Reciprocal Rank Fusion (RRF) for combining keyword and semantic search results."""

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from backend.rag.config import DEFAULT_RRF_K
from backend.rag.keyword_retriever import KeywordSearchResult
from backend.rag.semantic_retriever import SemanticSearchResult


@dataclass(frozen=True)
class FusedSearchResult:
    """A combined search result ranked via Reciprocal Rank Fusion."""

    chunk_id: str
    document_id: str
    chunk_text: str
    file_name: str
    file_path: str
    page_number: Optional[int]
    section_title: Optional[str]
    rrf_score: float
    sources: Tuple[str, ...]  # ("keyword", "semantic"), ("keyword",), or ("semantic",)
    bm25_score: Optional[float] = None
    bm25_rank: Optional[int] = None
    similarity_score: Optional[float] = None
    similarity_rank: Optional[int] = None


class ReciprocalRankFusion:
    """Combines ranked candidate lists using Reciprocal Rank Fusion."""

    def __init__(self, k: int = DEFAULT_RRF_K):
        if k <= 0:
            raise ValueError(f"RRF constant k must be positive, got {k}")
        self.k = k

    def fuse(
        self,
        keyword_results: List[KeywordSearchResult],
        semantic_results: List[SemanticSearchResult],
        limit: Optional[int] = None,
    ) -> List[FusedSearchResult]:
        """Combine keyword and semantic search results using RRF ranking.

        Formula:
            RRF(d) = sum(1.0 / (k + rank_r(d))) for each result list r.

        Args:
            keyword_results: Candidates ranked by BM25.
            semantic_results: Candidates ranked by cosine similarity.
            limit: Maximum number of fused results to return.

        Returns:
            Deduplicated list of FusedSearchResult sorted by descending RRF score.
        """
        if limit is not None and limit <= 0:
            return []

        # Intermediate accumulation map keyed by stable chunk_id
        chunk_map: Dict[str, dict] = {}

        # 1. Process keyword results (1-based rank)
        seen_kw_chunks = set()
        for idx, kw in enumerate(keyword_results, start=1):
            if not kw or not kw.chunk_id:
                continue
            if kw.chunk_id in seen_kw_chunks:
                # Deduplicate: keep only the best rank for this chunk in the keyword stream
                continue
            seen_kw_chunks.add(kw.chunk_id)

            rrf_contrib = 1.0 / (self.k + idx)
            chunk_map[kw.chunk_id] = {
                "chunk_id": kw.chunk_id,
                "document_id": kw.document_id,
                "chunk_text": kw.chunk_text,
                "file_name": kw.file_name,
                "file_path": kw.file_path,
                "page_number": kw.page_number,
                "section_title": kw.section_title,
                "rrf_score": rrf_contrib,
                "sources": ["keyword"],
                "bm25_score": kw.bm25_score,
                "bm25_rank": idx,
                "similarity_score": None,
                "similarity_rank": None,
            }

        # 2. Process semantic results (1-based rank)
        seen_sem_chunks = set()
        for idx, sem in enumerate(semantic_results, start=1):
            if not sem or not sem.chunk_id:
                continue
            if sem.chunk_id in seen_sem_chunks:
                # Deduplicate: keep only the best rank for this chunk in the semantic stream
                continue
            seen_sem_chunks.add(sem.chunk_id)

            rrf_contrib = 1.0 / (self.k + idx)

            if sem.chunk_id in chunk_map:
                entry = chunk_map[sem.chunk_id]
                entry["rrf_score"] += rrf_contrib
                if "semantic" not in entry["sources"]:
                    entry["sources"].append("semantic")
                entry["similarity_score"] = sem.similarity_score
                entry["similarity_rank"] = idx
            else:
                chunk_map[sem.chunk_id] = {
                    "chunk_id": sem.chunk_id,
                    "document_id": sem.document_id,
                    "chunk_text": sem.chunk_text,
                    "file_name": sem.file_name,
                    "file_path": sem.file_path,
                    "page_number": sem.page_number,
                    "section_title": sem.section_title,
                    "rrf_score": rrf_contrib,
                    "sources": ["semantic"],
                    "bm25_score": None,
                    "bm25_rank": None,
                    "similarity_score": sem.similarity_score,
                    "similarity_rank": idx,
                }

        # 3. Deterministic sort: descending by rrf_score, tie-breaking by chunk_id
        sorted_entries = sorted(
            chunk_map.values(),
            key=lambda item: (-round(item["rrf_score"], 12), item["chunk_id"]),
        )

        # 4. Truncate to limit if requested
        if limit is not None:
            sorted_entries = sorted_entries[:limit]

        # 5. Convert to immutable FusedSearchResult objects
        results: List[FusedSearchResult] = []
        for e in sorted_entries:
            results.append(
                FusedSearchResult(
                    chunk_id=e["chunk_id"],
                    document_id=e["document_id"],
                    chunk_text=e["chunk_text"],
                    file_name=e["file_name"],
                    file_path=e["file_path"],
                    page_number=e["page_number"],
                    section_title=e["section_title"],
                    rrf_score=float(e["rrf_score"]),
                    sources=tuple(e["sources"]),
                    bm25_score=e["bm25_score"],
                    bm25_rank=e["bm25_rank"],
                    similarity_score=e["similarity_score"],
                    similarity_rank=e["similarity_rank"],
                )
            )

        return results


def reciprocal_rank_fusion(
    keyword_results: List[KeywordSearchResult],
    semantic_results: List[SemanticSearchResult],
    k: int = DEFAULT_RRF_K,
    limit: Optional[int] = None,
) -> List[FusedSearchResult]:
    """Convenience function to perform Reciprocal Rank Fusion on two result sets."""
    fusion = ReciprocalRankFusion(k=k)
    return fusion.fuse(keyword_results, semantic_results, limit=limit)

