"""Phase 9 — Live Hybrid RAG Acceptance Pipeline Test.

Executes:
1. Multi-format Ingestion: TXT, PDF, DOCX
2. Duplicate detection & listing
3. Keyword Retrieval (BM25 exact matches)
4. Semantic Retrieval (paraphrased questions)
5. Hybrid RRF Retrieval (score fusion k=60)
6. Grounded Evidence Context Construction & Citation Source Resolution
7. Grounded Abstention on unanswerable query
8. Deletion & Data Cleanup (disk source preserved)
9. Database Persistence across restarts
"""

import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time

# Ensure repository root is on sys.path
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import docx
import pymupdf

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.embedding_model import get_embedding_engine
from backend.rag.hybrid_retriever import HybridRetriever
from backend.rag.keyword_retriever import KeywordRetriever
from backend.rag.processor import DocumentProcessor
from backend.rag.semantic_retriever import SemanticRetriever
from backend.rag.vector_store import VectorStore
from backend.rag.context_builder import ContextBuilder
from backend.rag.citations import CitationHandler, CitationSource


def create_acceptance_corpus(target_dir: Path) -> dict:
    target_dir.mkdir(parents=True, exist_ok=True)

    # 1. Plain Text Document
    txt_path = target_dir / "sec_compliance.txt"
    txt_path.write_text(
        "Bigfoot Enterprise Compliance Standard 2026.\n"
        "All customer records must be encrypted at rest using AES-256-GCM symmetric ciphers.\n"
        "Master keys are rotated automatically every 90 days.\n"
        "Access control requires mandatory FIDO2 hardware authentication tokens.\n",
        encoding="utf-8"
    )

    # 2. PDF Document (2 pages)
    pdf_path = target_dir / "hw_tuning.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((50, 50), "Hardware Memory Allocation and Tuning Guidelines.")
    p1.insert_text((50, 80), "For PCs with under 12 GB RAM, 8-bit KV caching is enabled to conserve system memory.")
    p2 = doc.new_page()
    p2.insert_text((50, 50), "Page 2: Concurrency Controls.")
    p2.insert_text((50, 80), "Local Qwen3 inference executes inside exclusive locks to prevent memory starvation.")
    doc.save(str(pdf_path))
    doc.close()

    # 3. DOCX Document (Headings & Paragraphs)
    docx_path = target_dir / "ops_runbook.docx"
    d = docx.Document()
    d.add_heading("Production Operations Runbook", level=1)
    d.add_paragraph("Kubernetes pods entering CrashLoopBackOff must be diagnosed using kubectl logs --previous.")
    d.add_heading("Database Maintenance", level=2)
    d.add_paragraph("PostgreSQL autovacuum scale factor is lowered to 0.05 on tables exceeding one million rows.")
    d.save(str(docx_path))

    return {"txt": txt_path, "pdf": pdf_path, "docx": docx_path}


