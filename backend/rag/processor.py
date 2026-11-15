"""High-level document processing coordinator for Hybrid RAG Phase 1."""

from pathlib import Path
from typing import List, Optional, Tuple

from backend.rag.chunker import DocumentChunk, DocumentChunker
from backend.rag.config import RAGConfig
from backend.rag.document_loader import DocumentInfo, DocumentLoader
from backend.rag.text_extractor import ExtractedDocument, TextExtractor


class DocumentProcessor:
    """Coordinates validation, extraction, normalization, and chunking for documents."""

    def __init__(self, config: Optional[RAGConfig] = None):
        self.config = config or RAGConfig()
        self.config.validate()
        self.loader = DocumentLoader(self.config)
        self.extractor = TextExtractor()
        self.chunker = DocumentChunker(self.config)

    def process_file(
        self, file_path: str | Path
    ) -> Tuple[DocumentInfo, ExtractedDocument, List[DocumentChunk]]:
        """Validate, extract, normalize, and chunk a document file.

        Returns:
            Tuple of (DocumentInfo, ExtractedDocument, List[DocumentChunk])

        Raises:
            DocumentValidationError: If the file is invalid, empty, or oversized.
            DocumentExtractionError: If text extraction fails or the file is corrupted.
        """
        doc_info = self.loader.validate_and_inspect(file_path)
        extracted = self.extractor.extract(doc_info)
        chunks = self.chunker.chunk_document(extracted)
        return doc_info, extracted, chunks

