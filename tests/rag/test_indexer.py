"""Automated tests for document indexing lifecycle, duplicate detection, and deletion."""

import tempfile
from pathlib import Path

import pymupdf
import pytest

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer


@pytest.fixture
def temp_env():
    """Create a temporary directory for files and SQLite database."""
    with tempfile.TemporaryDirectory() as td:
        p = Path(td)
        db_path = p / "test_index.db"
        config = RAGConfig(db_path=db_path)
        db = RAGDatabase(config)
        indexer = DocumentIndexer(db)
        yield p, db, indexer
        db.close()


def test_index_new_document(temp_env):
    td, db, indexer = temp_env
    doc_file = td / "intro.txt"
    doc_file.write_text("Bigfoot desktop assistant introduces local Hybrid RAG.", encoding="utf-8")

    result = indexer.index_file(doc_file)
    assert result.status == "indexed"
    assert result.chunk_count >= 1
    assert result.file_name == "intro.txt"

    # Verify database state
    doc = indexer.get_document(result.document_id)
    assert doc is not None
    assert doc["file_name"] == "intro.txt"
    assert doc["chunk_count"] == result.chunk_count

    chunks = indexer.get_document_chunks(result.document_id)
    assert len(chunks) == result.chunk_count
    assert "Hybrid RAG" in chunks[0].chunk_text


def test_index_unchanged_document_skipped(temp_env):
    td, db, indexer = temp_env
    doc_file = td / "unchanged.txt"
    doc_file.write_text("Constant content for skip test.", encoding="utf-8")

    res1 = indexer.index_file(doc_file)
    assert res1.status == "indexed"

    res2 = indexer.index_file(doc_file)
    assert res2.status == "skipped"
    assert res2.document_id == res1.document_id
    assert "unchanged" in res2.message.lower()


def test_index_duplicate_document_detected(temp_env):
    td, db, indexer = temp_env
    content = "Identical content placed in two distinct files."
    f1 = td / "original.txt"
    f2 = td / "copy.txt"
    f1.write_text(content, encoding="utf-8")
    f2.write_text(content, encoding="utf-8")

    res1 = indexer.index_file(f1)
    assert res1.status == "indexed"

    res2 = indexer.index_file(f2)
    assert res2.status == "duplicate"
    assert res2.document_id == res1.document_id
    assert "duplicate" in res2.message.lower()


def test_index_modified_document_updated(temp_env):
    td, db, indexer = temp_env
    doc_file = td / "evolving.txt"
    doc_file.write_text("Version 1 content with initial notes.", encoding="utf-8")

    res1 = indexer.index_file(doc_file)
    assert res1.status == "indexed"
    doc_id1 = res1.document_id

    # Modify file on disk
    doc_file.write_text("Version 2 revised content with completely updated architecture details.", encoding="utf-8")

    res2 = indexer.index_file(doc_file)
    assert res2.status == "indexed"
    doc_id2 = res2.document_id
    assert doc_id1 != doc_id2

    # Verify old document id is gone and new is present
    assert indexer.get_document(doc_id1) is None
    new_doc = indexer.get_document(doc_id2)
    assert new_doc is not None
    chunks = indexer.get_document_chunks(doc_id2)
    assert "Version 2" in chunks[0].chunk_text


def test_delete_document_cleans_all_records(temp_env):
    td, db, indexer = temp_env
    doc_file = td / "to_delete.txt"
    doc_file.write_text("This document will be deleted.", encoding="utf-8")

    res = indexer.index_file(doc_file)
    doc_id = res.document_id
    assert indexer.get_document(doc_id) is not None

    con = db.get_connection()
    cur = con.cursor()
    cur.execute("SELECT COUNT(*) FROM chunks_fts WHERE document_id = ?", (doc_id,))
    assert cur.fetchone()[0] >= 1

    # Delete
    deleted = indexer.delete_document(doc_id)
    assert deleted is True

    # Verify all tables cleared
    assert indexer.get_document(doc_id) is None
    assert len(indexer.get_document_chunks(doc_id)) == 0

    cur.execute("SELECT COUNT(*) FROM chunks_fts WHERE document_id = ?", (doc_id,))
    assert cur.fetchone()[0] == 0


def test_delete_nonexistent_document_returns_false(temp_env):
    td, db, indexer = temp_env
    assert indexer.delete_document("doc_nonexistent_123") is False


def test_index_pdf_with_page_numbers(temp_env):
    td, db, indexer = temp_env
    pdf_file = td / "multi_page.pdf"
    doc = pymupdf.open()
    doc.new_page().insert_text((50, 50), "Page 1: Architecture Guidelines")
    doc.new_page().insert_text((50, 50), "Page 2: Security Guidelines")
    doc.save(str(pdf_file))
    doc.close()

    res = indexer.index_file(pdf_file)
    assert res.status == "indexed"
    assert res.chunk_count == 2

    chunks = indexer.get_document_chunks(res.document_id)
    assert chunks[0].page_number == 1
    assert "Architecture" in chunks[0].chunk_text
    assert chunks[1].page_number == 2
    assert "Security" in chunks[1].chunk_text


def test_list_documents(temp_env):
    td, db, indexer = temp_env
    f1 = td / "doc1.txt"
    f2 = td / "doc2.txt"
    f1.write_text("Content one", encoding="utf-8")
    f2.write_text("Content two", encoding="utf-8")

    indexer.index_file(f1)
    indexer.index_file(f2)

    docs = indexer.list_documents()
    assert len(docs) == 2
    names = {d["file_name"] for d in docs}
    assert names == {"doc1.txt", "doc2.txt"}

