"""Import tất cả model để Alembic và SQLAlchemy nhận diện đủ bảng."""
from app.models.account import EmailChallenge, TrustedDevice
from app.models.admin import AdminAudit
from app.models.angling import CharacterTackle, ContestEntry, FishCatch, FishingRecord, WeeklyContest
from app.models.character import Character
from app.models.farm import FarmPlot
from app.models.garden import GardenDevice, GardenPurchase
from app.models.fishing import CharacterRod, CollectionEntry, FishingSession
from app.models.house import (
    FurnitureInventory,
    Friendship,
    GuestbookEntry,
    House,
    HouseFixtureSkin,
    HouseLayout,
    HouseLike,
    PlacedFurniture,
)
from app.models.inventory import CurrencyTransaction, InventoryItem
from app.models.job import JobProgress, JobShift
from app.models.news import Announcement, Gift
from app.models.pond import PondFish
from app.models.profile import CharacterAvatar, CharacterProfile
from app.models.progress import Achievement, Quest, QuestProgress
from app.models.sea import Boat, BoatTrip, SpotStock, ZoneUnlock
from app.models.shopping import OutfitPreset, ShoppingBasket, ShopStock, WardrobeItem
from app.models.skill import CharacterSkill
from app.models.storage import StorageContainer, StorageItem
from app.models.travel import TravelTicket
from app.models.user import User
from app.models.vitals import CharacterVitals, StatusEffect

__all__ = [
    "AdminAudit",
    "EmailChallenge",
    "TrustedDevice",
    "CharacterTackle",
    "ContestEntry",
    "FishCatch",
    "FishingRecord",
    "WeeklyContest",
    "Achievement",
    "Announcement",
    "Gift",
    "Quest",
    "QuestProgress",
    "Character",
    "CharacterAvatar",
    "CharacterProfile",
    "CharacterSkill",
    "CollectionEntry",
    "CurrencyTransaction",
    "FarmPlot",
    "GardenDevice",
    "GardenPurchase",
    "FishingSession",
    "Friendship",
    "FurnitureInventory",
    "GuestbookEntry",
    "House",
    "HouseFixtureSkin",
    "HouseLayout",
    "HouseLike",
    "PlacedFurniture",
    "InventoryItem",
    "CharacterRod",
    "PondFish",
    "JobProgress",
    "JobShift",
    "User",
    "CharacterVitals",
    "StatusEffect",
    "OutfitPreset",
    "ShoppingBasket",
    "ShopStock",
    "WardrobeItem",
    "StorageContainer",
    "StorageItem",
    "TravelTicket",
    "Boat",
    "BoatTrip",
    "SpotStock",
    "ZoneUnlock",
]
