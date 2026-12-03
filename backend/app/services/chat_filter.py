"""Lọc từ cấm trong chat (so khớp theo từ/cụm từ, không phân biệt hoa thường)."""
from __future__ import annotations

import re
import unicodedata

_PUNCT = re.compile(r"[^\w]+", re.UNICODE)


def _norm(word: str) -> str:
    return _PUNCT.sub("", unicodedata.normalize("NFC", word).lower())


def clean_text(text: str, max_length: int) -> str:
    """Chuẩn hóa Unicode, bỏ ký tự điều khiển, gộp khoảng trắng, cắt độ dài."""
    text = unicodedata.normalize("NFC", text)
    text = "".join(ch for ch in text if unicodedata.category(ch)[0] != "C")
    return " ".join(text.split())[:max_length]


def filter_text(text: str, banned: list[str], replacement: str) -> tuple[str, bool]:
    """Thay các từ/cụm từ cấm (tối đa 3 từ) bằng replacement. Trả về (văn bản, có bị lọc không)."""
    banned_set = {" ".join(_norm(w) for w in b.split()) for b in banned}
    max_words = max((len(b.split()) for b in banned), default=1)
    words = text.split(" ")
    out: list[str] = []
    flagged = False
    i = 0
    while i < len(words):
        for n in range(min(max_words, len(words) - i), 0, -1):
            phrase = " ".join(_norm(w) for w in words[i:i + n])
            if phrase and phrase in banned_set:
                out.append(replacement)
                flagged = True
                i += n
                break
        else:
            out.append(words[i])
            i += 1
    return " ".join(out), flagged
