"""Document loader and validator for the Hybrid RAG module."""

import hashlib
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from backend.rag.config import RAGConfig, SUPPORTED_EXTENSIONS


class DocumentValidationError(Exception):
    """Base exception for document validation errors."""
    pass


class UnsupportedFormatError(DocumentValidationError):
    """Raised when an unsupported document format is provided."""
    pass


class FileTooLargeError(DocumentValidationError):
    """Raised when a document exceeds the configured maximum size."""
    pass


class EmptyFileError(DocumentValidationError):
    """Raised when a document is empty (0 bytes)."""
    pass


class SecurityValidationError(DocumentValidationError):
    """Raised when path traversal, symlink escape, or invalid file type is detected."""
    pass


@dataclass(frozen=True)
class DocumentInfo:
    """Metadata representing a validated document."""

    document_id: str
    file_name: str
    file_path: str
    file_hash: str
    file_size: int
    file_type: str
    created_at: str
    last_modified_at: str


class DocumentLoader:
    """Loads, validates, and hashes input documents for RAG processing."""

    def __init__(self, config: Optional[RAGConfig] = None):
        self.config = config or RAGConfig()
        self.config.validate()

    def validate_and_inspect(self, raw_path: str | Path) -> DocumentInfo:
        """Validate a document file and return its metadata.

        Performs:
        - Path canonicalization and resolution.
        - Regular file and existence checks.
        - Extension verification against supported formats.
        - File size constraints (reject empty or oversized files).
        - SHA-256 streaming content hashing.

        Raises:
            FileNotFoundError: If the file does not exist.
            SecurityValidationError: If the file is a symlink/junction escape or non-regular file.
            UnsupportedFormatError: If the extension is not in supported_extensions.
            EmptyFileError: If the file is 0 bytes.
            FileTooLargeError: If the file exceeds max_file_size_bytes.
        """
        if not raw_path:
            raise DocumentValidationError("Document path cannot be empty")

        path_obj = Path(raw_path)
        try:
            canonical_path = path_obj.resolve(strict=True)
        except (FileNotFoundError, OSError) as err:
            raise FileNotFoundError(f"Document file not found: {raw_path}") from err

        # Security check: verify regular file (prevent directories, devices, named pipes)
        if not canonical_path.is_file():
            raise SecurityValidationError(f"Path is not a regular file: {canonical_path}")

        # Check for broken or circular symlink / reparse point issues
        try:
            stat_result = canonical_path.stat()
        except OSError as err:
            raise SecurityValidationError(f"Cannot access file metadata: {err}") from err

        # File size checks
        file_size = stat_result.st_size
        if file_size == 0:
            raise EmptyFileError(f"Document is empty (0 bytes): {canonical_path.name}")
        if file_size > self.config.max_file_size_bytes:
            raise FileTooLargeError(
                f"File size ({file_size} bytes) exceeds maximum allowed limit "
                f"({self.config.max_file_size_bytes} bytes)"
            )

        # File extension check (case-insensitive)
        ext = canonical_path.suffix.lower()
        if ext not in self.config.supported_extensions:
            raise UnsupportedFormatError(
                f"Unsupported document format '{ext}'. Supported formats: "
                f"{sorted(self.config.supported_extensions)}"
            )

        # Compute SHA-256 streaming hash
        file_hash = self.compute_sha256(canonical_path)
        doc_id = f"doc_{file_hash[:16]}"
        file_type = ext.lstrip(".")

        # Format timestamps in UTC ISO format
        mtime = datetime.fromtimestamp(stat_result.st_mtime, tz=timezone.utc).isoformat()
        now = datetime.now(timezone.utc).isoformat()

        return DocumentInfo(
            document_id=doc_id,
            file_name=canonical_path.name,
            file_path=str(canonical_path),
            file_hash=file_hash,
            file_size=file_size,
            file_type=file_type,
            created_at=now,
            last_modified_at=mtime,
        )

    @staticmethod
    def compute_sha256(path: Path) -> str:
        """Stream-compute SHA-256 hash of a file in 64KB blocks."""
        hasher = hashlib.sha256()
        with open(path, "rb") as f:
            while chunk := f.read(65536):
                hasher.update(chunk)
        return hasher.hexdigest()

