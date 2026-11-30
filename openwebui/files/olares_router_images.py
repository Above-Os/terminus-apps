"""Collect asynchronous image jobs from this installation's Olares Router."""

import asyncio
import uuid
from urllib.parse import quote

import aiohttp

from open_webui.env import AIOHTTP_CLIENT_SESSION_SSL
from open_webui.olares_router import ROUTER_URL


async def router_error(response):
    try:
        body = await response.json(content_type=None)
    except ValueError:
        return {}
    error = body.get('error') if isinstance(body, dict) else None
    return error if isinstance(error, dict) else {}


async def check_response(response):
    if not 200 <= response.status < 300:
        error = await router_error(response)
        raise ValueError(f"Router HTTP {response.status}: {error.get('message') or response.reason}")


async def read_job_result(session, url, options, *, content=False, params=None):
    # Retry only reads. A disconnected poll must never start another GPU job.
    while True:
        try:
            async with session.get(url, params=params, **options) as response:
                if response.status not in (429, 502, 503, 504):
                    await check_response(response)
                    if content:
                        if not response.content_type.startswith('image/'):
                            raise ValueError('Router returned a non-image result')
                        return await response.read(), response.content_type
                    return await response.json(content_type=None)
        except (aiohttp.ClientConnectionError, aiohttp.ClientPayloadError, TimeoutError):
            pass
        await asyncio.sleep(2)


async def collect_router_images(session, data, headers):
    # Build URLs from our configured Router, including when downloading a result.
    # Never send this user's credentials to a URL supplied by a model.
    endpoint = f'{ROUTER_URL}/images/generations'
    options = dict(headers=headers, ssl=AIOHTTP_CLIENT_SESSION_SSL, allow_redirects=False)
    submit_headers = {**headers, 'Prefer': 'respond-async', 'Idempotency-Key': str(uuid.uuid4())}
    job_id = None
    try:
        async with asyncio.timeout(600):
            async with session.post(
                endpoint, json=data, **{**options, 'headers': submit_headers}
            ) as response:
                await check_response(response)
                job = await response.json(content_type=None)
            job_id = job.get('id')
            if not isinstance(job_id, str) or not job_id.startswith('gen_') or not job_id[4:].isalnum():
                raise ValueError('Router returned an invalid image generation ID')
            job_url = f'{endpoint}/{quote(job_id, safe="")}'
            while job.get('status') in ('queued', 'in_progress'):
                await asyncio.sleep(2)
                job = await read_job_result(session, job_url, options)
            if job.get('status') != 'completed':
                error = job.get('error') or {}
                raise ValueError(f"Router {job_id}: {error.get('message') or job.get('status')}")
            outputs = job.get('outputs') or []
            if not outputs:
                raise ValueError(f'Router {job_id} completed without images')
            images = []
            for output in outputs:
                images.append(await read_job_result(
                    session, f'{job_url}/content', options, content=True, params={'outputId': output['id']}
                ))
            return images
    except TimeoutError as exc:
        raise ValueError(f"Router image generation timed out ({job_id or 'submission'})") from exc
