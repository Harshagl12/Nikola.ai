"""Comprehensive automated tests for Hybrid RAG Phase 1: Document Intake,

Extraction, Normalization, Smart Chunking, and Security Validation.
"""

import json
import os
import tempfile
from pathlib import Path

import docx
import pymupdf
import pytest

from backend.rag.chunker import DocumentChunker
from backend.rag.config import RAGConfig
from backend.rag.document_loader import (
    DocumentLoader,
    EmptyFileError,
    FileTooLargeError,
    SecurityValidationError,
    UnsupportedFormatError,
)
from backend.rag.processor import DocumentProcessor
from backend.rag.text_extractor import (
    CorruptedDocumentError,
    EmptyDocumentError,
    TextExtractor,
)
from backend.rag.text_normalizer import TextNormalizer


@pytest.fixture
def temp_dir():
    """Create and yield a temporary working directory."""
    with tempfile.TemporaryDirectory() as td:
        yield Path(td)


# =====================================================================
# 1. DocumentLoader & Security Validation Tests
# =====================================================================

def test_loader_valid_txt(temp_dir):
    txt_file = temp_dir / "sample.txt"
    txt_file.write_text("Hello Bigfoot Hybrid RAG", encoding="utf-8")

    loader = DocumentLoader()
    doc_info = loader.validate_and_inspect(txt_file)

    assert doc_info.file_name == "sample.txt"
    assert doc_info.file_type == "txt"
    assert doc_info.file_size == len("Hello Bigfoot Hybrid RAG")
    assert doc_info.file_hash == DocumentLoader.compute_sha256(txt_file)
    assert doc_info.document_id.startswith("doc_")


def test_loader_nonexistent_file(temp_dir):
    loader = DocumentLoader()
    with pytest.raises(FileNotFoundError):
        loader.validate_and_inspect(temp_dir / "does_not_exist.txt")


def test_loader_directory_rejected(temp_dir):
    loader = DocumentLoader()
    with pytest.raises(SecurityValidationError, match="not a regular file"):
        loader.validate_and_inspect(temp_dir)


def test_loader_empty_file_rejected(temp_dir):
    empty_file = temp_dir / "empty.txt"
    empty_file.write_bytes(b"")

    loader = DocumentLoader()
    with pytest.raises(EmptyFileError, match="Document is empty"):
        loader.validate_and_inspect(empty_file)


def test_loader_unsupported_format_rejected(temp_dir):
    unsupported = temp_dir / "script.exe"
    unsupported.write_bytes(b"MZ\x90\x00BinaryExe")

    loader = DocumentLoader()
    with pytest.raises(UnsupportedFormatError, match="Unsupported document format"):
        loader.validate_and_inspect(unsupported)


def test_loader_file_too_large(temp_dir):
    config = RAGConfig(max_file_size_bytes=500)
    loader = DocumentLoader(config)

    large_file = temp_dir / "large.txt"
    large_file.write_text("X" * 600, encoding="utf-8")

    with pytest.raises(FileTooLargeError, match="exceeds maximum allowed limit"):
        loader.validate_and_inspect(large_file)


def test_sha256_deterministic_and_duplicates(temp_dir):
    content = "Deterministic content test for SHA-256 duplicate detection."
    f1 = temp_dir / "doc1.txt"
    f2 = temp_dir / "doc2.txt"
    f1.write_text(content, encoding="utf-8")
    f2.write_text(content, encoding="utf-8")

    loader = DocumentLoader()
    info1 = loader.validate_and_inspect(f1)
    info2 = loader.validate_and_inspect(f2)

    assert info1.file_hash == info2.file_hash
    assert info1.document_id == info2.document_id
    assert info1.file_name != info2.file_name


# =====================================================================
# 2. Text Normalizer Tests
# =====================================================================

def test_normalizer_line_endings_and_whitespace():
    raw = "Line 1\r\n\r\nLine 2\rLine 3\n\n\n\nLine 4  with   spaces"
    normalized = TextNormalizer.normalize(raw)
    assert "\r" not in normalized
    assert "Line 1\n\nLine 2\nLine 3\n\nLine 4 with spaces" == normalized


def test_normalizer_control_characters_and_bidi():
    # Includes null byte, bell, zero-width space, and bidi override
    raw = "Safe text\x00\x07 with zero\u200bwidth and \u202abidirectional\u202c mark."
    normalized = TextNormalizer.normalize(raw)
    assert "\x00" not in normalized
    assert "\x07" not in normalized
    assert "\u200b" not in normalized
    assert "\u202a" not in normalized
    assert normalized == "Safe text with zerowidth and bidirectional mark."


