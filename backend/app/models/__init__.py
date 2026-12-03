"""Import tất cả model để Alembic và SQLAlchemy nhận diện đủ bảng."""
from app.models.admin import AdminAudit
from app.models.character import Character
from app.models.farm import FarmPlot
from app.models.fishing import CollectionEntry, FishingSession
from app.models.house import (
    FurnitureInventory,
    Friendship,
    GuestbookEntry,
    House,
    HouseLayout,
    HouseLike,
    PlacedFurniture,
)
from app.models.inventory import CurrencyTransaction, InventoryItem
from app.models.progress import Achievement, Quest, QuestProgress
from app.models.skill import CharacterSkill
from app.models.user import User

__all__ = [
    "AdminAudit",
    "Achievement",
    "Quest",
    "QuestProgress",
    "Character",
    "CharacterSkill",
    "CollectionEntry",
    "CurrencyTransaction",
    "FarmPlot",
    "FishingSession",
    "Friendship",
    "FurnitureInventory",
    "GuestbookEntry",
    "House",
    "HouseLayout",
    "HouseLike",
    "PlacedFurniture",
    "InventoryItem",
    "User",
]
