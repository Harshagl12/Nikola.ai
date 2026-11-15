"""Keyword retrieval engine using SQLite FTS5 and BM25 ranking."""

import re
import sqlite3
from dataclasses import dataclass
from typing import List, Optional

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase


@dataclass(frozen=True)
class KeywordSearchResult:
    """Represents a chunk retrieved by keyword matching with BM25 ranking."""

    chunk_id: str
    document_id: str
    file_name: str
    file_path: str
    chunk_index: int
    chunk_text: str
    page_number: Optional[int]
    section_title: Optional[str]
    bm25_score: float
    rank: int


class KeywordRetriever:
    """Performs full-text keyword retrieval using SQLite FTS5 with BM25 scoring."""

    def __init__(self, database: RAGDatabase, config: Optional[RAGConfig] = None):
        self.db = database
        self.config = config or database.config

    @classmethod
    def extract_search_tokens(cls, query: str) -> List[str]:
        """Extract clean, alphanumeric search tokens from an arbitrary user query.

        - Strips punctuation and symbols.
        - Removes standalone boolean operators (AND, OR, NOT, NEAR).
        - Escapes quotes.
        """
        if not query or not query.strip():
            return []

        raw_tokens = re.findall(r"[A-Za-z0-9_\-\.]+", query)
        safe_tokens: List[str] = []

        for token in raw_tokens:
            token = token.strip(".-")
            if not token:
                continue
            if token.upper() in {"AND", "OR", "NOT", "NEAR"}:
                continue
            clean = token.replace('"', '""')
            safe_tokens.append(clean)

        return safe_tokens

    @classmethod
    def sanitize_query(cls, query: str) -> str:
        """Sanitize an arbitrary query into a valid FTS5 MATCH expression."""
        tokens = cls.extract_search_tokens(query)
        if not tokens:
            return ""
        return " ".join(f'"{t}"*' for t in tokens)

    def search(self, query: str, limit: Optional[int] = None) -> List[KeywordSearchResult]:
        """Execute BM25 keyword search over indexed document chunks.

        Tries strict AND matching first. If no results match all terms (e.g. conversational
        queries containing extraneous words), falls back to OR matching with BM25 ranking.

        Returns:
            List of KeywordSearchResult sorted in descending relevance order (best rank first).
        """
        effective_limit = limit or self.config.keyword_candidate_limit
        if effective_limit <= 0:
            return []

        tokens = self.extract_search_tokens(query)
        if not tokens:
            return []

        con = self.db.get_connection()
        sql = """
            SELECT
                f.chunk_id,
                f.document_id,
                bm25(chunks_fts) AS raw_bm25,
                c.chunk_index,
                c.chunk_text,
                c.page_number,
                c.section_title,
                d.file_name,
                d.file_path
            FROM chunks_fts f
            JOIN chunks c ON f.chunk_id = c.chunk_id
            JOIN documents d ON f.document_id = d.document_id
            WHERE chunks_fts MATCH ?
            ORDER BY raw_bm25 ASC
            LIMIT ?
        """

        cur = con.cursor()
        rows = []

        # 1. Try strict AND matching (all search tokens must match)
        and_query = " ".join(f'"{t}"*' for t in tokens)
        try:
            cur.execute(sql, (and_query, effective_limit))
            rows = cur.fetchall()
        except sqlite3.OperationalError:
            rows = []

        # 2. If AND yielded 0 results, fall back to OR matching with BM25 ranking
        if not rows and len(tokens) > 1:
            or_query = " OR ".join(f'"{t}"*' for t in tokens)
            try:
                cur.execute(sql, (or_query, effective_limit))
                rows = cur.fetchall()
            except sqlite3.OperationalError:
                rows = []

        results: List[KeywordSearchResult] = []
        for idx, row in enumerate(rows):
            raw_bm25 = float(row["raw_bm25"])
            # Convert to positive score where higher is better: score = -raw_bm25
            score = -raw_bm25

            results.append(KeywordSearchResult(
                chunk_id=str(row["chunk_id"]),
                document_id=str(row["document_id"]),
                file_name=str(row["file_name"]),
                file_path=str(row["file_path"]),
                chunk_index=int(row["chunk_index"]),
                chunk_text=str(row["chunk_text"]),
                page_number=int(row["page_number"]) if row["page_number"] is not None else None,
                section_title=str(row["section_title"]) if row["section_title"] is not None else None,
                bm25_score=score,
                rank=idx + 1,
            ))

        return results
