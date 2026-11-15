"""Configuration settings for the Hybrid RAG module."""

import os
from dataclasses import dataclass
from pathlib import Path
from typing import FrozenSet, Optional


SUPPORTED_EXTENSIONS: FrozenSet[str] = frozenset({
    ".pdf",
    ".txt",
    ".docx",
    ".md",
    ".csv",
    ".json",
})

DEFAULT_MAX_FILE_SIZE_BYTES: int = 50 * 1024 * 1024  # 50 MB
DEFAULT_CHUNK_SIZE: int = 800  # Character-based default target chunk length
DEFAULT_CHUNK_OVERLAP: int = 150  # Character-based overlap
MIN_CHUNK_SIZE: int = 50
DEFAULT_KEYWORD_LIMIT: int = 20
DEFAULT_SEMANTIC_LIMIT: int = 20
DEFAULT_HYBRID_LIMIT: int = 10
DEFAULT_RRF_K: int = 60
DEFAULT_EMBEDDING_DIM: int = 384
DEFAULT_CONTEXT_TOKEN_BUDGET: int = 4000
DEFAULT_MAX_GENERATION_TOKENS: int = 1024
DEFAULT_LLM_TIMEOUT_SECONDS: float = 60.0


def get_default_db_path() -> Path:
    """Return the application's designated local user-data database path."""
    env_path = os.getenv("BIGFOOT_RAG_DB_PATH")
    if env_path:
        p = Path(env_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    app_data = os.getenv("APPDATA") or os.path.expanduser("~")
    try:
        rag_dir = Path(app_data) / "Bigfoot" / "rag"
        rag_dir.mkdir(parents=True, exist_ok=True)
        return rag_dir / "hybrid_rag.db"
    except (PermissionError, OSError):
        workspace_rag = Path(__file__).resolve().parent.parent.parent / ".data" / "rag"
        workspace_rag.mkdir(parents=True, exist_ok=True)
        return workspace_rag / "hybrid_rag.db"


def get_default_model_dir() -> Path:
    """Return the resolved path to local ONNX embedding model assets."""
    env_dir = os.getenv("BIGFOOT_EMBEDDING_MODEL_DIR")
    if env_dir:
        p = Path(env_dir)
        if p.exists():
            return p

    # 1. Project vendor directory (development)
    vendor_model = Path(__file__).resolve().parent.parent.parent / "vendor" / "embeddings" / "all-MiniLM-L6-v2"
    if vendor_model.exists():
        return vendor_model

    # 1b. Packaged Electron resources directory (production)
    # When unpacked at resources/app.asar.unpacked/backend/rag/config.py
    packaged_resources = Path(__file__).resolve().parent.parent.parent.parent / "embeddings" / "all-MiniLM-L6-v2"
    if packaged_resources.exists():
        return packaged_resources

    # 2. Local appdata folder
    app_data = os.getenv("APPDATA") or os.path.expanduser("~")
    appdata_model = Path(app_data) / "Bigfoot" / "models" / "embeddings" / "all-MiniLM-L6-v2"
    if appdata_model.exists():
        return appdata_model

    # 3. User cache directory
    user_cache = Path.home() / ".cache" / "chroma" / "onnx_models" / "all-MiniLM-L6-v2" / "onnx"
    if user_cache.exists():
        return user_cache

    return vendor_model


@dataclass(frozen=True)
class RAGConfig:
    """Configurable parameters for document processing, chunking, and retrieval."""

    max_file_size_bytes: int = DEFAULT_MAX_FILE_SIZE_BYTES
    chunk_size: int = DEFAULT_CHUNK_SIZE
    chunk_overlap: int = DEFAULT_CHUNK_OVERLAP
    min_chunk_size: int = MIN_CHUNK_SIZE
    supported_extensions: FrozenSet[str] = SUPPORTED_EXTENSIONS
    keyword_candidate_limit: int = DEFAULT_KEYWORD_LIMIT
    semantic_candidate_limit: int = DEFAULT_SEMANTIC_LIMIT
    hybrid_limit: int = DEFAULT_HYBRID_LIMIT
    rrf_k: int = DEFAULT_RRF_K
    embedding_dim: int = DEFAULT_EMBEDDING_DIM
    context_token_budget: int = DEFAULT_CONTEXT_TOKEN_BUDGET
    max_generation_tokens: int = DEFAULT_MAX_GENERATION_TOKENS
    llm_base_url: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    llm_timeout_seconds: float = DEFAULT_LLM_TIMEOUT_SECONDS
    db_path: Optional[str | Path] = None
    model_dir: Optional[str | Path] = None

    def get_database_path(self) -> Path:
        """Resolve database path, falling back to default user-data path."""
        if self.db_path is not None:
            if str(self.db_path) == ":memory:":
                return Path(":memory:")
            return Path(self.db_path)
        return get_default_db_path()

    def get_model_directory(self) -> Path:
        """Resolve model directory, falling back to discovered local paths."""
        if self.model_dir is not None:
            return Path(self.model_dir)
        return get_default_model_dir()

    def validate(self) -> None:
        """Validate configuration settings."""
        if self.max_file_size_bytes <= 0:
            raise ValueError("max_file_size_bytes must be positive")
        if self.chunk_size <= self.min_chunk_size:
            raise ValueError("chunk_size must be greater than min_chunk_size")
        if self.chunk_overlap < 0:
            raise ValueError("chunk_overlap cannot be negative")
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be strictly less than chunk_size")
        if self.keyword_candidate_limit <= 0:
            raise ValueError("keyword_candidate_limit must be positive")
        if self.semantic_candidate_limit <= 0:
            raise ValueError("semantic_candidate_limit must be positive")
        if self.hybrid_limit <= 0:
            raise ValueError("hybrid_limit must be positive")
        if self.rrf_k <= 0:
            raise ValueError("rrf_k must be positive")
        if self.embedding_dim <= 0:
            raise ValueError("embedding_dim must be positive")
        if self.context_token_budget <= 0:
            raise ValueError("context_token_budget must be positive")
        if self.max_generation_tokens <= 0:
            raise ValueError("max_generation_tokens must be positive")
        if self.llm_timeout_seconds <= 0:
            raise ValueError("llm_timeout_seconds must be positive")
