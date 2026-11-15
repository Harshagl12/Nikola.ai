"""Local embedding generation using ONNX Runtime and Tokenizers.

Operates 100% offline without external network calls or cloud dependencies.
Implements tokenization, attention masking, mean pooling, and L2 normalization
for sentence-transformer models (default: all-MiniLM-L6-v2).
"""

from pathlib import Path
from typing import List, Optional, Union
import numpy as np

try:
    import onnxruntime as ort
except ImportError:
    ort = None

try:
    import tokenizers
except ImportError:
    tokenizers = None

from backend.rag.config import DEFAULT_EMBEDDING_DIM, get_default_model_dir
from backend.rag.text_normalizer import TextNormalizer


class EmbeddingModelError(Exception):
    """Base exception for embedding model operations."""
    pass


class ModelNotFoundError(EmbeddingModelError):
    """Raised when the embedding model or tokenizer assets are missing locally."""
    pass


class ModelInferenceError(EmbeddingModelError):
    """Raised when embedding inference encounters an unexpected runtime error."""
    pass


class EmbeddingEngine:
    """Manages offline local text embedding using ONNX Runtime and Tokenizers."""

    def __init__(
        self,
        model_dir: Optional[Union[str, Path]] = None,
        max_length: int = 256,
        expected_dimensions: int = DEFAULT_EMBEDDING_DIM,
    ):
        if ort is None or tokenizers is None:
            raise EmbeddingModelError(
                "Required dependencies 'onnxruntime' and 'tokenizers' must be installed."
            )

        self.max_length = max_length
        self.expected_dimensions = expected_dimensions
        self.model_dir = Path(model_dir) if model_dir is not None else get_default_model_dir()
        self._session: Optional[ort.InferenceSession] = None
        self._tokenizer: Optional[tokenizers.Tokenizer] = None

        self._load_model()

    @property
    def dimensions(self) -> int:
        """Return the output vector dimensionality."""
        return self.expected_dimensions

    def _load_model(self) -> None:
        """Verify model files and initialize the tokenizer and ONNX inference session."""
        if not self.model_dir.exists():
            raise ModelNotFoundError(
                f"Embedding model directory does not exist: {self.model_dir}. "
                "Ensure local model assets are provisioned under vendor/embeddings/all-MiniLM-L6-v2 "
                "or configured via BIGFOOT_EMBEDDING_MODEL_DIR."
            )

        model_file = self.model_dir / "model.onnx"
        tokenizer_file = self.model_dir / "tokenizer.json"

        if not model_file.is_file():
            raise ModelNotFoundError(
                f"Missing ONNX model asset: {model_file}. "
                "The 'model.onnx' file must be present in the model directory."
            )

        if not tokenizer_file.is_file():
            raise ModelNotFoundError(
                f"Missing tokenizer asset: {tokenizer_file}. "
                "The 'tokenizer.json' file must be present in the model directory."
            )

        try:
            # Initialize tokenizer with truncation and padding
            self._tokenizer = tokenizers.Tokenizer.from_file(str(tokenizer_file))
            self._tokenizer.enable_truncation(max_length=self.max_length)
            self._tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
        except Exception as err:
            raise EmbeddingModelError(f"Failed to load tokenizer from {tokenizer_file}: {err}") from err

        try:
            # Restrict to CPU execution provider for stability and broad compatibility
            session_options = ort.SessionOptions()
            session_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            self._session = ort.InferenceSession(
                str(model_file),
                sess_options=session_options,
                providers=["CPUExecutionProvider"],
            )
        except Exception as err:
            raise EmbeddingModelError(f"Failed to initialize ONNX runtime session from {model_file}: {err}") from err

    def _mean_pooling_and_l2_norm(
        self,
        token_embeddings: np.ndarray,
        attention_mask: np.ndarray,
    ) -> np.ndarray:
        """Perform mean pooling across tokens using attention mask and apply L2 normalization.

        Args:
            token_embeddings: Output from ONNX session (batch_size, seq_len, hidden_dim).
            attention_mask: Mask of valid tokens (batch_size, seq_len).

        Returns:
            L2-normalized embeddings of shape (batch_size, hidden_dim).
        """
        # Expand mask dimensions: (batch_size, seq_len, 1)
        input_mask_expanded = np.expand_dims(attention_mask, -1).astype(np.float32)

        # Sum token embeddings across valid tokens
        sum_embeddings = np.sum(token_embeddings * input_mask_expanded, axis=1)

        # Sum attention mask counts and clamp to prevent division by zero
        sum_mask = np.clip(input_mask_expanded.sum(axis=1), a_min=1e-9, a_max=None)
        mean_pooled = sum_embeddings / sum_mask

        # L2 normalize
        norms = np.linalg.norm(mean_pooled, axis=1, keepdims=True)
        normalized = mean_pooled / np.clip(norms, a_min=1e-9, a_max=None)

        return normalized.astype(np.float32)

    def embed_text(self, text: str) -> np.ndarray:
        """Generate a normalized 1D embedding vector for a single string.

        Args:
            text: Input string (document chunk or user query).

        Returns:
            1D float32 numpy array of length `dimensions`.
        """
        normalized_text = TextNormalizer.normalize(text)
        if not normalized_text.strip():
            # Return zero vector for empty/whitespace inputs
            return np.zeros(self.expected_dimensions, dtype=np.float32)

        batch_result = self.embed_batch([normalized_text])
        return batch_result[0]

    def embed_batch(self, texts: List[str], batch_size: int = 32) -> np.ndarray:
        """Generate normalized embeddings for a batch of strings.

        Args:
            texts: List of strings to embed.
            batch_size: Sub-batch size for ONNX inference.

        Returns:
            2D float32 numpy array of shape (len(texts), dimensions).
        """
        if not texts:
            return np.empty((0, self.expected_dimensions), dtype=np.float32)

        all_embeddings: List[np.ndarray] = []

        # Process in batches
        for i in range(0, len(texts), batch_size):
            chunk_texts = texts[i : i + batch_size]
            normalized_chunk = [TextNormalizer.normalize(t) for t in chunk_texts]

            # Track which items are non-empty
            valid_indices = [idx for idx, t in enumerate(normalized_chunk) if t.strip()]

            batch_embeddings = np.zeros(
                (len(normalized_chunk), self.expected_dimensions),
                dtype=np.float32,
            )

            if valid_indices:
                active_texts = [normalized_chunk[idx] for idx in valid_indices]
                try:
                    encodings = self._tokenizer.encode_batch(active_texts)

                    input_ids = np.array([e.ids for e in encodings], dtype=np.int64)
                    attention_mask = np.array([e.attention_mask for e in encodings], dtype=np.int64)
                    token_type_ids = np.array([e.type_ids for e in encodings], dtype=np.int64)

                    ort_inputs = {
                        "input_ids": input_ids,
                        "attention_mask": attention_mask,
                        "token_type_ids": token_type_ids,
                    }

                    ort_outputs = self._session.run(None, ort_inputs)
                    token_embeddings = ort_outputs[0]

                    normalized_vecs = self._mean_pooling_and_l2_norm(token_embeddings, attention_mask)

                    for sub_idx, orig_idx in enumerate(valid_indices):
                        batch_embeddings[orig_idx] = normalized_vecs[sub_idx]

                except Exception as err:
                    raise ModelInferenceError(f"Error during ONNX batch inference: {err}") from err

            all_embeddings.append(batch_embeddings)

        return np.vstack(all_embeddings)


_CACHED_ENGINE: Optional[EmbeddingEngine] = None


def get_embedding_engine(
    model_dir: Optional[Union[str, Path]] = None,
    force_reload: bool = False,
) -> EmbeddingEngine:
    """Retrieve or initialize the singleton EmbeddingEngine instance.

    Reuses the existing ONNX session and Tokenizer in memory to prevent duplicate
    initialization and high memory churn across queries.
    """
    global _CACHED_ENGINE
    if _CACHED_ENGINE is None or force_reload:
        _CACHED_ENGINE = EmbeddingEngine(model_dir=model_dir)
    return _CACHED_ENGINE