def test_normalizer_preserves_technical_tokens():
    raw = "API endpoint: /api/v1/users?id=123_abc&filter=active; Code: `def foo(bar: int = 42): return bar * 2`"
    normalized = TextNormalizer.normalize(raw)
    assert normalized == raw


# =====================================================================
# 3. Format Extraction Tests
# =====================================================================

def test_extract_pdf_pages_and_metadata(temp_dir):
    pdf_path = temp_dir / "test.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((50, 50), "First page of the PDF document with important text.")
    p2 = doc.new_page()
    p2.insert_text((50, 50), "Second page of the PDF document detailing section 2.")
    doc.save(str(pdf_path))
    doc.close()

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)

    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert extracted.total_pages == 2
    assert len(extracted.pages) == 2
    assert extracted.pages[0].page_number == 1
    assert "First page" in extracted.pages[0].text
    assert extracted.pages[1].page_number == 2
    assert "Second page" in extracted.pages[1].text


def test_extract_corrupted_pdf(temp_dir):
    corrupt_pdf = temp_dir / "corrupted.pdf"
    corrupt_pdf.write_bytes(b"%PDF-1.4\nInvalid random garbage bytes here...")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(corrupt_pdf)

    extractor = TextExtractor()
    with pytest.raises(CorruptedDocumentError):
        extractor.extract(info)


def test_extract_docx_headings_and_paragraphs(temp_dir):
    docx_path = temp_dir / "test.docx"
    d = docx.Document()
    d.add_heading("Architecture Overview", level=1)
    d.add_paragraph("This section describes the hybrid retrieval architecture.")
    d.add_heading("Security Boundaries", level=2)
    d.add_paragraph("All files are treated as untrusted reference material.")
    d.save(str(docx_path))

    loader = DocumentLoader()
    info = loader.validate_and_inspect(docx_path)

    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert "hybrid retrieval architecture" in extracted.full_text
    assert "untrusted reference material" in extracted.full_text


def test_extract_corrupted_docx(temp_dir):
    corrupt_docx = temp_dir / "corrupted.docx"
    corrupt_docx.write_bytes(b"PK\x03\x04corrupted zip archive header...")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(corrupt_docx)

    extractor = TextExtractor()
    with pytest.raises(CorruptedDocumentError):
        extractor.extract(info)


def test_extract_markdown_sections(temp_dir):
    md_path = temp_dir / "readme.md"
    content = "# Project Title\n\nIntroductory text.\n\n## Section A\n\nDetails of Section A."
    md_path.write_text(content, encoding="utf-8")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(md_path)

    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert "Project Title" in extracted.full_text
    assert "Details of Section A." in extracted.full_text
    assert len(extracted.pages) >= 2
    assert extracted.pages[0].section_title == "Project Title"


def test_extract_csv_tabular_structure(temp_dir):
    csv_path = temp_dir / "data.csv"
    content = "User,Role,Status\nAlice,Admin,Active\nBob,Engineer,Active\nCharlie,Analyst,Pending"
    csv_path.write_text(content, encoding="utf-8")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(csv_path)

    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert "User: Alice" in extracted.full_text
    assert "Role: Admin" in extracted.full_text
    assert "Status: Active" in extracted.full_text


def test_extract_json_structure(temp_dir):
    json_path = temp_dir / "config.json"
    data = {
        "appName": "Bigfoot",
        "version": "1.4.8",
        "modules": ["vault", "rag", "telegram"],
        "retrieval": {"bm25": True, "semantic": True}
    }
    json_path.write_text(json.dumps(data), encoding="utf-8")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(json_path)

    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert "Bigfoot" in extracted.full_text
    assert "vault" in extracted.full_text


def test_extract_corrupted_json(temp_dir):
    json_path = temp_dir / "invalid.json"
    json_path.write_text('{"bad json": [unclosed array', encoding="utf-8")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(json_path)

    extractor = TextExtractor()
    with pytest.raises(CorruptedDocumentError, match="Invalid JSON syntax"):
        extractor.extract(info)


def test_extract_encoding_fallbacks(temp_dir):
    txt_path = temp_dir / "latin1.txt"
    # Write Latin-1 encoded characters (e.g., German umlauts or accented characters)
    txt_path.write_bytes("Überprüfung von Umlauten in München".encode("latin-1"))

    loader = DocumentLoader()
    info = loader.validate_and_inspect(txt_path)

    extractor = TextExtractor()
    extracted = extractor.extract(info)
    assert "Überprüfung" in extracted.full_text or "München" in extracted.full_text


# =====================================================================
# 4. Document Chunker Tests
# =====================================================================

