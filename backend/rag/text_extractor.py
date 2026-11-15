"""Text extraction engine supporting PDF, TXT, DOCX, Markdown, CSV, and JSON."""

import csv
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

from backend.rag.document_loader import DocumentInfo
from backend.rag.text_normalizer import TextNormalizer


class DocumentExtractionError(Exception):
    """Base exception for document extraction failures."""
    pass


class CorruptedDocumentError(DocumentExtractionError):
    """Raised when a document is damaged, unparseable, or encrypted."""
    pass


class EmptyDocumentError(DocumentExtractionError):
    """Raised when no readable text content can be extracted from a document."""
    pass


@dataclass(frozen=True)
class PageContent:
    """Represents extracted text from a specific page or section of a document."""

    page_number: Optional[int]
    section_title: Optional[str]
    text: str


@dataclass
class ExtractedDocument:
    """Complete extracted document content with page/section breakdowns."""

    document_info: DocumentInfo
    pages: List[PageContent] = field(default_factory=list)
    full_text: str = ""
    total_pages: int = 1


class TextExtractor:
    """Extracts text and structural metadata from supported file formats."""

    def extract(self, doc_info: DocumentInfo) -> ExtractedDocument:
        """Extract text content and page/section structures according to file format.

        Raises:
            CorruptedDocumentError: If the file is malformed or unreadable.
            EmptyDocumentError: If the document yields zero readable text.
            DocumentExtractionError: If an unexpected error occurs during extraction.
        """
        path = Path(doc_info.file_path)
        ext = doc_info.file_type.lower()

        try:
            if ext == "pdf":
                pages = self._extract_pdf(path)
            elif ext == "docx":
                pages = self._extract_docx(path)
            elif ext == "txt":
                pages = self._extract_txt(path)
            elif ext == "md":
                pages = self._extract_markdown(path)
            elif ext == "csv":
                pages = self._extract_csv(path)
            elif ext == "json":
                pages = self._extract_json(path)
            else:
                raise DocumentExtractionError(f"No extractor registered for format: {ext}")
        except (CorruptedDocumentError, EmptyDocumentError):
            raise
        except Exception as err:
            raise DocumentExtractionError(f"Failed to extract text from {path.name}: {err}") from err

        # Filter out empty pages and normalize
        normalized_pages: List[PageContent] = []
        full_text_parts: List[str] = []

        for p in pages:
            norm_text = TextNormalizer.normalize(p.text)
            if norm_text:
                normalized_pages.append(PageContent(
                    page_number=p.page_number,
                    section_title=p.section_title,
                    text=norm_text,
                ))
                full_text_parts.append(norm_text)

        full_text = "\n\n".join(full_text_parts).strip()
        if not full_text:
            raise EmptyDocumentError(f"No readable text found in document: {path.name}")

        return ExtractedDocument(
            document_info=doc_info,
            pages=normalized_pages,
            full_text=full_text,
            total_pages=len(normalized_pages),
        )

    def _extract_pdf(self, path: Path) -> List[PageContent]:
        """Extract text page-by-page from a PDF document using pypdf."""
        try:
            from pypdf import PdfReader
            from pypdf.errors import PdfReadError
        except ImportError as err:
            raise DocumentExtractionError("pypdf library is required for PDF extraction") from err

        try:
            reader = PdfReader(str(path))
            if reader.is_encrypted:
                try:
                    # Attempt empty password decryption
                    decrypted = reader.decrypt("")
                    if not decrypted:
                        raise CorruptedDocumentError(f"PDF is encrypted and password-protected: {path.name}")
                except Exception as dec_err:
                    raise CorruptedDocumentError(f"Cannot decrypt protected PDF: {path.name}") from dec_err

            pages: List[PageContent] = []
            for i, page in enumerate(reader.pages):
                page_text = page.extract_text() or ""
                pages.append(PageContent(
                    page_number=i + 1,
                    section_title=None,
                    text=page_text,
                ))
            return pages
        except (PdfReadError, CorruptedDocumentError):
            raise CorruptedDocumentError(f"Corrupted or invalid PDF file: {path.name}")
        except Exception as err:
            raise CorruptedDocumentError(f"Error parsing PDF {path.name}: {err}") from err

    def _extract_docx(self, path: Path) -> List[PageContent]:
        """Extract paragraphs and headings from a DOCX document using python-docx."""
        try:
            import docx
            from docx.opc.exceptions import PackageNotFoundError
        except ImportError as err:
            raise DocumentExtractionError("python-docx is required for DOCX extraction") from err

        try:
            doc = docx.Document(str(path))
            current_section: Optional[str] = None
            section_chunks: List[str] = []
            pages: List[PageContent] = []

            for p in doc.paragraphs:
                text = p.text.strip()
                if not text:
                    continue

                # Check if paragraph is a heading
                style_name = p.style.name.lower() if p.style and p.style.name else ""
                if "heading" in style_name:
                    if section_chunks:
                        pages.append(PageContent(
                            page_number=1,
                            section_title=current_section,
                            text="\n".join(section_chunks),
                        ))
                        section_chunks = []
                    current_section = text
                else:
                    section_chunks.append(text)

            # Include any tables
            for table in doc.tables:
                table_lines = []
                for row in table.rows:
                    row_cells = [c.text.strip() for c in row.cells if c.text.strip()]
                    if row_cells:
                        table_lines.append(" | ".join(row_cells))
                if table_lines:
                    section_chunks.append("\n".join(table_lines))

            if section_chunks:
                pages.append(PageContent(
                    page_number=1,
                    section_title=current_section,
                    text="\n".join(section_chunks),
                ))

            return pages if pages else [PageContent(page_number=1, section_title=None, text="")]
        except (PackageNotFoundError, Exception) as err:
            raise CorruptedDocumentError(f"Corrupted or invalid DOCX file {path.name}: {err}") from err

    def _extract_txt(self, path: Path) -> List[PageContent]:
        """Read plain text using multi-encoding fallback."""
        text = self._read_text_with_fallbacks(path)
        return [PageContent(page_number=1, section_title=None, text=text)]

    def _extract_markdown(self, path: Path) -> List[PageContent]:
        """Extract Markdown text, splitting by major headings (# and ##) into sections."""
        raw_text = self._read_text_with_fallbacks(path)
        lines = raw_text.splitlines()

        pages: List[PageContent] = []
        current_section: Optional[str] = None
        current_lines: List[str] = []

        for line in lines:
            stripped = line.strip()
            if stripped.startswith(("# ", "## ", "### ")):
                if current_lines:
                    pages.append(PageContent(
                        page_number=1,
                        section_title=current_section,
                        text="\n".join(current_lines),
                    ))
                    current_lines = []
                current_section = stripped.lstrip("#").strip()
            current_lines.append(line)

        if current_lines:
            pages.append(PageContent(
                page_number=1,
                section_title=current_section,
                text="\n".join(current_lines),
            ))

        return pages if pages else [PageContent(page_number=1, section_title=None, text=raw_text)]

    def _extract_csv(self, path: Path) -> List[PageContent]:
        """Extract structured CSV data, formatting each row with its column header."""
        raw_text = self._read_text_with_fallbacks(path)
        lines = raw_text.splitlines()
        if not lines:
            return []

        try:
            reader = csv.reader(lines)
            header = None
            row_texts: List[str] = []

            for row in reader:
                if not row or not any(cell.strip() for cell in row):
                    continue
                if header is None:
                    header = [c.strip() for c in row]
                    continue

                # Format row with column names
                pairs = []
                for idx, cell in enumerate(row):
                    cell_clean = cell.strip()
                    if cell_clean:
                        col_name = header[idx] if idx < len(header) and header[idx] else f"Col{idx + 1}"
                        pairs.append(f"{col_name}: {cell_clean}")

                if pairs:
                    row_texts.append(" | ".join(pairs))

            full_csv_text = "\n".join(row_texts)
            return [PageContent(page_number=1, section_title=f"CSV: {path.name}", text=full_csv_text)]
        except Exception as err:
            raise CorruptedDocumentError(f"Error parsing CSV file {path.name}: {err}") from err

    def _extract_json(self, path: Path) -> List[PageContent]:
        """Extract structured JSON data into readable text lines."""
        raw_text = self._read_text_with_fallbacks(path)
        try:
            data = json.loads(raw_text)
        except json.JSONDecodeError as err:
            raise CorruptedDocumentError(f"Invalid JSON syntax in {path.name}: {err}") from err

        formatted = json.dumps(data, indent=2, ensure_ascii=False)
        return [PageContent(page_number=1, section_title=f"JSON: {path.name}", text=formatted)]

    @staticmethod
    def _read_text_with_fallbacks(path: Path) -> str:
        """Read a text file testing UTF-8, UTF-8 with BOM, Latin-1, and CP1252."""
        raw_bytes = path.read_bytes()
        encodings = ["utf-8", "utf-8-sig", "cp1252", "latin-1"]

        for enc in encodings:
            try:
                return raw_bytes.decode(enc)
            except (UnicodeDecodeError, LookupError):
                continue

        # Fallback with replacement to avoid hard crash on unmapped bytes
        return raw_bytes.decode("utf-8", errors="replace")

