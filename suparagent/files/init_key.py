"""Persist the Fernet key before the first migration. Never print it."""
import asyncio
import base64
import os
from pathlib import Path
import secrets
import tempfile

KEY = Path("/data/.suparagent/token.key")


async def initialized():
    import asyncpg

    conn = await asyncpg.connect(
        host=os.environ["POSTGRES_HOST"], port=int(os.environ["POSTGRES_PORT"]),
        user=os.environ["POSTGRES_USER"], password=os.environ["POSTGRES_PASSWORD"],
        database=os.environ["POSTGRES_DB"], timeout=15,
    )
    try:
        return await conn.fetchval("SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = current_schema())")
    finally:
        await conn.close()


def validate(value):
    if len(value) != 44 or len(base64.b64decode(value, altchars=b"-_", validate=True)) != 32:
        raise ValueError("Invalid token key. Restore the original key before starting.")


def main():
    legacy = os.environ.get("LEGACY_TOKEN_KEY", "")
    if KEY.exists():
        saved = KEY.read_text(encoding="ascii")
        validate(saved)
        if legacy and saved != legacy:
            raise RuntimeError("Stored and legacy keys differ. Check the database backup.")
        return
    if not legacy and asyncio.run(initialized()):
        raise RuntimeError("Existing database without token key. Restore /data/.suparagent/token.key.")
    value = legacy or base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("ascii")
    validate(value)
    KEY.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=KEY.parent, delete=False) as f:
        f.write(value.encode("ascii"))
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, KEY)


if __name__ == "__main__":
    main()
