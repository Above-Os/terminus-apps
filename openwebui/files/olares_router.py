"""Olares-specific defaults and discovery for the packaged Open WebUI."""

import os
import time

from open_webui.internal.db import get_async_db
from open_webui.models.config import Config
from sqlalchemy.dialects.sqlite import insert

ROUTER_URL = os.environ['OLARES_ROUTER_URL'].rstrip('/')
SEED_KEY = 'olares.router_connection_seeded'


async def seed_router_connection():
    """Append the connection once, after Open WebUI has migrated its SQLite settings."""
    if not Config.PERSISTENT_ENABLED:
        return

    async with get_async_db() as db:
        # The marker and the three parallel connection settings commit together.
        claim = await db.execute(
            insert(Config).values(key=SEED_KEY, value=True, updated_at=int(time.time()))
            .on_conflict_do_nothing(index_elements=['key'])
        )
        if claim.rowcount:
            urls = (await db.get(Config, 'openai.api_base_urls')).value or []
            if all(url.rstrip('/') != ROUTER_URL for url in urls):
                keys = list((await db.get(Config, 'openai.api_keys')).value or [])
                configs = dict((await db.get(Config, 'openai.api_configs')).value or {})
                index = len(urls)
                keys.extend([''] * (index - len(keys)))
                keys.insert(index, '')
                configs[str(index)] = {'auth_type': 'none'}
                await Config.upsert({
                    'openai.api_base_urls': [*urls, ROUTER_URL],
                    'openai.api_keys': keys,
                    'openai.api_configs': configs,
                }, db=db)
        await db.commit()


def chat_catalog(url, payload):
    if url.rstrip('/') == ROUTER_URL and isinstance(payload, dict) and isinstance(payload.get('data'), list):
        return {**payload, 'data': [row for row in payload['data'] if row.get('mode') == 'chat']}
    return payload
