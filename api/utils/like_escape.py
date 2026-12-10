def escape_like(value: str) -> str:
    """Make user text literal inside LIKE/ILIKE (default escape char: backslash),
    so "%" or "_" typed in a search box do not act as wildcards."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
