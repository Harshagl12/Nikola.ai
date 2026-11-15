"""Hybrid RAG module for Bigfoot.

Local document intelligence combining SQLite FTS5/BM25 keyword retrieval
and local embedding-based semantic retrieval.
"""

from backend.rag.chunker import DocumentChunk, DocumentChunker
from backend.rag.citations import CitationHandler, CitationSource
from backend.rag.config import (
    DEFAULT_CHUNK_OVERLAP,
    DEFAULT_CHUNK_SIZE,
    DEFAULT_CONTEXT_TOKEN_BUDGET,
    DEFAULT_EMBEDDING_DIM,
    DEFAULT_HYBRID_LIMIT,
    DEFAULT_KEYWORD_LIMIT,
    DEFAULT_LLM_TIMEOUT_SECONDS,
    DEFAULT_MAX_FILE_SIZE_BYTES,
    DEFAULT_MAX_GENERATION_TOKENS,
    DEFAULT_RRF_K,
    DEFAULT_SEMANTIC_LIMIT,
    MIN_CHUNK_SIZE,
    SUPPORTED_EXTENSIONS,
    RAGConfig,
    get_default_db_path,
    get_default_model_dir,
)
from backend.rag.context_builder import (
    BoundedContext,
    ContextBuilder,
    estimate_tokens_conservative,
)
from backend.rag.database import DatabaseError, FTS5NotAvailableError, RAGDatabase
from backend.rag.document_indexer import DocumentIndexer, IndexResult
from backend.rag.document_loader import (
    DocumentInfo,
    DocumentLoader,
    EmptyFileError,
    FileTooLargeError,
    SecurityValidationError,
    UnsupportedFormatError,
)
from backend.rag.embedding_model import (
    EmbeddingEngine,
    EmbeddingModelError,
    ModelInferenceError,
    ModelNotFoundError,
    get_embedding_engine,
)
from backend.rag.fusion import (
    FusedSearchResult,
    ReciprocalRankFusion,
    reciprocal_rank_fusion,
)
from backend.rag.generator import (
    DEFAULT_SYSTEM_PROMPT,
    GenerationResponseError,
    GenerationResult,
    GenerationTimeoutError,
    GeneratorError,
    LocalQwenGenerator,
    RuntimeUnavailableError,
    STANDARD_ABSTENTION_MESSAGE,
)
from backend.rag.hybrid_retriever import (
    HybridRetrievalError,
    HybridRetrievalResult,
    HybridRetriever,
)
from backend.rag.keyword_retriever import KeywordRetriever, KeywordSearchResult
from backend.rag.processor import DocumentProcessor
from backend.rag.semantic_retriever import SemanticRetriever, SemanticSearchResult
from backend.rag.text_extractor import (
    CorruptedDocumentError,
    DocumentExtractionError,
    EmptyDocumentError,
    ExtractedDocument,
    PageContent,
    TextExtractor,
)
from backend.rag.text_normalizer import TextNormalizer
from backend.rag.vector_store import VectorIntegrityError, VectorStore, VectorStoreError

__version__ = "0.1.0"

__all__ = [
    "DEFAULT_CHUNK_OVERLAP",
    "DEFAULT_CHUNK_SIZE",
    "DEFAULT_CONTEXT_TOKEN_BUDGET",
    "DEFAULT_EMBEDDING_DIM",
    "DEFAULT_HYBRID_LIMIT",
    "DEFAULT_KEYWORD_LIMIT",
    "DEFAULT_LLM_TIMEOUT_SECONDS",
    "DEFAULT_MAX_FILE_SIZE_BYTES",
    "DEFAULT_MAX_GENERATION_TOKENS",
    "DEFAULT_RRF_K",
    "DEFAULT_SEMANTIC_LIMIT",
    "DEFAULT_SYSTEM_PROMPT",
    "MIN_CHUNK_SIZE",
    "STANDARD_ABSTENTION_MESSAGE",
    "SUPPORTED_EXTENSIONS",
    "BoundedContext",
    "CitationHandler",
    "CitationSource",
    "ContextBuilder",
    "CorruptedDocumentError",
    "DatabaseError",
    "DocumentChunk",
    "DocumentChunker",
    "DocumentExtractionError",
    "DocumentIndexer",
    "DocumentInfo",
    "DocumentLoader",
    "DocumentProcessor",
    "EmbeddingEngine",
    "EmbeddingModelError",
    "EmptyDocumentError",
    "EmptyFileError",
    "ExtractedDocument",
    "FTS5NotAvailableError",
    "FileTooLargeError",
    "FusedSearchResult",
    "GenerationResponseError",
    "GenerationResult",
    "GenerationTimeoutError",
    "GeneratorError",
    "HybridRetrievalError",
    "HybridRetrievalResult",
    "HybridRetriever",
    "IndexResult",
    "KeywordRetriever",
    "KeywordSearchResult",
    "LocalQwenGenerator",
    "ModelInferenceError",
    "ModelNotFoundError",
    "PageContent",
    "RAGConfig",
    "RAGDatabase",
    "ReciprocalRankFusion",
    "RuntimeUnavailableError",
    "SecurityValidationError",
    "SemanticRetriever",
    "SemanticSearchResult",
    "TextExtractor",
    "TextNormalizer",
    "UnsupportedFormatError",
    "VectorIntegrityError",
    "VectorStore",
    "VectorStoreError",
    "estimate_tokens_conservative",
    "get_default_db_path",
    "get_default_model_dir",
    "reciprocal_rank_fusion",
]


