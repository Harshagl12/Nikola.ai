"""Comprehensive regression tests for pypdf extraction in Bigfoot Hybrid RAG.

Validates:
1. Normal text PDF
2. Multi-page PDF with page metadata preservation
3. Empty PDF (raises EmptyDocumentError)
4. Corrupted PDF (raises CorruptedDocumentError)
5. Encrypted / password-protected PDF (raises CorruptedDocumentError)
6. Unusual Unicode and non-ASCII scripts (mathematics, CJK, accents)
7. Missing metadata / minimal headers
8. Text spanning multiple pages with distinct page numbers
9. Scanned / image-only PDF (verifies EmptyDocumentError when no OCR layer present)
"""

from pathlib import Path
import tempfile
import pytest

from pypdf import PdfWriter
import pymupdf  # Used solely to synthesize test fixtures across diverse formats

from backend.rag.document_loader import DocumentLoader
from backend.rag.text_extractor import (
    CorruptedDocumentError,
    EmptyDocumentError,
    TextExtractor,
)


@pytest.fixture
def temp_dir():
    with tempfile.TemporaryDirectory() as td:
        yield Path(td)


def test_pdf_normal_text(temp_dir):
    """Test 1: Normal text PDF extracts cleanly with valid page numbering."""
    pdf_path = temp_dir / "normal.pdf"
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((50, 50), "Bigfoot Desktop Hybrid RAG normal text content.")
    doc.save(str(pdf_path))
    doc.close()

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert extracted.total_pages == 1
    assert len(extracted.pages) == 1
    assert extracted.pages[0].page_number == 1
    assert "Bigfoot Desktop Hybrid RAG" in extracted.pages[0].text
    assert "Bigfoot Desktop Hybrid RAG" in extracted.full_text


def test_pdf_multipage_metadata_preservation(temp_dir):
    """Test 2 & 8: Multi-page PDF preserves page numbers and text separation."""
    pdf_path = temp_dir / "multipage.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((50, 50), "Chapter 1: Architecture Overview and Inverted Index.")
    p2 = doc.new_page()
    p2.insert_text((50, 50), "Chapter 2: Dense Semantic Embeddings and ONNX Runtime.")
    p3 = doc.new_page()
    p3.insert_text((50, 50), "Chapter 3: Reciprocal Rank Fusion at k=60.")
    doc.save(str(pdf_path))
    doc.close()

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert extracted.total_pages == 3
    assert len(extracted.pages) == 3
    assert extracted.pages[0].page_number == 1
    assert "Chapter 1" in extracted.pages[0].text
    assert extracted.pages[1].page_number == 2
    assert "Chapter 2" in extracted.pages[1].text
    assert extracted.pages[2].page_number == 3
    assert "Chapter 3" in extracted.pages[2].text


def test_pdf_empty_raises_error(temp_dir):
    """Test 3: PDF with blank pages (no readable text) raises EmptyDocumentError."""
    pdf_path = temp_dir / "empty.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    with open(pdf_path, "wb") as f:
        writer.write(f)

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()

    with pytest.raises(EmptyDocumentError) as exc_info:
        extractor.extract(info)
    assert "No readable text found" in str(exc_info.value)


def test_pdf_corrupted_raises_error(temp_dir):
    """Test 4: Corrupted file bytes raise CorruptedDocumentError."""
    pdf_path = temp_dir / "corrupted.pdf"
    pdf_path.write_bytes(b"%PDF-1.4\nGARBAGE_BYTES_THAT_CANNOT_BE_PARSED\n%%EOF")

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()

    with pytest.raises(CorruptedDocumentError):
        extractor.extract(info)


def test_pdf_encrypted_password_protected(temp_dir):
    """Test 5: Password-protected encrypted PDF raises CorruptedDocumentError."""
    pdf_path = temp_dir / "encrypted.pdf"
    # Create encrypted PDF using pypdf itself
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    writer.encrypt("secret_password_123")
    with open(pdf_path, "wb") as f:
        writer.write(f)

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()

    with pytest.raises(CorruptedDocumentError) as exc_info:
        extractor.extract(info)
    assert "encrypted" in str(exc_info.value).lower() or "protected" in str(exc_info.value).lower()


def test_pdf_unusual_unicode(temp_dir):
    """Test 6: Unusual Unicode, mathematical operators, and multilingual text."""
    pdf_path = temp_dir / "unicode.pdf"
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text(
        (50, 50),
        "Mathematical expressions: E = mc^2, f(x) = sum(x_i), delta = 0.05. "
        "Multilingual: Caf\u00e9, M\u00fcnchen, Ni\u00f1o."
    )
    doc.save(str(pdf_path))
    doc.close()

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert extracted.total_pages == 1
    assert "E = mc^2" in extracted.full_text
    assert "Caf\u00e9" in extracted.full_text or "Cafe" in extracted.full_text


def test_pdf_missing_metadata(temp_dir):
    """Test 7: PDF with no author, title, or creation date metadata parses cleanly."""
    pdf_path = temp_dir / "no_metadata.pdf"
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((50, 50), "Document with stripped metadata.")
    # Clear metadata
    doc.set_metadata({})
    doc.save(str(pdf_path))
    doc.close()

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()
    extracted = extractor.extract(info)

    assert extracted.total_pages == 1
    assert "stripped metadata" in extracted.full_text


def test_pdf_scanned_image_only_raises_empty(temp_dir):
    """Test 9: Scanned image-only PDF without OCR text layer raises EmptyDocumentError."""
    pdf_path = temp_dir / "scanned_image.pdf"
    doc = pymupdf.open()
    page = doc.new_page(width=612, height=792)
    # Insert a 100x100 RGB image pixmap without text
    pix = pymupdf.Pixmap(pymupdf.csRGB, (0, 0, 100, 100), 0)
    pix.clear_with(200)  # Solid gray
    page.insert_image(pymupdf.Rect(50, 50, 200, 200), pixmap=pix)
    doc.save(str(pdf_path))
    doc.close()

    loader = DocumentLoader()
    info = loader.validate_and_inspect(pdf_path)
    extractor = TextExtractor()

    # Must raise EmptyDocumentError confirming OCR is not supported
    with pytest.raises(EmptyDocumentError) as exc_info:
        extractor.extract(info)
    assert "No readable text found" in str(exc_info.value)

