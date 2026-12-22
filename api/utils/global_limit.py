"""Global per-IP request ceiling.

The @limiter.limit() decorators cover only some routes and count per URL path, so
walking /listings/1, /listings/2, ... never hits them. This caps the total.

The web server's SSR loaders call the API from a single IP, hence the generous
default. In-process memory: with N workers the effective cap is N x the value.
"""
import os

from starlette.requests import Request
from starlette.responses import JSONResponse

from api.limiter import KeyedThrottle, client_ip, limiter

_EXEMPT_PREFIXES = ("/health", "/admin/assets", "/api/v1/webhook", "/api/v1/ghl", "/api/v1/media/")

global_throttle = KeyedThrottle(
    max_events=int(os.getenv("GLOBAL_RATE_PER_MINUTE", "600")), window_s=60
)


class GlobalRateLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] == "http"
            and limiter.enabled
            and scope["method"] != "OPTIONS"
            and not scope["path"].startswith(_EXEMPT_PREFIXES)
            and not global_throttle.allow(client_ip(Request(scope)))
        ):
            response = JSONResponse(
                {"detail": "demasiadas peticiones"}, status_code=429, headers={"Retry-After": "60"}
            )
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)
