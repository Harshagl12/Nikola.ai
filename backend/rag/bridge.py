"""Persistent JSON-lines stdio bridge for Bigfoot Hybrid RAG.

Provides a long-running, robust process communicating with Electron Main over stdio:
- Reads one JSON request per line from stdin.
- Writes exactly one JSON response per line to stdout.
- Diagnostic logs, warnings, and traces are strictly directed to stderr.
- Initializes and maintains reusable RAG components (Database, VectorStore,
  EmbeddingEngine, Retrievers, Indexer, ContextBuilder) across requests.
"""

from dataclasses import asdict
import json
from pathlib import Path
import sys
import time
import traceback
from typing import Any, Dict, List, Optional

from backend.rag.citations import CitationHandler, CitationSource
from backend.rag.config import (
    DEFAULT_HYBRID_LIMIT,
    SUPPORTED_EXTENSIONS,
    RAGConfig,
    get_default_db_path,
    get_default_model_dir,
)
from backend.rag.context_builder import ContextBuilder
from backend.rag.database import DatabaseError, RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.document_loader import (
    EmptyFileError,
    FileTooLargeError,
    SecurityValidationError,
    UnsupportedFormatError,
)
from backend.rag.embedding_model import EmbeddingEngine, get_embedding_engine
from backend.rag.fusion import FusedSearchResult
from backend.rag.generator import DEFAULT_SYSTEM_PROMPT
from backend.rag.hybrid_retriever import HybridRetriever
from backend.rag.keyword_retriever import KeywordRetriever
from backend.rag.processor import DocumentProcessor
from backend.rag.readiness import check_rag_readiness
from backend.rag.semantic_retriever import SemanticRetriever
from backend.rag.vector_store import VectorStore


def log_stderr(message: str) -> None:
    """Write diagnostic message to stderr to preserve stdout protocol integrity."""
    sys.stderr.write(f"[RAG-Bridge] {message}\n")
    sys.stderr.flush()


