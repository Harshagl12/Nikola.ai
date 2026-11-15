"""Text normalizer for document chunks and queries in Hybrid RAG."""

import re
import unicodedata


# Control chars to strip: C0 and C1 controls except tab (\x09) and newline (\x0a)
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")

# Zero-width spaces and bidirectional override characters often used in obfuscation
_ZERO_WIDTH_AND_BIDI_RE = re.compile(
    r"[\u200b-\u200d\u200e\u200f\u202a-\u202e\u2060\ufeff]"
)

# More than 2 consecutive newlines collapsed to 2 (paragraph break)
_CONSECUTIVE_NEWLINES_RE = re.compile(r"\n{3,}")

# Whitespace normalization on horizontal whitespace (tabs preserved as 2 spaces or trimmed)
_HORIZONTAL_SPACE_RE = re.compile(r"[^\S\r\n]+")


class TextNormalizer:
    """Normalizes extracted text to clean, consistent form while preserving technical terms."""

    @classmethod
    def normalize(cls, text: str) -> str:
        """Perform comprehensive text normalization.

        - Standardizes line breaks to LF (\n).
        - Applies Unicode NFC normalization.
        - Strips zero-width and bidirectional override obfuscations.
        - Removes dangerous or unprintable control characters.
        - Collapses excessive horizontal and vertical whitespace.
        - Preserves code syntax, symbols, punctuation, and technical terms.
        """
        if not text:
            return ""

        # 1. Normalize line endings
        text = text.replace("\r\n", "\n").replace("\r", "\n")

        # 2. Unicode normalization (NFC ensures canonical composition)
        text = unicodedata.normalize("NFC", text)

        # 3. Strip zero-width and bidi override characters
        text = _ZERO_WIDTH_AND_BIDI_RE.sub("", text)

        # 4. Strip unprintable control characters (preserving tab and newline)
        text = _CONTROL_CHAR_RE.sub("", text)

        # 5. Clean whitespace line-by-line while preserving structural paragraphs
        lines = []
        for line in text.split("\n"):
            # Collapse multiple consecutive horizontal spaces to a single space
            cleaned_line = _HORIZONTAL_SPACE_RE.sub(" ", line).strip()
            lines.append(cleaned_line)

        text = "\n".join(lines)

        # 6. Collapse excessive blank lines (maximum 2 consecutive newlines)
        text = _CONSECUTIVE_NEWLINES_RE.sub("\n\n", text)

        return text.strip()