def test_chunker_small_text_single_chunk(temp_dir):
    txt_path = temp_dir / "small.txt"
    txt_path.write_text("Short document text.", encoding="utf-8")

    processor = DocumentProcessor()
    doc_info, extracted, chunks = processor.process_file(txt_path)

    assert len(chunks) == 1
    chunk = chunks[0]
    assert chunk.chunk_id == f"{doc_info.document_id}_0000"
    assert chunk.chunk_index == 0
    assert chunk.chunk_text == "Short document text."
    assert chunk.page_number == 1
    assert chunk.content_hash == DocumentChunker.compute_chunk_hash("Short document text.")


def test_chunker_multi_paragraph_and_overlap(temp_dir):
    # Create text with several paragraphs exceeding chunk_size
    config = RAGConfig(chunk_size=150, chunk_overlap=40, min_chunk_size=20)
    chunker = DocumentChunker(config)

    paragraphs = [
        "Paragraph one discusses the architectural foundations of hybrid retrieval.",
        "Paragraph two outlines the SQLite FTS5 index and BM25 relevance score calculation.",
        "Paragraph three covers local embedding generation with onnxruntime and tokenizers.",
        "Paragraph four details reciprocal rank fusion for combining independent retrieval lists."
    ]
    txt_path = temp_dir / "multi.txt"
    txt_path.write_text("\n\n".join(paragraphs), encoding="utf-8")

    loader = DocumentLoader(config)
    info = loader.validate_and_inspect(txt_path)
    extractor = TextExtractor()
    extracted = extractor.extract(info)

    chunks = chunker.chunk_document(extracted)

    assert len(chunks) >= 3
    for i, c in enumerate(chunks):
        assert c.chunk_index == i
        assert c.chunk_id == f"{info.document_id}_{i:04d}"
        assert len(c.chunk_text) > 0
        assert c.content_hash == DocumentChunker.compute_chunk_hash(c.chunk_text)

    # Verify overlap exists between consecutive chunks
    overlap_found = False
    for i in range(len(chunks) - 1):
        words_c1 = set(chunks[i].chunk_text.split()[-4:])
        words_c2 = set(chunks[i + 1].chunk_text.split()[:6])
        if words_c1.intersection(words_c2):
            overlap_found = True
            break
    assert overlap_found, "Consecutive chunks must share overlapping terms"


def test_chunker_pdf_page_metadata_preservation(temp_dir):
    pdf_path = temp_dir / "pages.pdf"
    doc = pymupdf.open()

    doc.new_page().insert_text((50, 50), "Text originating strictly from page one of document.")
    doc.new_page().insert_text((50, 50), "Text originating strictly from page two of document.")
    doc.save(str(pdf_path))
    doc.close()

    processor = DocumentProcessor()
    doc_info, extracted, chunks = processor.process_file(pdf_path)

    assert len(chunks) == 2
    assert chunks[0].page_number == 1
    assert "page one" in chunks[0].chunk_text
    assert chunks[1].page_number == 2
    assert "page two" in chunks[1].chunk_text


# =====================================================================
# 5. End-to-End DocumentProcessor Tests
# =====================================================================

def test_processor_all_supported_formats(temp_dir):
    processor = DocumentProcessor()

    # 1. TXT
    f_txt = temp_dir / "file.txt"
    f_txt.write_text("Plain text content for processor test.", encoding="utf-8")
    info, ext, ch = processor.process_file(f_txt)
    assert len(ch) >= 1

    # 2. Markdown
    f_md = temp_dir / "file.md"
    f_md.write_text("# MD Title\n\nMarkdown content for processor test.", encoding="utf-8")
    info, ext, ch = processor.process_file(f_md)
    assert len(ch) >= 1

    # 3. CSV
    f_csv = temp_dir / "file.csv"
    f_csv.write_text("Metric,Value\nRecall,0.92\nLatency,14ms", encoding="utf-8")
    info, ext, ch = processor.process_file(f_csv)
    assert len(ch) >= 1

    # 4. JSON
    f_json = temp_dir / "file.json"
    f_json.write_text(json.dumps({"key": "value", "list": [1, 2, 3]}), encoding="utf-8")
    info, ext, ch = processor.process_file(f_json)
    assert len(ch) >= 1

    # 5. DOCX
    f_docx = temp_dir / "file.docx"
    d = docx.Document()
    d.add_paragraph("Docx content for processor test.")
    d.save(str(f_docx))
    info, ext, ch = processor.process_file(f_docx)
    assert len(ch) >= 1

    # 6. PDF
    f_pdf = temp_dir / "file.pdf"
    pdoc = pymupdf.open()
    pdoc.new_page().insert_text((50, 50), "PDF content for processor test.")
    pdoc.save(str(f_pdf))
    pdoc.close()
    info, ext, ch = processor.process_file(f_pdf)
    assert len(ch) >= 1

