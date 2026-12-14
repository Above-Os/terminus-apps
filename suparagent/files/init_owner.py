# Sets the owner passphrase on first start only. Upstream expects it to be set from
# the server's shell, which an Olares user does not have.
import asyncio
import os

from app.auth import store
from app.db.session import AsyncSessionLocal, engine


async def main() -> None:
    passphrase = os.environ.get("SUPARAGENT_OWNER_PASSPHRASE", "")
    if not passphrase:
        return
    try:
        async with AsyncSessionLocal() as db:
            if await store.owner_configured(db):
                return
            await store.set_passphrase(db, passphrase, first_time_only=True)
            print("Owner passphrase set from the install settings.")
    finally:
        await engine.dispose()


asyncio.run(main())