class RAGBridgeServer:
    """Manages long-running RAG lifecycle and dispatches JSON-lines requests."""

    def __init__(self, db_path: Optional[str | Path] = None, model_dir: Optional[str | Path] = None):
        self.start_time = time.time()
        self.db_path = Path(db_path) if db_path else get_default_db_path()
        self.model_dir = Path(model_dir) if model_dir else get_default_model_dir()

        log_stderr(f"Initializing RAGBridgeServer with db_path='{self.db_path}' model_dir='{self.model_dir}'")

        self.config = RAGConfig(
            db_path=self.db_path,
            model_dir=self.model_dir,
        )

        # 1. Initialize Database
        self.db = RAGDatabase(self.config)

        # 2. Embedding Engine (reuse cached singleton)
        self.embedding_engine: Optional[EmbeddingEngine] = None
        try:
            self.embedding_engine = get_embedding_engine(self.model_dir)
            log_stderr("EmbeddingEngine singleton successfully initialized and ready.")
        except Exception as err:
            log_stderr(f"Warning: EmbeddingEngine initialization deferred/failed: {err}")

        # 3. Vector Store
        self.vector_store: Optional[VectorStore] = None
        if self.embedding_engine is not None:
            self.vector_store = VectorStore(self.db, expected_dimensions=self.embedding_engine.dimensions)

        # 4. Processor & Indexer
        self.processor = DocumentProcessor(self.config)
        self.indexer = DocumentIndexer(
            database=self.db,
            processor=self.processor,
            embedding_engine=self.embedding_engine,
            vector_store=self.vector_store,
        )

        # 5. Retrievers
        self.keyword_retriever = KeywordRetriever(self.db, self.config)
        self.semantic_retriever: Optional[SemanticRetriever] = None
        if self.embedding_engine is not None and self.vector_store is not None:
            self.semantic_retriever = SemanticRetriever(
                database=self.db,
                embedding_engine=self.embedding_engine,
                vector_store=self.vector_store,
                config=self.config,
            )

        self.hybrid_retriever: Optional[HybridRetriever] = None
        if self.semantic_retriever is not None:
            self.hybrid_retriever = HybridRetriever(
                keyword_retriever=self.keyword_retriever,
                semantic_retriever=self.semantic_retriever,
                config=self.config,
            )

        # 6. Context Builder
        self.context_builder = ContextBuilder(self.config)

        log_stderr("RAGBridgeServer components initialized.")

    def handle_request(self, req: Dict[str, Any]) -> Dict[str, Any]:
        """Validate and dispatch a single request dictionary."""
        req_id = req.get("id")
        op = req.get("op")
        params = req.get("params") or {}

        if not op or not isinstance(op, str):
            return self._make_error(req_id, "INVALID_REQUEST", "Missing or invalid 'op' field")

        handler_map = {
            "health": self.op_health,
            "readiness": self.op_readiness,
            "index_document": self.op_index_document,
            "list_documents": self.op_list_documents,
            "delete_document": self.op_delete_document,
            "search": self.op_search,
            "prepare_answer": self.op_prepare_answer,
            "finalize_answer": self.op_finalize_answer,
        }

        handler = handler_map.get(op)
        if not handler:
            return self._make_error(req_id, "UNKNOWN_OPERATION", f"Operation '{op}' is not supported")

        try:
            result = handler(params)
            return {"id": req_id, "ok": True, "result": result}
        except (SecurityValidationError, UnsupportedFormatError, EmptyFileError, FileTooLargeError) as err:
            return self._make_error(req_id, "DOCUMENT_VALIDATION_ERROR", str(err))
        except DatabaseError as err:
            return self._make_error(req_id, "DATABASE_ERROR", str(err))
        except Exception as err:
            log_stderr(f"Error handling op='{op}': {traceback.format_exc()}")
            return self._make_error(req_id, "INTERNAL_ERROR", str(err))

    def _make_error(self, req_id: Any, code: str, message: str) -> Dict[str, Any]:
        return {
            "id": req_id,
            "ok": False,
            "error": {
                "code": code,
                "message": message,
            },
        }

    # --- Operation Handlers ---

    def op_health(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Fast ping/uptime health check."""
        import os
        return {
            "status": "ok",
            "pid": os.getpid(),
            "uptime_seconds": round(time.time() - self.start_time, 2),
            "db_path": str(self.db_path),
            "embedding_loaded": self.embedding_engine is not None,
        }

    def op_readiness(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Comprehensive live readiness evaluation."""
        qwen_status = params.get("qwen_status")
        qwen_label = params.get("qwen_label")
        return check_rag_readiness(
            config=self.config,
            qwen_status=qwen_status,
            qwen_label=qwen_label,
        )

    def op_index_document(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Validate and index a document file."""
        file_path = params.get("file_path")
        if not file_path or not isinstance(file_path, str):
            raise SecurityValidationError("Missing or invalid 'file_path' parameter")

        target_path = Path(file_path).resolve()
        if not target_path.exists() or not target_path.is_file():
            raise SecurityValidationError(f"File not found or is not a regular file: {target_path}")

        ext = target_path.suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            raise UnsupportedFormatError(
                f"Unsupported file format '{ext}'. Supported formats: {sorted(SUPPORTED_EXTENSIONS)}"
            )

        res = self.indexer.index_file(target_path)
        return {
            "status": res.status,
            "document_id": res.document_id,
            "file_name": res.file_name,
            "file_path": res.file_path,
            "chunk_count": res.chunk_count,
            "message": res.message,
        }

    def op_list_documents(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List all indexed documents with metadata."""
        docs = self.indexer.list_documents()
        return {"documents": docs, "count": len(docs)}

    def op_delete_document(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Delete an indexed document and all its chunks, FTS records, and vectors."""
        document_id = params.get("document_id")
        if not document_id or not isinstance(document_id, str):
            raise ValueError("Missing or invalid 'document_id' parameter")

        deleted = self.indexer.delete_document(document_id.strip())
        return {"deleted": deleted, "document_id": document_id}

    def op_search(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Execute hybrid search (or keyword search fallback) returning ranked chunk snippets."""
        query = params.get("query")
        if query is None or not isinstance(query, str):
            raise ValueError("Missing or invalid 'query' parameter")

        limit = params.get("limit")
        limit_val = int(limit) if limit is not None else DEFAULT_HYBRID_LIMIT
        limit_val = max(1, min(limit_val, 100))  # clamp between 1 and 100

        if self.hybrid_retriever is not None:
            search_res = self.hybrid_retriever.search(query, limit=limit_val)
            fused_chunks = search_res.results
            retrieval_mode = search_res.retrieval_mode
            kw_count = search_res.keyword_count
            sem_count = search_res.semantic_count
            rrf_k = search_res.rrf_k
            kw_err = search_res.keyword_error
            sem_err = search_res.semantic_error
        else:
            # Fallback to keyword-only retriever if semantic engine could not be initialized
            kw_results = self.keyword_retriever.search(query, limit=limit_val)
            fused_chunks = [
                FusedSearchResult(
                    chunk_id=c.chunk_id,
                    document_id=c.document_id,
                    chunk_text=c.chunk_text,
                    file_name=c.file_name,
                    file_path=c.file_path,
                    page_number=c.page_number,
                    section_title=c.section_title,
                    rrf_score=round(1.0 / (60 + idx + 1), 6),
                    sources=("keyword",),
                    bm25_rank=idx + 1,
                    bm25_score=c.bm25_score,
                )
                for idx, c in enumerate(kw_results)
            ]
            retrieval_mode = "keyword_only"
            kw_count = len(kw_results)
            sem_count = 0
            rrf_k = 60
            kw_err = None
            sem_err = "Semantic retriever unavailable"

        formatted_results = []
        for c in fused_chunks:
            formatted_results.append({
                "chunk_id": c.chunk_id,
                "document_id": c.document_id,
                "file_name": c.file_name,
                "file_path": c.file_path,
                "page_number": c.page_number,
                "section_title": c.section_title,
                "chunk_text": c.chunk_text,
                "rrf_score": c.rrf_score,
                "sources": list(c.sources),
                "bm25_rank": c.bm25_rank,
                "bm25_score": c.bm25_score,
                "similarity_rank": c.similarity_rank,
                "similarity_score": c.similarity_score,
            })

        return {
            "query": query,
            "retrieval_mode": retrieval_mode,
            "keyword_count": kw_count,
            "semantic_count": sem_count,
            "rrf_k": rrf_k,
            "keyword_error": kw_err,
            "semantic_error": sem_err,
            "results": formatted_results,
            "count": len(formatted_results),
        }

    def op_prepare_answer(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Retrieve evidence and assemble untrusted bounded context for Electron Main Qwen3 generation."""
        query = params.get("query")
        if not query or not isinstance(query, str) or not query.strip():
            return {
                "can_answer": False,
                "abstention_reason": "No search question provided.",
                "system_prompt": DEFAULT_SYSTEM_PROMPT,
                "user_prompt": "",
                "bounded_context": "",
                "sources": [],
                "retrieval_mode": "none",
                "truncated": False,
            }

        search_output = self.op_search(params)
        raw_results = search_output["results"]

        if not raw_results:
            return {
                "can_answer": False,
                "abstention_reason": "I couldn't find sufficient information in the indexed documents to answer this confidently.",
                "system_prompt": DEFAULT_SYSTEM_PROMPT,
                "user_prompt": query,
                "bounded_context": "",
                "sources": [],
                "retrieval_mode": search_output["retrieval_mode"],
                "truncated": False,
            }

        # Convert result dicts back to FusedSearchResult items for ContextBuilder
        fused_items = [
            FusedSearchResult(
                chunk_id=r["chunk_id"],
                document_id=r["document_id"],
                chunk_text=r["chunk_text"],
                file_name=r["file_name"],
                file_path=r["file_path"],
                page_number=r.get("page_number"),
                section_title=r.get("section_title"),
                rrf_score=r["rrf_score"],
                sources=tuple(r["sources"]),
                bm25_rank=r.get("bm25_rank"),
                bm25_score=r.get("bm25_score"),
                similarity_rank=r.get("similarity_rank"),
                similarity_score=r.get("similarity_score"),
            )
            for r in raw_results
        ]

        bounded_ctx = self.context_builder.build_context(fused_items)

        sources_payload = [
            {
                "citation_id": s.citation_id,
                "chunk_id": s.chunk_id,
                "document_id": s.document_id,
                "file_name": s.file_name,
                "file_path": s.file_path,
                "page_number": s.page_number,
                "section_title": s.section_title,
            }
            for s in bounded_ctx.citations
        ]

        user_prompt = f"{bounded_ctx.context_text}\n\nUser Question: {query}"

        return {
            "can_answer": True,
            "abstention_reason": None,
            "system_prompt": DEFAULT_SYSTEM_PROMPT,
            "user_prompt": user_prompt,
            "bounded_context": bounded_ctx.context_text,
            "sources": sources_payload,
            "retrieval_mode": search_output["retrieval_mode"],
            "truncated": bounded_ctx.truncated_chunks > 0,
            "total_estimated_tokens": bounded_ctx.estimated_token_count,
            "keyword_count": search_output.get("keyword_count", 0),
            "semantic_count": search_output.get("semantic_count", 0),
            "chunk_count": len(fused_items),
            "document_count": len(self.indexer.list_documents()),
        }

    def op_finalize_answer(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Validate citations and sanitize raw Qwen3 generation text."""
        raw_answer = params.get("raw_answer") or ""
        sources_data = params.get("sources") or []

        allowed_sources: List[CitationSource] = []
        for s in sources_data:
            allowed_sources.append(CitationSource(
                citation_id=str(s.get("citation_id", "")),
                chunk_id=str(s.get("chunk_id", "")),
                document_id=str(s.get("document_id", "")),
                file_name=str(s.get("file_name", "")),
                file_path=str(s.get("file_path", "")),
                page_number=s.get("page_number"),
                section_title=s.get("section_title"),
            ))

        valid_citations, invalid_citations = CitationHandler.extract_and_validate_citations(
            raw_answer,
            allowed_sources,
        )

        cleaned_answer = CitationHandler.clean_invalid_citations(raw_answer, invalid_citations)

        return {
            "answer": cleaned_answer,
            "raw_answer": raw_answer,
            "valid_citations": [
                {
                    "citation_id": v.citation_id,
                    "chunk_id": v.chunk_id,
                    "document_id": v.document_id,
                    "file_name": v.file_name,
                    "file_path": v.file_path,
                    "page_number": v.page_number,
                    "section_title": v.section_title,
                }
                for v in valid_citations
            ],
            "invalid_citations": invalid_citations,
            "citation_count": len(valid_citations),
        }


def run_bridge_loop(server: RAGBridgeServer) -> None:
    """Read JSON lines from stdin, process with server, and write JSON lines to stdout."""
    log_stderr("RAGBridgeServer entering standard I/O loop. Ready for requests.")

    for line in sys.stdin:
        line_clean = line.strip()
        if not line_clean:
            continue

        try:
            req = json.loads(line_clean)
        except json.JSONDecodeError as err:
            err_resp = {
                "id": None,
                "ok": False,
                "error": {
                    "code": "MALFORMED_JSON",
                    "message": f"Could not parse JSON line: {err}",
                },
            }
            sys.stdout.write(json.dumps(err_resp) + "\n")
            sys.stdout.flush()
            continue

        # Check explicit shutdown request
        if req.get("op") == "shutdown":
            log_stderr("Shutdown requested. Terminating bridge gracefully.")
            resp = {"id": req.get("id"), "ok": True, "result": {"shutdown": True}}
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
            break

        # Dispatch request
        resp = server.handle_request(req)
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()

    log_stderr("RAGBridgeServer loop ended. Process exiting.")


def main() -> None:
    """CLI entrypoint for persistent bridge process."""
    import argparse

    parser = argparse.ArgumentParser(description="Bigfoot Persistent RAG JSON-Lines Bridge")
    parser.add_argument("--db-path", type=str, default=None, help="Path to SQLite database file")
    parser.add_argument("--model-dir", type=str, default=None, help="Path to ONNX model directory")
    args = parser.parse_args()

    try:
        server = RAGBridgeServer(db_path=args.db_path, model_dir=args.model_dir)
        run_bridge_loop(server)
    except Exception as err:
        log_stderr(f"Fatal startup error in RAGBridgeServer: {traceback.format_exc()}")
        sys.exit(1)


if __name__ == "__main__":
    main()
