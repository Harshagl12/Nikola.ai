"""Smart, structure-aware document chunker for Hybrid RAG."""

import hashlib
import re
from dataclasses import dataclass
from typing import List, Optional

from backend.rag.config import RAGConfig
from backend.rag.text_extractor import ExtractedDocument, PageContent


# Regex for sentence boundaries
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'‘“])|\n+")


@dataclass(frozen=True)
class DocumentChunk:
    """Represents a bounded text chunk extracted from a document."""

    chunk_id: str
    document_id: str
    chunk_index: int
    chunk_text: str
    page_number: Optional[int]
    section_title: Optional[str]
    start_offset: int
    end_offset: int
    content_hash: str


class DocumentChunker:
    """Divides extracted documents into smart, overlapping chunks preserving page and section metadata."""

    def __init__(self, config: Optional[RAGConfig] = None):
        self.config = config or RAGConfig()
        self.config.validate()

    def chunk_document(self, doc: ExtractedDocument) -> List[DocumentChunk]:
        """Chunk an extracted document across its pages/sections.

        Guarantees:
        - Respects page and section boundaries where available.
        - Splits at paragraph and sentence boundaries wherever feasible.
        - Applies configurable sliding window overlap between consecutive chunks.
        - Calculates deterministic SHA-256 content hashes and chunk IDs.
        """
        all_chunks: List[DocumentChunk] = []
        global_chunk_index = 0
        running_doc_offset = 0

        for page in doc.pages:
            page_text = page.text.strip()
            if not page_text:
                continue

            page_chunks = self._chunk_text(
                text=page_text,
                document_id=doc.document_info.document_id,
                start_index=global_chunk_index,
                page_number=page.page_number,
                section_title=page.section_title,
                base_offset=running_doc_offset,
            )

            all_chunks.extend(page_chunks)
            global_chunk_index += len(page_chunks)
            running_doc_offset += len(page_text) + 2  # accounted for paragraph gap

        return all_chunks

    def _chunk_text(
        self,
        text: str,
        document_id: str,
        start_index: int,
        page_number: Optional[int],
        section_title: Optional[str],
        base_offset: int,
    ) -> List[DocumentChunk]:
        """Chunk a text block using paragraph/sentence splitting and sliding overlap."""
        if len(text) <= self.config.chunk_size:
            # Entire text fits in one chunk
            c_hash = self.compute_chunk_hash(text)
            c_id = f"{document_id}_{start_index:04d}"
            return [DocumentChunk(
                chunk_id=c_id,
                document_id=document_id,
                chunk_index=start_index,
                chunk_text=text,
                page_number=page_number,
                section_title=section_title,
                start_offset=base_offset,
                end_offset=base_offset + len(text),
                content_hash=c_hash,
            )]

        # Divide into paragraphs
        paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
        chunks: List[DocumentChunk] = []
        current_chunk_pieces: List[str] = []
        current_length = 0
        chunk_counter = start_index

        for para in paragraphs:
            para_len = len(para)

            # If paragraph itself is excessively large, break into sentences
            if para_len > self.config.chunk_size:
                sentences = self._split_into_sentences(para)
            else:
                sentences = [para]

            for sentence in sentences:
                sent_len = len(sentence)

                # Check if adding sentence exceeds chunk_size
                if current_length + sent_len + 1 > self.config.chunk_size and current_chunk_pieces:
                    # Finalize current chunk
                    chunk_str = " ".join(current_chunk_pieces).strip()
                    if len(chunk_str) >= self.config.min_chunk_size:
                        c_hash = self.compute_chunk_hash(chunk_str)
                        c_id = f"{document_id}_{chunk_counter:04d}"
                        start_pos = base_offset + text.find(chunk_str[:30]) if text.find(chunk_str[:30]) >= 0 else base_offset
                        chunks.append(DocumentChunk(
                            chunk_id=c_id,
                            document_id=document_id,
                            chunk_index=chunk_counter,
                            chunk_text=chunk_str,
                            page_number=page_number,
                            section_title=section_title,
                            start_offset=start_pos,
                            end_offset=start_pos + len(chunk_str),
                            content_hash=c_hash,
                        ))
                        chunk_counter += 1

                    # Apply overlap: carry forward trailing pieces
                    overlap_pieces = self._extract_overlap(current_chunk_pieces, self.config.chunk_overlap)
                    current_chunk_pieces = overlap_pieces
                    current_length = sum(len(p) + 1 for p in current_chunk_pieces)

                current_chunk_pieces.append(sentence)
                current_length += sent_len + 1

        # Finalize remaining text
        if current_chunk_pieces:
            chunk_str = " ".join(current_chunk_pieces).strip()
            if len(chunk_str) >= self.config.min_chunk_size or not chunks:
                c_hash = self.compute_chunk_hash(chunk_str)
                c_id = f"{document_id}_{chunk_counter:04d}"
                start_pos = base_offset + text.find(chunk_str[:30]) if text.find(chunk_str[:30]) >= 0 else base_offset
                chunks.append(DocumentChunk(
                    chunk_id=c_id,
                    document_id=document_id,
                    chunk_index=chunk_counter,
                    chunk_text=chunk_str,
                    page_number=page_number,
                    section_title=section_title,
                    start_offset=start_pos,
                    end_offset=start_pos + len(chunk_str),
                    content_hash=c_hash,
                ))

        return chunks

    def _split_into_sentences(self, text: str) -> List[str]:
        """Split a long paragraph into sentences, falling back to word chunks if necessary."""
        sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(text) if s.strip()]
        result: List[str] = []

        for s in sentences:
            if len(s) <= self.config.chunk_size:
                result.append(s)
            else:
                # Word-level fallback for unusually long blocks without punctuation
                words = s.split(" ")
                curr_words = []
                curr_len = 0
                for w in words:
                    if curr_len + len(w) + 1 > self.config.chunk_size and curr_words:
                        result.append(" ".join(curr_words))
                        curr_words = []
                        curr_len = 0
                    curr_words.append(w)
                    curr_len += len(w) + 1
                if curr_words:
                    result.append(" ".join(curr_words))

        return result

    @staticmethod
    def _extract_overlap(pieces: List[str], target_overlap: int) -> List[str]:
        """Take trailing pieces up to target_overlap characters."""
        if not pieces or target_overlap <= 0:
            return []

        overlap_result = []
        collected_len = 0

        for piece in reversed(pieces):
            overlap_result.insert(0, piece)
            collected_len += len(piece) + 1
            if collected_len >= target_overlap:
                break

        return overlap_result

    @staticmethod
    def compute_chunk_hash(text: str) -> str:
        """Compute SHA-256 hash of normalized chunk text."""
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

