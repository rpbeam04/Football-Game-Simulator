"""CFBD client configuration. The API key is read from the `cfbd_key` environment variable."""
import os

import cfbd


def configuration() -> cfbd.Configuration:
    key = os.environ.get("cfbd_key")
    if not key:
        raise SystemExit("Set the cfbd_key environment variable to your CFBD API key.")
    return cfbd.Configuration(access_token=key)
