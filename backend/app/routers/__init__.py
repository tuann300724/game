"""Gom các router API."""
from fastapi import APIRouter

from app.routers import admin, auth, characters, game_data, gameplay, houses, islands, jobs, news, pond, profiles, sea, shops, social, storage, transport, wardrobe

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(game_data.router)
api_router.include_router(auth.router)
api_router.include_router(characters.router)
api_router.include_router(gameplay.router)
api_router.include_router(shops.router)
api_router.include_router(wardrobe.router)
api_router.include_router(storage.router)
api_router.include_router(houses.router)
api_router.include_router(social.router)
api_router.include_router(islands.router)
api_router.include_router(profiles.router)
api_router.include_router(profiles.images)
api_router.include_router(pond.router)
api_router.include_router(transport.router)
api_router.include_router(sea.router)
api_router.include_router(jobs.router)
api_router.include_router(news.router)
api_router.include_router(admin.router)

__all__ = ["api_router"]