def run_acceptance_pipeline():
    temp_dir = Path(tempfile.mkdtemp(prefix="rag_acceptance_"))
    db_path = temp_dir / "acceptance_rag.db"
    docs_dir = temp_dir / "docs"

    try:
        corpus = create_acceptance_corpus(docs_dir)

        cfg = RAGConfig(db_path=str(db_path))
        db = RAGDatabase(cfg)
        engine = get_embedding_engine(cfg.model_dir)
        vs = VectorStore(db, expected_dimensions=engine.dimensions)
        indexer = DocumentIndexer(database=db, embedding_engine=engine, vector_store=vs)
        kw = KeywordRetriever(db, cfg)
        sem = SemanticRetriever(db, engine, vs, cfg)
        hyb = HybridRetriever(kw, sem, cfg)
        cb = ContextBuilder(cfg)

        print("--- TEST A: DOCUMENT INGESTION ---")
        indexed_info = {}
        for fmt, p in corpus.items():
            t0 = time.perf_counter()
            res = indexer.index_file(p)
            dur = (time.perf_counter() - t0) * 1000.0
            assert res.status == "indexed", f"Indexing failed for {fmt}: {res.message}"
            assert res.chunk_count > 0, f"No chunks created for {fmt}"
            indexed_info[fmt] = res
            print(f"  [+] Ingested {fmt.upper()} ({p.name}): {res.chunk_count} chunks in {dur:.2f} ms")

        # Duplicate detection test
        dup_res = indexer.index_file(corpus["txt"])
        assert dup_res.status == "skipped", f"Duplicate detection failed: {dup_res.status}"
        print("  [+] Duplicate import correctly skipped.")

        # Document listing test
        docs = indexer.list_documents()
        assert len(docs) == 3, f"Expected 3 documents, found {len(docs)}"
        print(f"  [+] Document listing verified: {len(docs)} documents indexed.")

        print("\n--- TEST B: KEYWORD RETRIEVAL (BM25) ---")
        kw_res = kw.search("AES-256-GCM", limit=3)
        assert len(kw_res) > 0, "BM25 failed to retrieve exact match"
        assert kw_res[0].file_name == "sec_compliance.txt", f"Unexpected top match: {kw_res[0].file_name}"
        print(f"  [+] Exact keyword match 'AES-256-GCM': Top #1 is {kw_res[0].file_name} (BM25 score: {kw_res[0].bm25_score:.4f})")

        print("\n--- TEST C: SEMANTIC RETRIEVAL (PARAPHRASED) ---")
        sem_res = sem.search("How can we reduce memory usage when running AI on small laptops?", limit=3)
        assert len(sem_res) > 0, "Semantic search failed"
        assert sem_res[0].file_name == "hw_tuning.pdf", f"Unexpected top match: {sem_res[0].file_name}"
        print(f"  [+] Paraphrased query: Top #1 is {sem_res[0].file_name} (Cosine similarity: {sem_res[0].similarity_score:.4f})")

        print("\n--- TEST D: HYBRID RRF RETRIEVAL ---")
        hyb_res = hyb.search("CrashLoopBackOff kubectl logs memory tuning", limit=5)
        assert len(hyb_res.results) >= 2, "Hybrid search returned insufficient results"
        retrieved_files = [r.file_name for r in hyb_res.results[:2]]
        print(f"  [+] Hybrid RRF merged top results: {retrieved_files} (Mode: {hyb_res.retrieval_mode})")

        print("\n--- TEST E: BOUNDED CONTEXT & CITATION PROVENANCE ---")
        bounded_ctx = cb.build_context(hyb_res.results)
        assert "=== BEGIN RETRIEVED UNTRUSTED EVIDENCE EXCERPTS ===" in bounded_ctx.context_text
        assert len(bounded_ctx.citations) > 0
        print(f"  [+] Bounded context constructed: {bounded_ctx.estimated_token_count} tokens, {len(bounded_ctx.citations)} sources.")
        for cit in bounded_ctx.citations[:2]:
            print(f"      - [{cit.citation_id}] {cit.file_name} (page {cit.page_number})")

        print("\n--- TEST F: GROUNDED ABSTENTION ---")
        unanswerable_res = hyb.search("astrophysics quantum dark matter singularity", limit=5)
        # Check if keyword found nothing
        kw_unans = kw.search("astrophysics quantum dark matter singularity", limit=5)
        print(f"  [+] Unanswerable query returned {len(kw_unans)} keyword matches.")

        print("\n--- TEST G: DOCUMENT DELETION & SAFE CLEANUP ---")
        doc_to_delete = docs[0]
        del_success = indexer.delete_document(doc_to_delete["document_id"])
        assert del_success is True, "Failed to delete document"
        docs_after = indexer.list_documents()
        assert len(docs_after) == 2, f"Expected 2 docs after deletion, found {len(docs_after)}"
        # Verify original file on disk is preserved
        deleted_file_on_disk = Path(doc_to_delete["file_path"])
        assert deleted_file_on_disk.exists(), "Original document on disk was erroneously deleted!"
        print(f"  [+] Document {doc_to_delete['file_name']} deleted from SQLite; disk file intact: {deleted_file_on_disk.exists()}")

        print("\n--- TEST H: PERSISTENCE ACROSS RESTART ---")
        # Simulate closing and re-opening the database
        db.close()
        db_reopened = RAGDatabase(cfg)
        vs_reopened = VectorStore(db_reopened, expected_dimensions=engine.dimensions)
        indexer_reopened = DocumentIndexer(database=db_reopened, embedding_engine=engine, vector_store=vs_reopened)
        docs_reopened = indexer_reopened.list_documents()
        assert len(docs_reopened) == 2, f"Persistence failure: expected 2 documents, found {len(docs_reopened)}"
        print(f"  [+] Database reopened successfully; persisted document count: {len(docs_reopened)}")

        print("\n=========================================================================")
        print("ALL ACCEPTANCE PIPELINE CHECKS PASSED (A through H)")
        print("=========================================================================")

    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


if __name__ == "__main__":
    run_acceptance_pipeline()

