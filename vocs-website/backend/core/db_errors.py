"""One answer for "the database cannot be read": HTTP 503, never sample or empty data in its place."""
from typing import Optional
from fastapi import HTTPException


def database_unavailable(where: str, error: Optional[Exception] = None) -> HTTPException:
    """Log the real cause on the server; the caller raises the returned error."""
    print(f"[{where}] Database unavailable: {error if error is not None else 'no connection'}")
    return HTTPException(status_code=503, detail="Database unavailable")
